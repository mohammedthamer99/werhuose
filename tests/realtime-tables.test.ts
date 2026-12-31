import assert from "node:assert/strict";
import test from "node:test";
import { tablesForPath } from "../src/lib/realtime-tables.ts";

test("stickers realtime listens to sticker tables and material sources", () => {
  const tables = tablesForPath("/stickers");
  assert.deepEqual(
    new Set(tables),
    new Set([
      "sticker_employees",
      "sticker_production_records",
      "pallets",
      "pieces",
    ]),
  );
});

test("realtime table mapping stays scoped per route", () => {
  assert.deepEqual(
    new Set(tablesForPath("/inventory")),
    new Set(["pallets", "companies"]),
  );
  assert.deepEqual(
    new Set(tablesForPath("/pieces")),
    new Set(["pieces", "companies"]),
  );
  assert.deepEqual(tablesForPath("/settings"), []);
});

test("realtime table lists do not duplicate subscriptions", () => {
  for (const pathname of [
    "/",
    "/dashboard",
    "/activity-log",
    "/companies",
    "/search",
    "/pieces",
    "/inventory",
    "/pallets",
    "/warehouse-map",
    "/stickers",
  ]) {
    const tables = tablesForPath(pathname);
    assert.equal(tables.length, new Set(tables).size, pathname);
  }
});
