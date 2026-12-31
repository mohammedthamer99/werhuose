import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth/constants";
import { shouldProtectPath } from "@/lib/auth/proxy-policy";

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    shouldProtectPath(pathname) &&
    !request.cookies.get(SESSION_COOKIE_NAME)?.value
  ) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|manifest\\.json|service-worker\\.js|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
