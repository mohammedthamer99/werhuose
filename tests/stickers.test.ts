import assert from "node:assert/strict";
import test from "node:test";
import {
  isValidISODate,
  stickerEmployeeSchema,
  stickerEmployeeUpdateSchema,
  stickerProductionRecordSchema,
  stickerProductionRecordUpdateSchema,
  summarizeProductionRecords,
} from "../src/lib/stickers.ts";

const UUID_1 = "11111111-1111-4111-8111-111111111111";
const UUID_2 = "22222222-2222-4222-8222-222222222222";

test("isValidISODate accepts real dates and rejects invalid ones", () => {
  assert.equal(isValidISODate("2026-12-19"), true);
  assert.equal(isValidISODate("2026-02-28"), true);
  assert.equal(isValidISODate("2026-02-30"), false);
  assert.equal(isValidISODate("19-12-2026"), false);
  assert.equal(isValidISODate(""), false);
});

test("employee schemas validate names and activation state", () => {
  const valid = stickerEmployeeSchema.safeParse({ full_name: "  أحمد علي  " });
  assert.equal(valid.success, true);
  if (valid.success) assert.equal(valid.data.full_name, "أحمد علي");

  assert.equal(stickerEmployeeSchema.safeParse({ full_name: "   " }).success, false);
  assert.equal(
    stickerEmployeeSchema.safeParse({ full_name: "x".repeat(121) }).success,
    false,
  );

  assert.equal(
    stickerEmployeeUpdateSchema.safeParse({
      id: UUID_1,
      full_name: "أحمد علي",
      is_active: false,
    }).success,
    true,
  );
  assert.equal(
    stickerEmployeeUpdateSchema.safeParse({
      id: "not-a-uuid",
      full_name: "أحمد علي",
      is_active: false,
    }).success,
    false,
  );
  assert.equal(
    stickerEmployeeUpdateSchema.safeParse({
      id: UUID_1,
      full_name: "أحمد علي",
      is_active: "yes",
    }).success,
    false,
  );
});

test("production record schema validates required fields and quantity", () => {
  const valid = stickerProductionRecordSchema.safeParse({
    employee_id: UUID_1,
    material_name: "ستيكر شفاف",
    batch_code: "B-2026-01",
    quantity: "120",
    production_date: "2026-12-19",
  });
  assert.equal(valid.success, true);
  if (valid.success) {
    assert.equal(valid.data.quantity, 120);
    assert.equal(valid.data.production_date, "2026-12-19");
  }

  const withoutDate = stickerProductionRecordSchema.safeParse({
    employee_id: UUID_1,
    material_name: "ستيكر شفاف",
    batch_code: "B-2026-01",
    quantity: 50,
    production_date: "",
  });
  assert.equal(withoutDate.success, true);
  if (withoutDate.success) assert.equal(withoutDate.data.production_date, undefined);

  assert.equal(
    stickerProductionRecordSchema.safeParse({
      employee_id: UUID_1,
      material_name: "   ",
      batch_code: "B-1",
      quantity: 10,
    }).success,
    false,
  );
  assert.equal(
    stickerProductionRecordSchema.safeParse({
      employee_id: UUID_1,
      material_name: "مادة",
      batch_code: "B-1",
      quantity: 0,
    }).success,
    false,
  );
  assert.equal(
    stickerProductionRecordSchema.safeParse({
      employee_id: UUID_1,
      material_name: "مادة",
      batch_code: "B-1",
      quantity: 2.5,
    }).success,
    false,
  );
  assert.equal(
    stickerProductionRecordSchema.safeParse({
      employee_id: "bad",
      material_name: "مادة",
      batch_code: "B-1",
      quantity: 5,
    }).success,
    false,
  );
  assert.equal(
    stickerProductionRecordSchema.safeParse({
      employee_id: UUID_1,
      material_name: "مادة",
      batch_code: "B-1",
      quantity: 5,
      production_date: "2026-13-40",
    }).success,
    false,
  );
});

test("production update schema requires a valid record id", () => {
  const base = {
    employee_id: UUID_1,
    material_name: "مادة",
    batch_code: "B-1",
    quantity: 10,
  };
  assert.equal(
    stickerProductionRecordUpdateSchema.safeParse({ ...base, id: UUID_2 }).success,
    true,
  );
  assert.equal(
    stickerProductionRecordUpdateSchema.safeParse({ ...base, id: "bad" }).success,
    false,
  );
});

test("summarizeProductionRecords groups by employee, material and batch", () => {
  const summary = summarizeProductionRecords([
    {
      employee_id: UUID_1,
      employee_name: "أحمد",
      material_name: "ستيكر شفاف",
      batch_code: "B-1",
      quantity: 100,
    },
    {
      employee_id: UUID_1,
      employee_name: "أحمد",
      material_name: "ستيكر أبيض",
      batch_code: "B-2",
      quantity: 50,
    },
    {
      employee_id: UUID_2,
      employee_name: "خالد",
      material_name: "ستيكر شفاف",
      batch_code: "B-1",
      quantity: 30,
    },
  ]);

  assert.equal(summary.totalQuantity, 180);
  assert.equal(summary.recordsCount, 3);

  assert.deepEqual(
    summary.byEmployee.map((row) => [row.employee_name, row.quantity, row.records_count]),
    [
      ["أحمد", 150, 2],
      ["خالد", 30, 1],
    ],
  );

  assert.deepEqual(
    summary.byMaterial.map((row) => [row.material_name, row.quantity, row.records_count]),
    [
      ["ستيكر شفاف", 130, 2],
      ["ستيكر أبيض", 50, 1],
    ],
  );

  assert.deepEqual(
    summary.byBatch.map((row) => [row.batch_code, row.quantity, row.records_count]),
    [
      ["B-1", 130, 2],
      ["B-2", 50, 1],
    ],
  );
});

test("summarizeProductionRecords handles empty and unknown employee names", () => {
  assert.deepEqual(summarizeProductionRecords([]), {
    totalQuantity: 0,
    recordsCount: 0,
    byEmployee: [],
    byMaterial: [],
    byBatch: [],
  });

  const summary = summarizeProductionRecords([
    {
      employee_id: UUID_1,
      employee_name: null,
      material_name: " مادة ",
      batch_code: " B-9 ",
      quantity: 5,
    },
  ]);
  assert.equal(summary.byEmployee[0]?.employee_name, "غير معروف");
  assert.equal(summary.byMaterial[0]?.material_name, "مادة");
  assert.equal(summary.byBatch[0]?.batch_code, "B-9");
});
