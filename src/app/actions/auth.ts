"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  confirmPasswordReset,
  loginWithDjango,
  logoutAllWithDjango,
  logoutWithDjango,
  requestPasswordReset,
} from "@/lib/api/auth";
import { assertSameOrigin } from "@/lib/csrf";
import {
  accessCookieOptions,
  csrfCookieOptions,
  generateCsrfToken,
  refreshCookieOptions,
  sanitizeNextPath,
  SESSION_COOKIE_NAMES,
} from "@/lib/session";

const loginSchema = z.object({
  email: z.string().trim().email("أدخل بريداً إلكترونياً صحيحاً"),
  password: z.string().min(6, "كلمة المرور يجب أن تكون 6 أحرف على الأقل"),
});

const resetRequestSchema = z.object({
  email: z.string().trim().email("أدخل بريداً إلكترونياً صحيحاً"),
});

const resetConfirmSchema = z
  .object({
    uid: z.string().min(1),
    token: z.string().min(1),
    new_password: z
      .string()
      .min(8, "كلمة المرور يجب أن تكون 8 أحرف على الأقل"),
    confirm_password: z.string(),
  })
  .refine((values) => values.new_password === values.confirm_password, {
    path: ["confirm_password"],
    message: "كلمتا المرور غير متطابقتين",
  });

export type LoginState = {
  error?: string;
  email?: string;
};

export type PasswordResetState = {
  error?: string;
  success?: string;
  email?: string;
};

export async function loginAction(
  _previous: LoginState,
  formData: FormData,
): Promise<LoginState> {
  try {
    await assertSameOrigin();
  } catch {
    return { error: "طلب غير موثوق المصدر." };
  }

  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "بيانات الدخول غير صحيحة",
      email: String(formData.get("email") ?? ""),
    };
  }

  const result = await loginWithDjango(
    parsed.data.email,
    parsed.data.password,
  );

  if (!result.ok) {
    return { error: result.message, email: parsed.data.email };
  }

  const cookieStore = await cookies();
  cookieStore.set(
    SESSION_COOKIE_NAMES.access,
    result.data.access,
    accessCookieOptions,
  );
  cookieStore.set(
    SESSION_COOKIE_NAMES.refresh,
    result.data.refresh,
    refreshCookieOptions,
  );
  cookieStore.set(
    SESSION_COOKIE_NAMES.csrf,
    generateCsrfToken(),
    csrfCookieOptions,
  );

  const nextPath = sanitizeNextPath(formData.get("next"));
  redirect(nextPath ?? "/dashboard");
}

export async function logoutAction() {
  try {
    await assertSameOrigin();
  } catch {
    // Even if the origin check fails, always clear local session cookies.
  }

  const cookieStore = await cookies();
  const accessToken = cookieStore.get(SESSION_COOKIE_NAMES.access)?.value;
  const refreshToken = cookieStore.get(SESSION_COOKIE_NAMES.refresh)?.value;

  if (accessToken && refreshToken) {
    await logoutWithDjango(accessToken, refreshToken);
  }

  cookieStore.delete(SESSION_COOKIE_NAMES.access);
  cookieStore.delete(SESSION_COOKIE_NAMES.refresh);
  cookieStore.delete(SESSION_COOKIE_NAMES.csrf);

  redirect("/login");
}

export async function logoutAllAction() {
  try {
    await assertSameOrigin();
  } catch {
    // Always clear local cookies even if the origin check fails.
  }

  const cookieStore = await cookies();
  const accessToken = cookieStore.get(SESSION_COOKIE_NAMES.access)?.value;

  if (accessToken) {
    await logoutAllWithDjango(accessToken);
  }

  cookieStore.delete(SESSION_COOKIE_NAMES.access);
  cookieStore.delete(SESSION_COOKIE_NAMES.refresh);
  cookieStore.delete(SESSION_COOKIE_NAMES.csrf);

  redirect("/login");
}

export async function requestPasswordResetAction(
  _previous: PasswordResetState,
  formData: FormData,
): Promise<PasswordResetState> {
  try {
    await assertSameOrigin();
  } catch {
    return { error: "طلب غير موثوق المصدر." };
  }

  const parsed = resetRequestSchema.safeParse({
    email: formData.get("email"),
  });

  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "البريد الإلكتروني غير صحيح",
      email: String(formData.get("email") ?? ""),
    };
  }

  const result = await requestPasswordReset(parsed.data.email);
  if (!result.ok) {
    return { error: result.message, email: parsed.data.email };
  }

  return {
    success:
      result.data.detail ||
      "إذا كان البريد الإلكتروني مسجلاً فسيصلك رابط إعادة تعيين كلمة المرور.",
    email: parsed.data.email,
  };
}

export async function confirmPasswordResetAction(
  _previous: PasswordResetState,
  formData: FormData,
): Promise<PasswordResetState> {
  try {
    await assertSameOrigin();
  } catch {
    return { error: "طلب غير موثوق المصدر." };
  }

  const parsed = resetConfirmSchema.safeParse({
    uid: formData.get("uid"),
    token: formData.get("token"),
    new_password: formData.get("new_password"),
    confirm_password: formData.get("confirm_password"),
  });

  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "بيانات غير صحيحة",
    };
  }

  const result = await confirmPasswordReset({
    uid: parsed.data.uid,
    token: parsed.data.token,
    new_password: parsed.data.new_password,
  });

  if (!result.ok) {
    return { error: result.message };
  }

  redirect("/login?reset=1");
}
