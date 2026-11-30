"use server";

import {
  createUser,
  deleteUser,
  updateUser,
  type DjangoRole,
} from "@/lib/api/auth";
import { getAccessToken, getActionUser } from "@/lib/auth";
import { assertCsrfToken, assertSameOrigin } from "@/lib/csrf";
import { revalidateUsers } from "@/lib/revalidate";
import {
  createUserSchema,
  updateUserSchema,
} from "@/lib/validations/user";
import type { ActionResult, SessionUser } from "@/types/domain";

type GuardResult =
  | { ok: true; user: SessionUser; accessToken: string }
  | { ok: false; message: string };

function csrfTokenFrom(values: unknown): unknown {
  if (values && typeof values === "object" && "csrfToken" in values) {
    return (values as { csrfToken?: unknown }).csrfToken;
  }
  return undefined;
}

async function guardAdmin(csrfToken: unknown): Promise<GuardResult> {
  const user = await getActionUser();
  if (!user) {
    return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  }
  if (user.role !== "admin") {
    return { ok: false, message: "إدارة المستخدمين متاحة للمدير فقط" };
  }

  try {
    await assertSameOrigin();
  } catch {
    return { ok: false, message: "طلب غير موثوق المصدر." };
  }

  try {
    await assertCsrfToken(csrfToken);
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : "رمز الحماية غير صالح. أعد تحميل الصفحة.",
    };
  }

  const accessToken = await getAccessToken();
  if (!accessToken) {
    return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  }

  return { ok: true, user, accessToken };
}

export async function createUserAction(
  values: unknown,
): Promise<ActionResult<{ id: string }>> {
  const guard = await guardAdmin(csrfTokenFrom(values));
  if (!guard.ok) return { ok: false, message: guard.message };

  const parsed = createUserSchema.safeParse(values);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "بيانات المستخدم غير صحيحة",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const result = await createUser(guard.accessToken, {
    full_name: parsed.data.full_name,
    email: parsed.data.email,
    password: parsed.data.password,
    role: parsed.data.role as DjangoRole,
  });

  if (!result.ok) {
    return {
      ok: false,
      message: result.message,
      fieldErrors: result.fieldErrors,
    };
  }

  revalidateUsers();
  return {
    ok: true,
    message: "تم إنشاء الحساب بنجاح",
    data: { id: result.data.id },
  };
}

export async function updateUserRoleAction(
  values: unknown,
): Promise<ActionResult> {
  const guard = await guardAdmin(csrfTokenFrom(values));
  if (!guard.ok) return { ok: false, message: guard.message };

  const parsed = updateUserSchema.safeParse(values);
  if (!parsed.success) {
    return { ok: false, message: "بيانات الدور غير صحيحة" };
  }
  if (parsed.data.id === guard.user.id) {
    return { ok: false, message: "لا يمكنك تغيير دور حسابك الحالي" };
  }

  const result = await updateUser(guard.accessToken, parsed.data.id, {
    role: parsed.data.role as DjangoRole,
  });

  if (!result.ok) {
    return { ok: false, message: result.message };
  }

  revalidateUsers();
  return { ok: true, message: "تم تحديث صلاحية المستخدم" };
}

export async function deleteUserAction(
  id: string,
  csrfToken: string,
): Promise<ActionResult> {
  const guard = await guardAdmin(csrfToken);
  if (!guard.ok) return { ok: false, message: guard.message };

  if (id === guard.user.id) {
    return { ok: false, message: "لا يمكنك حذف حسابك الحالي" };
  }

  const result = await deleteUser(guard.accessToken, id);
  if (!result.ok) {
    return { ok: false, message: result.message };
  }

  revalidateUsers();
  return { ok: true, message: "تم حذف المستخدم" };
}
