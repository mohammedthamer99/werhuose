import { NextResponse, type NextRequest } from "next/server";
import { refreshWithDjango } from "@/lib/api/auth";
import {
  accessCookieOptions,
  csrfCookieOptions,
  generateCsrfToken,
  isAccessTokenExpired,
  refreshCookieOptions,
  SESSION_COOKIE_NAMES,
  type SessionTokens,
} from "@/lib/session";

const PUBLIC_PATHS = new Set(["/login", "/reset-password"]);
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function isTrustedOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;

  const allowedHosts = new Set<string>([request.nextUrl.host]);
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl) {
    try {
      allowedHosts.add(new URL(appUrl).host);
    } catch {
      // Ignore malformed APP_URL; the request host is still enforced.
    }
  }

  try {
    return allowedHosts.has(new URL(origin).host);
  } catch {
    return false;
  }
}

function loginRedirect(request: NextRequest, clearCookies: boolean) {
  const url = request.nextUrl.clone();
  const originalPath = `${request.nextUrl.pathname}${request.nextUrl.search}`;
  url.pathname = "/login";
  url.search = "";
  if (request.nextUrl.pathname !== "/") {
    url.searchParams.set("next", originalPath);
  }

  const response = NextResponse.redirect(url);
  if (clearCookies) {
    response.cookies.delete(SESSION_COOKIE_NAMES.access);
    response.cookies.delete(SESSION_COOKIE_NAMES.refresh);
    response.cookies.delete(SESSION_COOKIE_NAMES.csrf);
  }
  return response;
}

function nextWithTokens(
  request: NextRequest,
  tokens: SessionTokens,
  csrfToken?: string,
) {
  request.cookies.set(SESSION_COOKIE_NAMES.access, tokens.access);
  request.cookies.set(SESSION_COOKIE_NAMES.refresh, tokens.refresh);

  const response = NextResponse.next({ request });
  response.cookies.set(
    SESSION_COOKIE_NAMES.access,
    tokens.access,
    accessCookieOptions,
  );
  response.cookies.set(
    SESSION_COOKIE_NAMES.refresh,
    tokens.refresh,
    refreshCookieOptions,
  );
  if (csrfToken) {
    response.cookies.set(
      SESSION_COOKIE_NAMES.csrf,
      csrfToken,
      csrfCookieOptions,
    );
  }
  return response;
}

export async function proxy(request: NextRequest) {
  if (!SAFE_METHODS.has(request.method.toUpperCase()) && !isTrustedOrigin(request)) {
    return new NextResponse("طلب غير موثوق المصدر.", { status: 403 });
  }

  const { pathname } = request.nextUrl;
  if (PUBLIC_PATHS.has(pathname)) {
    return NextResponse.next();
  }

  const accessToken = request.cookies.get(SESSION_COOKIE_NAMES.access)?.value;
  const refreshToken = request.cookies.get(SESSION_COOKIE_NAMES.refresh)?.value;

  if (!accessToken && !refreshToken) {
    return loginRedirect(request, false);
  }

  if (accessToken && !isAccessTokenExpired(accessToken)) {
    return NextResponse.next();
  }

  if (!refreshToken) {
    return loginRedirect(request, true);
  }

  const refreshed = await refreshWithDjango(refreshToken);
  if (!refreshed.ok) {
    return loginRedirect(request, true);
  }

  const csrfToken =
    request.cookies.get(SESSION_COOKIE_NAMES.csrf)?.value ??
    generateCsrfToken();

  return nextWithTokens(request, refreshed.data, csrfToken);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
