import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import test from "node:test";

const databaseUrl = process.env.TEST_DATABASE_URL ?? "postgresql:///postgres";

function runPsql(url: string, args: string[]) {
  return spawnSync("psql", [url, "-v", "ON_ERROR_STOP=1", ...args], {
    encoding: "utf8",
  });
}

function runPsqlAsync(url: string, sql: string): Promise<{
  status: number | null;
  stdout: string;
  stderr: string;
}> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "psql",
      [url, "-v", "ON_ERROR_STOP=1", "-At", "-c", sql],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

test("atomic pallet move/replacement and multi-item withdrawal", async () => {
  const databaseName = `weruho_atomic_pallet_${process.pid}_${Date.now()}`;
  const created = runPsql(databaseUrl, ["-c", `create database "${databaseName}"`]);
  assert.equal(created.status, 0, created.stderr);

  const testUrl = new URL(databaseUrl);
  testUrl.pathname = `/${databaseName}`;

  try {
    const setup = runPsql(testUrl.toString(), [
      "-f",
      "tests/atomic-pallet-operations.sql",
    ]);
    assert.equal(setup.status, 0, `${setup.stdout}\n${setup.stderr}`);

    const concurrentCall = `set role service_role;
      select set_config('test.auth_role', 'service_role', false);
      select set_config('test.auth_uid', '', false);
      select set_config('request.headers', '{"x-admin-actor":"1"}', false);
      select public.withdraw_multi_item(
        'H-01-01', 0, 'تزامن أول', 'H1', 10, 4, false
      );`;

    const [first, second] = await Promise.all([
      runPsqlAsync(testUrl.toString(), concurrentCall),
      runPsqlAsync(testUrl.toString(), concurrentCall),
    ]);
    const successes = [first, second].filter((result) => result.status === 0);
    const failures = [first, second].filter((result) => result.status !== 0);
    assert.equal(successes.length, 1, JSON.stringify([first, second]));
    assert.equal(failures.length, 1, JSON.stringify([first, second]));
    assert.match(failures[0]!.stderr, /تغيرت بيانات المواد/);

    const finalState = runPsql(testUrl.toString(), [
      "-At",
      "-c",
      "select metadata #>> '{items,0,quantity}' || '|' || (select count(*) from public.activity_logs where action_type = 'withdraw' and item_name = 'تزامن أول') from public.pallets where location_code = 'H-01-01';",
    ]);
    assert.equal(finalState.status, 0, finalState.stderr);
    assert.equal(finalState.stdout.trim(), "6|1");
  } finally {
    runPsql(databaseUrl, [
      "-c",
      `drop database if exists "${databaseName}" with (force)`,
    ]);
  }
});
