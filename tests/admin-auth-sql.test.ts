import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import test from "node:test";

const databaseUrl = process.env.TEST_DATABASE_URL ?? "postgresql:///postgres";

function psqlAvailable(): boolean {
  const result = spawnSync("psql", [databaseUrl, "-Atc", "select 1"], {
    encoding: "utf8",
  });
  return result.status === 0;
}

const canRun = psqlAvailable();

function runPsql(url: string, sql: string) {
  return spawnSync(
    "psql",
    [url, "-v", "ON_ERROR_STOP=1", "-At", "-c", sql],
    { encoding: "utf8" },
  );
}

function runService(url: string, sql: string) {
  return runPsql(url, `set role service_role; ${sql}`);
}

function parseClaim(stdout: string): {
  allowed: boolean;
  failures: number;
  retryAfterSeconds: number;
} {
  const row = stdout.trim().split("\n").at(-1)?.trim() ?? "";
  const [allowed, failures, retry] = row.split("|");
  return {
    allowed: allowed === "t" || allowed === "true",
    failures: Number(failures),
    retryAfterSeconds: Number(retry),
  };
}

function spawnPsql(url: string, sql: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "psql",
      [url, "-v", "ON_ERROR_STOP=1", "-At", "-c", sql],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`psql exited ${code}: ${stderr}`));
        return;
      }
      resolve(stdout);
    });
  });
}

