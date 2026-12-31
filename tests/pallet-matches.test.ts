import assert from "node:assert/strict";
import test from "node:test";
import { findPalletMatchesWithClient } from "../src/lib/pallet-matches.ts";
import { normalizeArabic } from "../src/lib/utils.ts";

type FakeCompany = {
  id: string;
  name: string;
};

type FakePallet = {
  id: string;
  location_code: string;
  item_name: string;
  batch_code: string | null;
  quantity: number | null;
  status: "normal" | "hold" | "ret";
  company_id: string | null;
  search_text: string;
};

type FakeRow = Record<string, unknown>;
type FakeResponse = { data: FakeRow[] | null; error: Error | null };
type Call = { table: string; method: string; args: unknown[] };

type FakeQueryBuilder = {
  select(columns: string): FakeQueryBuilder;
  in(column: string, values: string[]): FakeQueryBuilder;
  or(expression: string): FakeQueryBuilder;
  order(
    column: string,
    options?: { ascending?: boolean },
  ): FakeQueryBuilder;
  range(from: number, to: number): Promise<FakeResponse>;
  then(
    onFulfilled?: ((value: FakeResponse) => unknown) | null,
    onRejected?: ((reason: unknown) => unknown) | null,
  ): Promise<unknown>;
};

function makePallet(
  pallet: Pick<
    FakePallet,
    "id" | "location_code" | "item_name" | "company_id"
  > &
    Partial<FakePallet>,
): FakePallet {
  const batchCode = pallet.batch_code ?? null;
  return {
    batch_code: batchCode,
    quantity: 10,
    status: "normal",
    search_text: normalizeArabic(`${pallet.item_name} ${batchCode ?? ""}`),
    ...pallet,
  };
}

function matchesOrFilter(row: FakeRow, expression: string): boolean {
  const conditions = expression.split(",").map((part) => {
    const match = /^([a-z_]+)\.ilike\.(.*)$/.exec(part);
    assert.ok(match, `Unsupported fake filter: ${part}`);
    return {
      column: match[1],
      needle: match[2].replace(/%/g, "").toLowerCase(),
    };
  });

  return conditions.some(({ column, needle }) => {
    const value = row[column];
    return (
      typeof value === "string" && value.toLowerCase().includes(needle)
    );
  });
}

