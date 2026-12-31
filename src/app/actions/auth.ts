"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { destroyCurrentSession } from "@/lib/auth";
import { getTrustedClientIp } from "@/lib/auth/client-ip";
import { setSessionCookie } from "@/lib/auth/cookie";
import { isTrustedRequestOrigin } from "@/lib/auth/http";
import { authenticateAdminPin } from "@/lib/auth/login";

export type LoginState = {
  error?: string;
};

async function getActionRequestHeaders(): Promise<Headers | null> {
  try {
    return await headers();
  } catch {
    return null;
  }
}

async function isTrustedActionRequest(): Promise<boolean> {
  const requestHeaders = await getActionRequestHeaders();
  return requestHeaders ? isTrustedRequestOrigin(requestHeaders) : false;
}

export async function loginAction(
  _previous: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const requestHeaders = await getActionRequestHeaders();
  if (!requestHeaders || !isTrustedRequestOrigin(requestHeaders)) {
    return { error: "تعذر التحقق من مصدر الطلب. أعد تحميل الصفحة وحاول مجدداً." };
  }

  const result = await authenticateAdminPin(formData.get("pin"), {
    clientIp: getTrustedClientIp(requestHeaders),
  });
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
