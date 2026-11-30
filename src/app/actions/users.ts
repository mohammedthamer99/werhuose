"use server";

import { getActionUser } from "@/lib/auth";
import { revalidateUsers } from "@/lib/revalidate";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDbError } from "@/lib/utils";
import {
  createUserSchema,
  updateUserSchema,
} from "@/lib/validations/user";
import type { ActionResult } from "@/types/domain";

export async function createUserAction(
  values: unknown,
): Promise<ActionResult<{ id: string }>> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (user.role !== "admin") {
    return { ok: false, message: "إدارة المستخدمين متاحة للمدير فقط" };
  }

  const parsed = createUserSchema.safeParse(values);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "بيانات المستخدم غير صحيحة",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin.auth.admin.createUser({
      email: parsed.data.email,
      password: parsed.data.password,
      email_confirm: true,
      user_metadata: { full_name: parsed.data.full_name },
    });
    if (error) throw error;
    if (!data.user) {
      return { ok: false, message: "لم يتم إنشاء الحساب، حاول مرة أخرى" };
    }

    const { error: profileError } = await admin.from("profiles").upsert({
      id: data.user.id,
      full_name: parsed.data.full_name,
      role: parsed.data.role,
    });
    if (profileError) throw profileError;

    revalidateUsers();
    return {
      ok: true,
      message: "تم إنشاء الحساب بنجاح",
      data: { id: data.user.id },
    };
  } catch (error) {
    const message = formatDbError(error, "تعذر إنشاء الحساب");
    return {
      ok: false,
      message: message.includes("already been registered")
        ? "البريد الإلكتروني مستخدم مسبقاً"
        : message,
    };
  }
}

export async function updateUserRoleAction(
  values: unknown,
): Promise<ActionResult> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (user.role !== "admin") {
    return { ok: false, message: "إدارة الصلاحيات متاحة للمدير فقط" };
  }

  const parsed = updateUserSchema.safeParse(values);
  if (!parsed.success) {
    return { ok: false, message: "بيانات الدور غير صحيحة" };
  }
  if (parsed.data.id === user.id) {
    return { ok: false, message: "لا يمكنك تغيير دور حسابك الحالي" };
  }

  try {
    const admin = createAdminClient();
    const { error } = await admin
      .from("profiles")
      .update({ role: parsed.data.role })
      .eq("id", parsed.data.id);
    if (error) throw error;
    revalidateUsers();
    return { ok: true, message: "تم تحديث صلاحية المستخدم" };
  } catch (error) {
    return { ok: false, message: formatDbError(error, "تعذر تحديث الصلاحية") };
  }
}

export async function deleteUserAction(id: string): Promise<ActionResult> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (user.role !== "admin") {
    return { ok: false, message: "حذف المستخدمين متاح للمدير فقط" };
  }
  if (id === user.id) {
    return { ok: false, message: "لا يمكنك حذف حسابك الحالي" };
  }

  try {
    const admin = createAdminClient();
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) throw error;
    revalidateUsers();
    return { ok: true, message: "تم حذف المستخدم" };
  } catch (error) {
    return { ok: false, message: formatDbError(error, "تعذر حذف المستخدم") };
  }
}
