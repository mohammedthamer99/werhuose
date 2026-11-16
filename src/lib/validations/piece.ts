import { z } from "zod";

const optionalNonNegativeNumber = z.preprocess(
  (value) => {
    if (value === "" || value === null || value === undefined) return null;
    return Number(value);
  },
  z
    .number({ message: "الكمية يجب أن تكون رقماً" })
    .min(0, "لا يمكن أن تكون الكمية سالبة")
    .max(1_000_000_000, "الكمية كبيرة جداً")
    .nullable(),
);

const optionalDate = z.preprocess(
  (value) => (value === "" || value === null || value === undefined ? null : value),
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "تاريخ الانتهاء غير صحيح")
    .nullable(),
);

export const pieceSchema = z.object({
  company_name: z.string().trim().max(160, "اسم الشركة طويل جداً").optional(),
  item_name: z
    .string()
    .trim()
    .min(1, "اسم المادة مطلوب")
    .max(200, "اسم المادة طويل جداً"),
  batch_code: z.string().trim().max(100, "كود المادة طويل جداً").optional(),
  quantity: optionalNonNegativeNumber,
  storage_location: z
    .string()
    .trim()
    .max(160, "مكان التخزين طويل جداً")
    .optional(),
  expiry_date: optionalDate,
});

export type PieceInput = z.infer<typeof pieceSchema>;
