import assert from "node:assert/strict";
import test from "node:test";
import {
  buildPalletMetadata,
  derivePrimaryItem,
  getPalletItems,
  palletItemsTitle,
  prefillPrimaryFromItems,
} from "../src/lib/pallet-items.ts";

function basePallet(overrides: Record<string, unknown> = {}) {
  return {
    item_name: "شامبو",
    batch_code: "B1",
    quantity: 10,
    carton_packing: 100,
    expiry_date: "2027-01-01",
    has_sticker: true,
    metadata: {},
    ...overrides,
  };
}

test("getPalletItems falls back to the primary columns for single-item pallets", () => {
  const items = getPalletItems(basePallet());
  assert.deepEqual(items, [
    {
      item_name: "شامبو",
      batch_code: "B1",
      quantity: 10,
      carton_packing: 100,
      expiry_date: "2027-01-01",
      has_sticker: true,
    },
  ]);
});

test("getPalletItems reads stored metadata items", () => {
  const items = getPalletItems(
    basePallet({
      metadata: {
        items: [
          {
            item_name: "شامبو",
            batch_code: "B1",
            quantity: 4,
            carton_packing: 100,
            expiry_date: "2027-01-01",
            has_sticker: true,
          },
          {
            item_name: "صابون",
            batch_code: "B2",
            quantity: 6,
            carton_packing: 50,
            expiry_date: "2026-12-31",
            has_sticker: false,
          },
        ],
      },
    }),
  );
  assert.equal(items.length, 2);
  assert.equal(items[1]?.item_name, "صابون");
  assert.equal(items[1]?.carton_packing, 50);
  assert.equal(items[1]?.expiry_date, "2026-12-31");
  assert.equal(items[1]?.has_sticker, false);
  assert.equal(palletItemsTitle(basePallet({ metadata: { items } })), "شامبو +1");
});

test("derivePrimaryItem keeps first item name and sums quantities", () => {
  const primary = derivePrimaryItem([
    {
      item_name: "شامبو",
      batch_code: "B1",
      quantity: 4,
      carton_packing: 100,
      expiry_date: "2027-02-01",
      has_sticker: true,
    },
    {
      item_name: "صابون",
      batch_code: "B2",
      quantity: 6,
      carton_packing: 50,
      expiry_date: "2026-12-31",
      has_sticker: false,
    },
    {
      item_name: "كريم",
      batch_code: null,
      quantity: null,
      carton_packing: null,
      expiry_date: null,
      has_sticker: true,
    },
  ]);
  assert.deepEqual(primary, {
    item_name: "شامبو",
    batch_code: "B1",
    quantity: 10,
    carton_packing: 100,
    expiry_date: "2026-12-31",
    has_sticker: false,
  });
});

test("buildPalletMetadata stores items for multi-item pallets and clears them for single", () => {
  const multi = buildPalletMetadata(
    { note: "keep" },
    [
      {
        item_name: "أ",
        batch_code: "1",
        quantity: 1,
        carton_packing: 10,
        expiry_date: "2027-01-01",
        has_sticker: true,
      },
      {
        item_name: "ب",
        batch_code: null,
        quantity: 2,
        carton_packing: null,
        expiry_date: null,
        has_sticker: false,
      },
    ],
  );
  assert.equal((multi as Record<string, unknown>).note, "keep");
  assert.equal(
    ((multi as Record<string, unknown>).items as unknown[]).length,
    2,
  );

  const single = buildPalletMetadata(multi, [
    {
      item_name: "أ",
      batch_code: "1",
      quantity: 1,
      carton_packing: 10,
      expiry_date: "2027-01-01",
      has_sticker: true,
    },
  ]);
  assert.equal("items" in (single as Record<string, unknown>), false);
  assert.equal((single as Record<string, unknown>).note, "keep");
});

test("prefillPrimaryFromItems copies the first item into primary fields", () => {
  const result = prefillPrimaryFromItems({
    item_name: "",
    batch_code: "",
    quantity: "",
    items: [
      {
        item_name: "شامبو",
        batch_code: "B1",
        quantity: "3",
        carton_packing: "100",
        expiry_date: "2027-01-01",
        has_sticker: "true",
      },
      { item_name: "صابون", batch_code: "B2", quantity: "5" },
    ],
  });
  assert.equal(result.item_name, "شامبو");
  assert.equal(result.batch_code, "B1");
  assert.equal(result.quantity, "3");
});
