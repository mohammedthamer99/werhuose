export function shouldProtectPath(pathname: string): boolean {
  if (pathname === "/login" || pathname.startsWith("/login/")) return false;
  if (pathname === "/api" || pathname.startsWith("/api/")) return false;
  return true;
}
