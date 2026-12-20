import { z } from "zod";

const nonEmpty = (label: string, max = 200) =>
  z
    .string()
    .trim()
    .min(1, `${label} مطلوب`)
    .max(max, `${label} طويل جداً`);

export function isValidISODate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const optionalDate = z.preprocess(
  (value) => (value === "" || value === null || value === undefined ? undefined : value),
  z
    .string()
    .trim()
    .refine(isValidISODate, "التاريخ غير صحيح")
    .optional(),
);

export const stickerEmployeeSchema = z.object({
  full_name: nonEmpty("اسم الموظف", 120),
});

export const stickerEmployeeUpdateSchema = z.object({
  id: z.string().uuid("معرف الموظف غير صحيح"),
  full_name: nonEmpty("اسم الموظف", 120),
  is_active: z.boolean(),
});

const productionRecordBase = z.object({
  employee_id: z.string().uuid("اختر موظفاً صحيحاً"),
  material_name: nonEmpty("اسم المادة", 200),
  batch_code: nonEmpty("رقم الباج", 100),
  quantity: z.coerce
    .number({ message: "الكمية مطلوبة" })
    .int("الكمية يجب أن تكون عدداً صحيحاً")
    .positive("الكمية يجب أن تكون أكبر من صفر")
    .max(1_000_000_000, "الكمية كبيرة جداً"),
  production_date: optionalDate,
});

export const stickerProductionRecordSchema = productionRecordBase;

export const stickerProductionRecordUpdateSchema = productionRecordBase.and(
  z.object({
    id: z.string().uuid("معرف السجل غير صحيح"),
  }),
);

export type StickerSummarySource = {
  employee_id: string;
  employee_name: string | null;
  material_name: string;
  batch_code: string;
  quantity: number;
};

export type StickerSummary = {
  totalQuantity: number;
  recordsCount: number;
  byEmployee: {
    employee_id: string;
    employee_name: string;
    quantity: number;
    records_count: number;
  }[];
  byMaterial: {
    material_name: string;
    quantity: number;
    records_count: number;
  }[];
  byBatch: {
    batch_code: string;
    quantity: number;
    records_count: number;
  }[];
};

export function summarizeProductionRecords(
  rows: StickerSummarySource[],
): StickerSummary {
  let totalQuantity = 0;
  const employees = new Map<
    string,
    { employee_id: string; employee_name: string; quantity: number; records_count: number }
  >();
  const materials = new Map<
    string,
    { material_name: string; quantity: number; records_count: number }
  >();
  const batches = new Map<
    string,
    { batch_code: string; quantity: number; records_count: number }
  >();

  for (const row of rows) {
    const quantity = Math.max(0, Number(row.quantity) || 0);
    totalQuantity += quantity;

    const employee = employees.get(row.employee_id) ?? {
      employee_id: row.employee_id,
      employee_name: row.employee_name?.trim() || "غير معروف",
      quantity: 0,
      records_count: 0,
    };
    employee.quantity += quantity;
    employee.records_count += 1;
    employees.set(row.employee_id, employee);

    const materialKey = row.material_name.trim();
    const material = materials.get(materialKey) ?? {
      material_name: materialKey,
      quantity: 0,
      records_count: 0,
    };
    material.quantity += quantity;
    material.records_count += 1;
    materials.set(materialKey, material);

    const batchKey = row.batch_code.trim();
    const batch = batches.get(batchKey) ?? {
      batch_code: batchKey,
      quantity: 0,
      records_count: 0,
    };
    batch.quantity += quantity;
    batch.records_count += 1;
    batches.set(batchKey, batch);
  }

  return {
    totalQuantity,
    recordsCount: rows.length,
    byEmployee: Array.from(employees.values()).sort(
      (a, b) => b.quantity - a.quantity,
    ),
    byMaterial: Array.from(materials.values()).sort(
      (a, b) => b.quantity - a.quantity,
    ),
    byBatch: Array.from(batches.values()).sort(
      (a, b) => b.quantity - a.quantity,
    ),
  };
}
