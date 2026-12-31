import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

const databaseUrl = process.env.TEST_DATABASE_URL ?? "postgresql:///postgres";

function psqlAvailable(): boolean {
  const result = spawnSync(
    "psql",
    [databaseUrl, "-Atc", "select 1"],
    { encoding: "utf8" },
  );
  return result.status === 0;
}

const canRun = psqlAvailable();
const databaseName = `werhuose_realtime_test_${process.pid}_${Date.now()}`;

test(
  "realtime migration is idempotent and handles missing, existing and FOR ALL TABLES publications",
  { skip: canRun ? false : "PostgreSQL test database is unavailable" },
  () => {
    const created = spawnSync(
      "psql",
      [
        databaseUrl,
        "-v",
        "ON_ERROR_STOP=1",
        "-c",
        `create database "${databaseName}"`,
      ],
      { encoding: "utf8" },
    );
    assert.equal(created.status, 0, created.stderr);

    const testUrl = new URL(databaseUrl);
    testUrl.pathname = `/${databaseName}`;

    try {
      const result = spawnSync(
        "psql",
        [
          testUrl.toString(),
          "-v",
          "ON_ERROR_STOP=1",
          "-f",
          "tests/realtime-publication.sql",
        ],
        { encoding: "utf8" },
      );
      assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    } finally {
      spawnSync(
        "psql",
        [
          databaseUrl,
          "-v",
          "ON_ERROR_STOP=1",
          "-c",
          `drop database if exists "${databaseName}" with (force)`,
        ],
        { encoding: "utf8" },
      );
    }
  },
);
