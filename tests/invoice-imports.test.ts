import assert from "node:assert/strict";
import test from "node:test";
import {
  groupInventoryByBatch,
  groupInvoiceRows,
  normalizeMaterialName,
  parseInvoiceText,
} from "../src/lib/invoice-imports-core.ts";

test("groups same material and batch across two invoices", () => {
  const grouped = groupInvoiceRows([
    { material_name: "ADOL", material_name_normalized: normalizeMaterialName("ADOL"), batch_code: "10455", quantity: 100, source_file_name: "a.pdf" },
    { material_name: "ADOL", material_name_normalized: normalizeMaterialName("ADOL"), batch_code: "10455", quantity: 250, source_file_name: "b.pdf" },
  ]);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].material_name, "ADOL");
  assert.equal(grouped[0].batch_code, "10455");
  assert.equal(grouped[0].invoice_quantity, 350);
  assert.deepEqual(grouped[0].source_files.sort(), ["a.pdf", "b.pdf"]);
});

test("same material with different batches stays separate", () => {
  const grouped = groupInvoiceRows([
    { material_name: "ADOL", material_name_normalized: normalizeMaterialName("ADOL"), batch_code: "10455", quantity: 100, source_file_name: "a.pdf" },
    { material_name: "ADOL", material_name_normalized: normalizeMaterialName("ADOL"), batch_code: "10456", quantity: 50, source_file_name: "a.pdf" },
  ]);
  assert.equal(grouped.length, 2);
  assert.deepEqual(grouped.map((r) => r.batch_code).sort(), ["10455", "10456"]);
});

test("same batch with different materials does not merge", () => {
  const grouped = groupInvoiceRows([
    { material_name: "ADOL", material_name_normalized: normalizeMaterialName("ADOL"), batch_code: "10455", quantity: 100, source_file_name: "a.pdf" },
    { material_name: "PANADOL", material_name_normalized: normalizeMaterialName("PANADOL"), batch_code: "10455", quantity: 100, source_file_name: "a.pdf" },
  ]);
  assert.equal(grouped.length, 2);
  assert.equal(grouped.reduce((s, r) => s + r.invoice_quantity, 0), 200);
});

test("same batch and same material with case/space differences merge into one row", () => {
  const grouped = groupInvoiceRows([
    { material_name: "moxai 400 mg", material_name_normalized: normalizeMaterialName("moxai 400 mg"), batch_code: "25S254", quantity: 10, source_file_name: "a.pdf" },
    { material_name: "MOXAI 400MG", material_name_normalized: normalizeMaterialName("MOXAI 400MG"), batch_code: "25S254", quantity: 20, source_file_name: "b.pdf" },
    { material_name: "Moxai  400   mg", material_name_normalized: normalizeMaterialName("Moxai  400   mg"), batch_code: "25S254", quantity: 30, source_file_name: "c.pdf" },
  ]);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].batch_code, "25S254");
  assert.equal(grouped[0].invoice_quantity, 60);
});

test("batch search returns all matching pallet locations and keeps inventory quantities separate", () => {
  const result = groupInventoryByBatch([
    { id: "p1", location_code: "F-03-04", item_name: "ADOL", batch_code: "10455", quantity: 100, status: "normal", company_id: null, company_name: null, row_code: "F", position_number: 3, level_number: 4, carton_packing: null, has_sticker: false, expiry_date: null, legacy_key: null, metadata: {}, search_text: null, created_at: "", updated_at: "", created_by: null, updated_by: null } as never,
    { id: "p2", location_code: "H-02-03", item_name: "ADOL", batch_code: "10455", quantity: 250, status: "normal", company_id: null, company_name: null, row_code: "H", position_number: 2, level_number: 3, carton_packing: null, has_sticker: false, expiry_date: null, legacy_key: null, metadata: {}, search_text: null, created_at: "", updated_at: "", created_by: null, updated_by: null } as never,
  ], "10455");
  assert.equal(result.length, 1);
  assert.equal(result[0].inventory_quantity, 350);
  assert.deepEqual(result[0].locations.map((l) => l.location_code), ["F-03-04", "H-02-03"]);
  assert.deepEqual(result[0].locations.map((l) => l.quantity), [100, 250]);
});

test("batch search returns empty for unknown batch", () => {
  const result = groupInventoryByBatch([
    { id: "p1", location_code: "F-03-04", item_name: "ADOL", batch_code: "10455", quantity: 100, status: "normal" } as never,
  ], "99999");
  assert.deepEqual(result, []);
});

test("parseInvoiceText extracts labeled and generic rows and ignores incomplete lines", () => {
  const text = `Invoice No: INV-1
Material: ADOL Batch: 10455 Qty: 100
PANADOL 77889 50
bad line
`;
  const rows = parseInvoiceText(text, "inv.txt");
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { material_name: "ADOL", batch_code: "10455", quantity: 100, source_invoice_number: "INV-1", note: "inv.txt" });
  assert.deepEqual(rows[1], { material_name: "PANADOL", batch_code: "77889", quantity: 50, source_invoice_number: "INV-1", note: "inv.txt" });
});

test("parseInvoiceText preserves leading zeros in batch code", () => {
  const rows = parseInvoiceText("ADOL 001245 10", "a.csv");
  assert.equal(rows[0].batch_code, "001245");
});