function compareRows(a: FakeRow, b: FakeRow, column: string): number {
  const left = a[column];
  const right = b[column];
  if (typeof left !== "string" || typeof right !== "string") return 0;
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function createFakeClient(options: {
  companies: FakeCompany[];
  pallets: FakePallet[];
  companyError?: Error | null;
  palletError?: Error | null;
  pageCap?: number;
}) {
  const calls: Call[] = [];
  const pageCap = options.pageCap ?? Number.POSITIVE_INFINITY;

  const client = {
    from(table: "companies" | "pallets"): FakeQueryBuilder {
      let rows: FakeRow[] = (
        table === "companies" ? options.companies : options.pallets
      ).map((row) => ({ ...row }));
      const orders: { column: string; ascending: boolean }[] = [];
      let selected = ["*"];

      const builder: FakeQueryBuilder = {
        select(columns) {
          calls.push({ table, method: "select", args: [columns] });
          selected = columns.split(",").map((column) => column.trim());
          return builder;
        },
        in(column, values) {
          calls.push({ table, method: "in", args: [column, values] });
          rows = rows.filter(
            (row) =>
              row[column] !== null &&
              row[column] !== undefined &&
              values.includes(String(row[column])),
          );
          return builder;
        },
        or(expression) {
          calls.push({ table, method: "or", args: [expression] });
          rows = rows.filter((row) => matchesOrFilter(row, expression));
          return builder;
        },
        order(column, orderOptions = {}) {
          calls.push({ table, method: "order", args: [column, orderOptions] });
          orders.push({
            column,
            ascending: orderOptions.ascending ?? true,
          });
          return builder;
        },
        range(from, to) {
          calls.push({ table, method: "range", args: [from, to] });
          const error =
            table === "companies"
              ? options.companyError ?? null
              : options.palletError ?? null;
          if (error) return Promise.resolve({ data: null, error });

          const sorted = [...rows];
          for (const order of [...orders].reverse()) {
            sorted.sort((a, b) => {
              const result = compareRows(a, b, order.column);
              return order.ascending ? result : -result;
            });
          }

          const size = Math.max(
            0,
            Math.min(to - from + 1, pageCap),
          );
          const data = sorted
            .slice(from, from + size)
            .map((row) => {
              if (selected[0] === "*") return { ...row };
              const projected: FakeRow = {};
              for (const column of selected) {
                projected[column] = row[column];
              }
              return projected;
            });
          return Promise.resolve({ data, error: null });
        },
        then(onFulfilled, onRejected) {
          return builder
            .range(0, Number.MAX_SAFE_INTEGER)
            .then(onFulfilled, onRejected);
        },
      };

      return builder;
    },
  };

  return { client, calls };
}

async function runFind(
  client: ReturnType<typeof createFakeClient>["client"],
  input: Parameters<typeof findPalletMatchesWithClient>[1],
) {
  return findPalletMatchesWithClient(
    client as unknown as Parameters<typeof findPalletMatchesWithClient>[0],
    input,
  );
}

const COMPANY_A: FakeCompany = { id: "company-a", name: "شركة أ" };
const COMPANY_B: FakeCompany = { id: "company-b", name: "شركة ب" };

test("findPalletMatches requires both batch code and company to match", async () => {
  const { client, calls } = createFakeClient({
    companies: [COMPANY_A, COMPANY_B],
    pallets: [
      makePallet({
        id: "a-match",
        location_code: "A-01",
        item_name: "شامبو",
        batch_code: "BATCH-1",
        company_id: COMPANY_A.id,
      }),
      makePallet({
        id: "b-match",
        location_code: "B-01",
        item_name: "شامبو",
        batch_code: "BATCH-1",
        company_id: COMPANY_B.id,
      }),
      makePallet({
        id: "a-other-batch",
        location_code: "A-02",
        item_name: "شامبو",
        batch_code: "BATCH-2",
        company_id: COMPANY_A.id,
      }),
      makePallet({
        id: "unassigned",
        location_code: "N-01",
        item_name: "شامبو",
        batch_code: "BATCH-1",
        company_id: null,
      }),
    ],
  });

  const matches = await runFind(client, {
    itemName: "شامبو",
    batchCode: "BATCH-1",
    companyName: COMPANY_A.name,
  });

  assert.deepEqual(
    matches.map((match) => match.location_code),
    ["A-01"],
  );
  assert.equal(matches[0].company_id, COMPANY_A.id);
  assert.ok(
    calls.some(
      (call) =>
        call.table === "pallets" &&
        call.method === "in" &&
        call.args[0] === "company_id",
    ),
  );
});

test("findPalletMatches excludes other companies and unassigned records when company is selected", async () => {
  const { client } = createFakeClient({
    companies: [COMPANY_A, COMPANY_B],
    pallets: [
      makePallet({
        id: "a-item",
        location_code: "A-01",
        item_name: "شامبو",
        company_id: COMPANY_A.id,
      }),
      makePallet({
        id: "b-item",
        location_code: "B-01",
        item_name: "شامبو",
        company_id: COMPANY_B.id,
      }),
      makePallet({
        id: "null-item",
        location_code: "N-01",
        item_name: "شامبو",
        company_id: null,
      }),
    ],
  });

  const matches = await runFind(client, {
    itemName: "شامبو",
    companyName: COMPANY_A.name,
  });

  assert.deepEqual(
    matches.map((match) => match.location_code),
    ["A-01"],
  );
  assert.ok(matches.every((match) => match.company_id === COMPANY_A.id));
});

test("findPalletMatches searches across all companies when company is not selected", async () => {
  const { client } = createFakeClient({
    companies: [COMPANY_A, COMPANY_B],
    pallets: [
      makePallet({
        id: "a-item",
        location_code: "A-01",
        item_name: "شامبو",
        company_id: COMPANY_A.id,
      }),
      makePallet({
        id: "b-item",
        location_code: "B-01",
        item_name: "شامبو",
        company_id: COMPANY_B.id,
      }),
      makePallet({
        id: "null-item",
        location_code: "N-01",
        item_name: "شامبو",
        company_id: null,
      }),
    ],
  });

  const matches = await runFind(client, { itemName: "شامبو" });

  assert.deepEqual(
    matches.map((match) => [
      match.location_code,
      match.company_id,
      match.company_name,
    ]),
    [
      ["A-01", COMPANY_A.id, COMPANY_A.name],
      ["B-01", COMPANY_B.id, COMPANY_B.name],
      ["N-01", null, null],
    ],
  );
});

test("findPalletMatches paginates beyond 500 candidates and returns the first 5 matches", async () => {
  const pallets: FakePallet[] = [];
  for (let index = 0; index < 520; index += 1) {
    pallets.push(
      makePallet({
        id: `non-match-${index}`,
        location_code: `A-${String(index).padStart(4, "0")}`,
        item_name: "شامبو",
        batch_code: "BATCH-10",
        company_id: COMPANY_A.id,
      }),
    );
  }
  for (let index = 1; index <= 7; index += 1) {
    pallets.push(
      makePallet({
        id: `match-${index}`,
        location_code: `Z-${String(index).padStart(4, "0")}`,
        item_name: "شامبو",
        batch_code: "BATCH-1",
        company_id: COMPANY_A.id,
      }),
    );
  }

  const { client, calls } = createFakeClient({
    companies: [COMPANY_A],
    pallets,
    pageCap: 200,
  });

  const matches = await runFind(client, {
    itemName: "",
    batchCode: "BATCH-1",
    companyName: COMPANY_A.name,
  });

  assert.deepEqual(
    matches.map((match) => match.location_code),
    ["Z-0001", "Z-0002", "Z-0003", "Z-0004", "Z-0005"],
  );
  assert.ok(matches.every((match) => match.batch_code === "BATCH-1"));
  assert.ok(
    calls.filter(
      (call) => call.table === "pallets" && call.method === "range",
    ).length > 1,
  );
});

test("findPalletMatches returns an empty list when there are no matches", async () => {
  const { client } = createFakeClient({
    companies: [COMPANY_A],
    pallets: [
      makePallet({
        id: "a-item",
        location_code: "A-01",
        item_name: "شامبو",
        batch_code: "BATCH-1",
        company_id: COMPANY_A.id,
      }),
    ],
  });

  const matches = await runFind(client, {
    itemName: "غير موجود",
    companyName: COMPANY_A.name,
  });

  assert.deepEqual(matches, []);
});

test("findPalletMatches returns an empty list when the selected company does not exist", async () => {
  const { client, calls } = createFakeClient({
    companies: [COMPANY_A],
    pallets: [
      makePallet({
        id: "a-item",
        location_code: "A-01",
        item_name: "شامبو",
        batch_code: "BATCH-1",
        company_id: COMPANY_A.id,
      }),
    ],
  });

  const matches = await runFind(client, {
    itemName: "شامبو",
    batchCode: "BATCH-1",
    companyName: "شركة غير موجودة",
  });

  assert.deepEqual(matches, []);
  assert.equal(
    calls.filter((call) => call.table === "pallets").length,
    0,
  );
});

test("findPalletMatches normalizes Arabic text in filters and matches", async () => {
  const { client } = createFakeClient({
    companies: [COMPANY_A, COMPANY_B],
    pallets: [
      makePallet({
        id: "batch-item",
        location_code: "A-01",
        item_name: "شامبو",
        batch_code: "BATCH-1",
        company_id: COMPANY_A.id,
      }),
      makePallet({
        id: "arabic-item",
        location_code: "A-02",
        item_name: "أحمد",
        batch_code: null,
        company_id: COMPANY_A.id,
      }),
    ],
  });

  const batchMatches = await runFind(client, {
    itemName: "شامبو",
    batchCode: "batch-1",
    companyName: "شركه ا",
  });
  assert.deepEqual(
    batchMatches.map((match) => match.location_code),
    ["A-01"],
  );

  const itemMatches = await runFind(client, {
    itemName: "احمد",
    companyName: "شركه ا",
  });
  assert.deepEqual(
    itemMatches.map((match) => match.location_code),
    ["A-02"],
  );
});

test("findPalletMatches propagates database errors instead of returning misleading empty results", async () => {
  const palletFailure = createFakeClient({
    companies: [COMPANY_A],
    pallets: [],
    palletError: new Error("pallets unavailable"),
  });
  await assert.rejects(
    () => runFind(palletFailure.client, { itemName: "شامبو" }),
    /pallets unavailable/,
  );

  const companyFailure = createFakeClient({
    companies: [COMPANY_A],
    pallets: [],
    companyError: new Error("companies unavailable"),
  });
  await assert.rejects(
    () =>
      runFind(companyFailure.client, {
        itemName: "شامبو",
        companyName: COMPANY_A.name,
      }),
    /companies unavailable/,
  );

  const namesFailure = createFakeClient({
    companies: [COMPANY_A],
    pallets: [
      makePallet({
        id: "a-item",
        location_code: "A-01",
        item_name: "شامبو",
        company_id: COMPANY_A.id,
      }),
    ],
    companyError: new Error("company names unavailable"),
  });
  await assert.rejects(
    () => runFind(namesFailure.client, { itemName: "شامبو" }),
    /company names unavailable/,
  );
});
