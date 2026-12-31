"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { destroyCurrentSession } from "@/lib/auth";
import { setSessionCookie } from "@/lib/auth/cookie";
import { isTrustedRequestOrigin } from "@/lib/auth/http";
import { authenticateAdminPin } from "@/lib/auth/login";

export type LoginState = {
  error?: string;
};

async function isTrustedActionRequest(): Promise<boolean> {
  try {
    return isTrustedRequestOrigin(await headers());
  } catch {
    return false;
  }
}

export async function loginAction(
  _previous: LoginState,
  formData: FormData,
): Promise<LoginState> {
  if (!(await isTrustedActionRequest())) {
    return { error: "تعذر التحقق من مصدر الطلب. أعد تحميل الصفحة وحاول مجدداً." };
  }

  const result = await authenticateAdminPin(formData.get("pin"));
  if (!result.ok) {
    return { error: result.error };
  }

  await setSessionCookie(result.token, result.expiresAt);
  redirect("/dashboard");
}

export async function logoutAction() {
  if (!(await isTrustedActionRequest())) {
    redirect("/login");
  }

  await destroyCurrentSession();
  redirect("/login");
}
