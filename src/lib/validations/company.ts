import { z } from "zod";

export const companySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "اسم الشركة مطلوب")
    .max(160, "اسم الشركة طويل جداً"),
});

export const companyUpdateSchema = companySchema.extend({
  id: z.string().uuid("معرف الشركة غير صحيح"),
});

export type CompanyInput = z.infer<typeof companySchema>;
