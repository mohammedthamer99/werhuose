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

test("fetchAllRows handles servers that cap pages below 1000 without loss or duplicates", async () => {
  const result = await fetchAllRows<number>(makeServer(2500, 400));
  assert.equal(result.length, 2500);
  assert.equal(new Set(result).size, 2500);
  assert.deepEqual(
    result,
    Array.from({ length: 2500 }, (_, index) => index + 1),
  );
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

test("fetchAllRows retries a failed page before continuing", async () => {
  const server = makeServer(2500, 400);
  let calls = 0;
  const result = await fetchAllRows<number>(async (from, to) => {
    calls += 1;
    if (calls === 2) {
      return { data: null, error: { message: "temporary failure" } };
    }
    return server(from, to);
  });

  assert.equal(calls, 9);
  assert.equal(result.length, 2500);
  assert.equal(result[2499], 2500);
});

test("fetchAllRows throws after retries are exhausted instead of returning partial rows", async () => {
  const server = makeServer(2500, 400);
  let calls = 0;
  await assert.rejects(
    () =>
      fetchAllRows<number>(async (from, to) => {
        calls += 1;
        if (from >= 400) {
          return { data: null, error: { message: "page unavailable" } };
        }
        return server(from, to);
      }),
    /page unavailable/,
  );
  assert.equal(calls, 3);
});

test("fetchAllRows preserves thrown page errors after retries", async () => {
  let calls = 0;
  await assert.rejects(
    () =>
      fetchAllRows<number>(async () => {
        calls += 1;
        throw new Error("network down");
      }),
    /network down/,
  );
  assert.equal(calls, 2);
});