async function withTestDatabase<T>(fn: (url: string) => Promise<T>): Promise<T> {
  const databaseName = `werhuose_admin_auth_test_${process.pid}_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const created = spawnSync(
    "psql",
    [databaseUrl, "-v", "ON_ERROR_STOP=1", "-c", `create database "${databaseName}"`],
    { encoding: "utf8" },
  );
  assert.equal(created.status, 0, created.stderr);

  const testUrl = new URL(databaseUrl);
  testUrl.pathname = `/${databaseName}`;

  try {
    const applied = spawnSync(
      "psql",
      [testUrl.toString(), "-v", "ON_ERROR_STOP=1", "-f", "tests/admin-auth-schema.sql"],
      { encoding: "utf8" },
    );
    assert.equal(applied.status, 0, `${applied.stdout}\n${applied.stderr}`);
    return await fn(testUrl.toString());
  } finally {
    spawnSync(
      "psql",
      [databaseUrl, "-v", "ON_ERROR_STOP=1", "-c", `drop database if exists "${databaseName}" with (force)`],
      { encoding: "utf8" },
    );
  }
}

test(
  "auth migration enables RLS, blocks anon/authenticated access, and keeps service-role session operations working",
  { skip: canRun ? false : "PostgreSQL test database is unavailable" },
  async () => {
    await withTestDatabase(async (url) => {
      const anonRead = runPsql(
        url,
        "set role anon; select count(*) from public.companies;",
      );
      assert.notEqual(anonRead.status, 0);
      assert.match(anonRead.stderr, /permission denied/i);

      const authenticatedAuthRead = runPsql(
        url,
        "set role authenticated; select count(*) from public.admin_sessions;",
      );
      assert.notEqual(authenticatedAuthRead.status, 0);
      assert.match(authenticatedAuthRead.stderr, /permission denied/i);

      const sessionCrud = runService(
        url,
        `
        insert into public.admin_sessions (token_hash, pin_fingerprint, expires_at)
        values (repeat('a', 64), repeat('b', 64), clock_timestamp() + interval '1 hour');
        select 'inserted=' || count(*)::text
        from public.admin_sessions where token_hash = repeat('a', 64);
        delete from public.admin_sessions where token_hash = repeat('a', 64);
        select 'remaining=' || count(*)::text from public.admin_sessions;
        `,
      );
      assert.equal(sessionCrud.status, 0, sessionCrud.stderr);
      assert.deepEqual(
        sessionCrud.stdout
          .trim()
          .split("\n")
          .map((line) => line.trim())
          .filter((line) => line.includes("=")),
        ["inserted=1", "remaining=0"],
      );
    });
  },
);

test(
  "PIN rate limiting is shared across connections, escalates after five failures, caps at five minutes, and can be cleared",
  { skip: canRun ? false : "PostgreSQL test database is unavailable" },
  async () => {
    await withTestDatabase(async (url) => {
      const claimSql = "select allowed, failures, retry_after_seconds from public.auth_claim_pin_attempt('admin_pin')";

      for (let attempt = 1; attempt <= 4; attempt += 1) {
        const result = runService(url, claimSql);
        assert.equal(result.status, 0, result.stderr);
        const claim = parseClaim(result.stdout);
        assert.equal(claim.allowed, true);
        assert.equal(claim.failures, attempt);
        assert.equal(claim.retryAfterSeconds, 0);
      }

      const [first, second] = await Promise.all([
        spawnPsql(url, `set role service_role; ${claimSql}`),
        spawnPsql(url, `set role service_role; ${claimSql}`),
      ]);
      const concurrentClaims = [parseClaim(first), parseClaim(second)];
      assert.equal(concurrentClaims.filter((claim) => claim.allowed).length, 1);
      assert.equal(concurrentClaims.filter((claim) => !claim.allowed).length, 1);
      assert.deepEqual(
        concurrentClaims.map((claim) => claim.failures),
        [5, 5],
      );
      const denied = concurrentClaims.find((claim) => !claim.allowed);
      assert.ok(denied);
      assert.ok(denied.retryAfterSeconds >= 1 && denied.retryAfterSeconds <= 30, JSON.stringify(concurrentClaims));

      const recorded = runService(
        url,
        "select failures, retry_after_seconds, locked_until is not null from public.auth_record_pin_failure('admin_pin')",
      );
      assert.equal(recorded.status, 0, recorded.stderr);
      const recordedParts = recorded.stdout.trim().split("\n").at(-1)?.split("|") ?? [];
      assert.equal(Number(recordedParts[0]), 5);
      assert.ok(Number(recordedParts[1]) >= 1 && Number(recordedParts[1]) <= 30);
      assert.equal(recordedParts[2], "t");

      const expectedLocks: [number, number][] = [
        [6, 60],
        [7, 120],
        [8, 240],
        [9, 300],
        [10, 300],
      ];

      for (const [expectedFailures, expectedLockSeconds] of expectedLocks) {
        const expired = runPsql(
          url,
          "update public.auth_rate_limit set locked_until = clock_timestamp() - interval '1 second' where scope = 'admin_pin'",
        );
        assert.equal(expired.status, 0, expired.stderr);

        const claimResult = runService(url, claimSql);
        assert.equal(claimResult.status, 0, claimResult.stderr);
        const claim = parseClaim(claimResult.stdout);
        assert.equal(claim.allowed, true);
        assert.equal(claim.failures, expectedFailures);
        assert.equal(claim.retryAfterSeconds, 0);

        const lockResult = runPsql(
          url,
          "select failures, round(extract(epoch from (locked_until - clock_timestamp())))::int from public.auth_rate_limit where scope = 'admin_pin'",
        );
        assert.equal(lockResult.status, 0, lockResult.stderr);
        const [failures, lockSeconds] = lockResult.stdout.trim().split("|");
        assert.equal(Number(failures), expectedFailures);
        assert.ok(
          Number(lockSeconds) >= expectedLockSeconds - 3 &&
            Number(lockSeconds) <= expectedLockSeconds + 1,
          `expected lock ~${expectedLockSeconds}s, got ${lockSeconds}s`,
        );
      }

      const cleared = runService(url, "select public.auth_clear_pin_failures('admin_pin')");
      assert.equal(cleared.status, 0, cleared.stderr);

      const afterClear = runPsql(
        url,
        "select failures, locked_until is null from public.auth_rate_limit where scope = 'admin_pin'",
      );
      assert.equal(afterClear.status, 0, afterClear.stderr);
      assert.equal(afterClear.stdout.trim(), "0|t");

      const nextClaim = runService(url, claimSql);
      assert.equal(nextClaim.status, 0, nextClaim.stderr);
      const claim = parseClaim(nextClaim.stdout);
      assert.equal(claim.allowed, true);
      assert.equal(claim.failures, 1);
      assert.equal(claim.retryAfterSeconds, 0);
    });
  },
);
