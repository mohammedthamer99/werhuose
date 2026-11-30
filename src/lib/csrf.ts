import { cookies, headers } from "next/headers";
import { SESSION_COOKIE_NAMES, safeEqual } from "./session";

const TRUSTED_ORIGIN_ERROR = "طلب غير موثوق المصدر.";

export async function assertSameOrigin(): Promise<void> {
  const requestHeaders = await headers();
  const origin = requestHeaders.get("origin");
  if (!origin) return;

  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new Error(TRUSTED_ORIGIN_ERROR);
  }

  const allowedHosts = new Set<string>();
  const host = requestHeaders.get("host");
  if (host) allowedHosts.add(host);

  const appUrl = process.env.APP_URL?.trim();
  if (appUrl) {
    try {
      allowedHosts.add(new URL(appUrl).host);
    } catch {
      // Ignore malformed APP_URL; the request host is still enforced.
    }
  }

  if (!allowedHosts.has(originHost)) {
    throw new Error(TRUSTED_ORIGIN_ERROR);
  }
}

export async function getCsrfToken(): Promise<string | null> {
  const cookieStore = await cookies();
  return cookieStore.get(SESSION_COOKIE_NAMES.csrf)?.value ?? null;
}

export async function assertCsrfToken(submitted: unknown): Promise<void> {
  const cookieToken = await getCsrfToken();
  if (
    !cookieToken ||
    typeof submitted !== "string" ||
    !safeEqual(cookieToken, submitted)
  ) {
    throw new Error("رمز الحماية غير صالح. أعد تحميل الصفحة وحاول مجدداً.");
  }
}
