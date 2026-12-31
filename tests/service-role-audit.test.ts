import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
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

function walk(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      walk(full, files);
    } else if (/\.(ts|tsx)$/.test(full)) {
      files.push(full);
    }
  }
  return files;
}

test("browser code cannot set x-admin-actor or reach the service-role client", () => {
  const files = walk("src");
  const sources = files.map((file) => ({
    file,
    source: readFileSync(file, "utf8"),
  }));

  const headerUsers = sources.filter(({ source }) =>
    source.includes("x-admin-actor"),
  );
  assert.deepEqual(
    headerUsers.map(({ file }) => file),
    ["src/lib/supabase/admin-raw.ts"],
    "x-admin-actor must only be created by the server-side Supabase admin client",
  );

  const adminRaw = readFileSync("src/lib/supabase/admin-raw.ts", "utf8");
  assert.match(adminRaw, /"x-admin-actor": "1"/);
  assert.doesNotMatch(adminRaw, /headers\(/, "incoming request headers must not feed the actor header");
  assert.doesNotMatch(adminRaw, /x-admin-actor.*process\.env|process\.env.*x-admin-actor/);

  const admin = readFileSync("src/lib/supabase/admin.ts", "utf8");
  assert.match(admin, /assertSessionUser\(await getSessionUser\(\)\)/);
  assert.ok(
    admin.indexOf("assertSessionUser") < admin.indexOf("createRawAdminClient"),
    "session validation must happen before creating the admin client",
  );

  for (const { file, source } of sources) {
    if (!/^\s*["']use client["']/.test(source)) continue;
    assert.doesNotMatch(source, /x-admin-actor|@supabase\/supabase-js|lib\/supabase\/admin/);
    assert.doesNotMatch(source, /SUPABASE_SERVICE_ROLE_KEY|createRawAdminClient/);
  }

  const rawImporters = sources
    .filter(({ source }) => source.includes("admin-raw"))
    .map(({ file }) => file)
    .sort();
  assert.deepEqual(rawImporters, [
    "src/lib/supabase/admin.ts",
    "src/lib/supabase/store.ts",
  ]);

  const auditDisablers = sources
    .filter(({ source }) => source.includes("audit: false"))
    .map(({ file }) => file);
  assert.deepEqual(auditDisablers, ["src/services/migration.service.ts"]);
});

test(
  "service-role runtime migration preserves audit logs and RPCs",
  { skip: canRun ? false : "PostgreSQL test database is unavailable" },
  () => {
    const databaseName = `werhuose_service_audit_test_${process.pid}_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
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
        [testUrl.toString(), "-v", "ON_ERROR_STOP=1", "-f", "tests/service-role-audit.sql"],
        { encoding: "utf8" },
      );
      assert.equal(applied.status, 0, `${applied.stdout}\n${applied.stderr}`);

      const forgedHeader = `select set_config('request.headers', '{"x-admin-actor":"1"}', true);`;
      const forgedAuth = runPsql(
        testUrl.toString(),
        `set role authenticated; ${forgedHeader} select public.withdraw_quantity('B-02-03', 1);`,
      );
      assert.notEqual(forgedAuth.status, 0);
      assert.match(forgedAuth.stderr, /permission denied/i);

      const forgedInsert = runPsql(
        testUrl.toString(),
        `set role authenticated; ${forgedHeader} insert into public.pallets (row_code, position_number, level_number, item_name) values ('D', 1, 1, 'مزور');`,
      );
      assert.notEqual(forgedInsert.status, 0);
      assert.match(forgedInsert.stderr, /permission denied/i);

      const forgedAnon = runPsql(
        testUrl.toString(),
        `set role anon; ${forgedHeader} select public.dashboard_stats();`,
      );
      assert.notEqual(forgedAnon.status, 0);
      assert.match(forgedAnon.stderr, /permission denied/i);

      const rerun = spawnSync(
        "psql",
        [testUrl.toString(), "-v", "ON_ERROR_STOP=1", "-f", "supabase/migrations/20261231000300_service_role_audit.sql"],
        { encoding: "utf8" },
      );
      assert.equal(rerun.status, 0, `${rerun.stdout}\n${rerun.stderr}`);

      const preserved = runPsql(
        testUrl.toString(),
        "select quantity || '|' || (select count(*) from public.activity_logs) from public.pallets where location_code = 'B-02-03';",
      );
      assert.equal(preserved.status, 0, preserved.stderr);
      assert.equal(preserved.stdout.trim(), "8|4");

      const postMigrationWrite = runPsql(
        testUrl.toString(),
        `set role service_role;
         select set_config('test.auth_role', 'service_role', true);
         ${forgedHeader}
         update public.pallets set quantity = 7 where location_code = 'B-02-03';
         select quantity from public.pallets where location_code = 'B-02-03';
         select count(*) from public.activity_logs
          where action_type = 'pallet_edit'
            and metadata ->> 'actor_name' = 'مدير النظام';`,
      );
      assert.equal(postMigrationWrite.status, 0, postMigrationWrite.stderr);
      assert.deepEqual(
        postMigrationWrite.stdout
          .trim()
          .split("\n")
          .map((line) => line.trim())
          .filter((line) => line === "7" || line === "1"),
        ["7", "1"],
      );
    } finally {
      spawnSync(
        "psql",
        [databaseUrl, "-v", "ON_ERROR_STOP=1", "-c", `drop database if exists "${databaseName}" with (force)`],
        { encoding: "utf8" },
      );
    }
  },
);
