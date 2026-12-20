import { z } from "zod";
import { ALL_PERMISSIONS, isPermissionKey } from "@/lib/permissions";

export const usernameSchema = z
  .string()
  .trim()
  .transform((value) => value.toLowerCase())
  .pipe(
    z
      .string()
      .min(3, "اسم المستخدم يجب أن يكون 3 أحرف على الأقل")
      .max(30, "اسم المستخدم يجب ألا يتجاوز 30 حرفاً")
      .regex(
        /^[a-z0-9][a-z0-9_.-]{2,29}$/,
        "اسم المستخدم يبدأ بحرف أو رقم ويحتوي على أحرف إنجليزية صغيرة وأرقام و . _ - فقط",
      ),
  );

export const fullNameSchema = z
  .string()
  .trim()
  .min(2, "الاسم الكامل مطلوب")
  .max(120, "الاسم طويل جداً");

export const passwordSchema = z
  .string()
  .min(8, "كلمة المرور يجب أن تكون 8 أحرف على الأقل")
  .max(72, "كلمة المرور طويلة جداً");

export const roleSchema = z.enum(["super_admin", "admin", "employee"], {
  message: "الدور غير صحيح",
});

const permissionSchema = z
  .string()
  .refine(isPermissionKey, "توجد صلاحية غير معروفة")
  .transform((value) => value as string);

export const permissionsSchema = z
  .array(permissionSchema)
  .max(ALL_PERMISSIONS.length)
  .transform((values) => Array.from(new Set(values)));

export const createAccountSchema = z
  .object({
    username: usernameSchema,
    full_name: fullNameSchema,
    password: passwordSchema,
    password_confirm: z.string(),
    role: roleSchema,
    is_active: z.boolean().default(true),
    permissions: permissionsSchema.default([]),
  })
  .refine((data) => data.password === data.password_confirm, {
    path: ["password_confirm"],
    message: "كلمتا المرور غير متطابقتين",
  });

export const updateAccountSchema = z.object({
  id: z.string().uuid("معرف الحساب غير صحيح"),
  username: usernameSchema,
  full_name: fullNameSchema,
});

export const updateAccountPermissionsSchema = z.object({
  id: z.string().uuid("معرف الحساب غير صحيح"),
  role: roleSchema,
  permissions: permissionsSchema,
});

export const resetAccountPasswordSchema = z
  .object({
    id: z.string().uuid("معرف الحساب غير صحيح"),
    password: passwordSchema,
    password_confirm: z.string(),
  })
  .refine((data) => data.password === data.password_confirm, {
    path: ["password_confirm"],
    message: "كلمتا المرور غير متطابقتين",
  });

export const setAccountActiveSchema = z.object({
  id: z.string().uuid("معرف الحساب غير صحيح"),
  is_active: z.boolean(),
});
