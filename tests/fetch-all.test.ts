import assert from "node:assert/strict";
import test from "node:test";
import { fetchAllRows } from "../src/lib/supabase/fetch-all.ts";

function makeServer(total: number, serverCap = Infinity) {
  const rows = Array.from({ length: total }, (_, index) => index + 1);
  return async (from: number, to: number) => {
    const size = Math.min(to - from + 1, serverCap);
    return {
      data: rows.slice(from, from + size),
      error: null,
    };
  };
}

test("fetchAllRows collects every row across multiple pages", async () => {
  const result = await fetchAllRows<number>(makeServer(2500));
  assert.equal(result.length, 2500);
  assert.equal(result[0], 1);
  assert.equal(result[2499], 2500);
});

test("fetchAllRows handles servers that cap pages below 1000", async () => {
  const result = await fetchAllRows<number>(makeServer(2500, 400));
  assert.equal(result.length, 2500);
  assert.equal(result[2499], 2500);
});

test("fetchAllRows respects maxRows", async () => {
  const result = await fetchAllRows<number>(makeServer(2500), 1500);
  assert.equal(result.length, 1500);
  assert.equal(result[1499], 1500);
});

test("fetchAllRows stops on empty result", async () => {
  const result = await fetchAllRows<number>(async () => ({
    data: [],
    error: null,
  }));
  assert.deepEqual(result, []);
});
