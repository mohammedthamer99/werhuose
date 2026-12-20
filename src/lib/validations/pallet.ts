import { z } from "zod";
import {
  isValidLocation,
  POSITIONS_PER_ROW,
  WAREHOUSE_ROWS,
} from "@/lib/locations";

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

const optionalCartonPacking = z.preprocess(
  (value) => {
    if (value === "" || value === null || value === undefined) return null;
    return Number(value);
  },
  z
    .number({ message: "تعبئة الكرتون يجب أن تكون رقماً" })
    .min(0, "تعبئة الكرتون لا يمكن أن تكون سالبة")
    .max(1_000_000_000, "تعبئة الكرتون كبيرة جداً")
    .nullable(),
);

const optionalDate = z.preprocess(
  (value) => (value === "" || value === null || value === undefined ? null : value),
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "تاريخ الانتهاء غير صحيح")
    .nullable(),
);

export const palletSchema = z
  .object({
    row_code: z.enum(WAREHOUSE_ROWS, { message: "اختر صفاً صحيحاً" }),
    position_number: z.coerce
      .number({ message: "رقم الموقع مطلوب" })
      .int("رقم الموقع يجب أن يكون عدداً صحيحاً")
      .min(1, "رقم الموقع من 1 إلى 54")
      .max(POSITIONS_PER_ROW, "رقم الموقع من 1 إلى 54"),
    level_number: z.coerce
      .number({ message: "رقم الدور مطلوب" })
      .int("رقم الدور يجب أن يكون عدداً صحيحاً")
      .min(1, "رقم الدور غير صحيح")
      .max(5, "رقم الدور غير صحيح"),
    company_name: z.string().trim().max(160, "اسم الشركة طويل جداً").optional(),
    item_name: z
      .string()
      .trim()
      .min(1, "اسم المادة مطلوب")
      .max(200, "اسم المادة طويل جداً"),
    batch_code: z.string().trim().max(100, "كود المادة طويل جداً").optional(),
    quantity: optionalNonNegativeNumber,
    carton_packing: optionalCartonPacking,
    has_sticker: z.preprocess(
      (value) => value === true || value === "true",
      z.boolean(),
    ),
    status: z.enum(["normal", "hold", "ret"], { message: "حالة المادة غير صحيحة" }),
    expiry_date: optionalDate,
  })
  .superRefine((value, ctx) => {
    if (!isValidLocation(value.row_code, value.position_number, value.level_number)) {
      ctx.addIssue({
        code: "custom",
        path: ["level_number"],
        message: `الصف ${value.row_code} يحتوي على 5 أدوار فقط`,
      });
    }
  });

export type PalletInput = z.infer<typeof palletSchema>;

export const withdrawSchema = z.object({
  location: z.string().trim().min(1),
  quantity: z.coerce
    .number({ message: "اكتب الكمية المطلوب سحبها" })
    .positive("الكمية يجب أن تكون أكبر من صفر")
    .max(1_000_000_000, "الكمية كبيرة جداً"),
});

export const moveSchema = z
  .object({
    source: z.string().trim().min(1),
    row_code: z.enum(WAREHOUSE_ROWS, { message: "اختر صفاً صحيحاً" }),
    position_number: z.coerce
      .number({ message: "رقم الموقع مطلوب" })
      .int()
      .min(1, "رقم الموقع من 1 إلى 54")
      .max(POSITIONS_PER_ROW, "رقم الموقع من 1 إلى 54"),
    level_number: z.coerce
      .number({ message: "رقم الدور مطلوب" })
      .int()
      .min(1, "رقم الدور غير صحيح")
      .max(5, "رقم الدور غير صحيح"),
  })
  .superRefine((value, ctx) => {
    if (!isValidLocation(value.row_code, value.position_number, value.level_number)) {
      ctx.addIssue({
        code: "custom",
        path: ["level_number"],
        message: `الصف ${value.row_code} يحتوي على 5 أدوار فقط`,
      });
    }
  });
