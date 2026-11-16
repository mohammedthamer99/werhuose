import { z } from "zod";

export const createUserSchema = z.object({
  full_name: z
    .string()
    .trim()
    .min(2, "الاسم الكامل مطلوب")
    .max(120, "الاسم طويل جداً"),
  email: z.string().trim().email("أدخل بريداً إلكترونياً صحيحاً"),
  password: z
    .string()
    .min(8, "كلمة المرور يجب أن تكون 8 أحرف على الأقل")
    .max(72, "كلمة المرور طويلة جداً"),
  role: z.enum(["admin", "employee"], { message: "الدور غير صحيح" }),
});

export const updateUserSchema = z.object({
  id: z.string().uuid("معرف المستخدم غير صحيح"),
  role: z.enum(["admin", "employee"], { message: "الدور غير صحيح" }),
});
