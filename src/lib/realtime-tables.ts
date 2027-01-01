const ALL_TABLES = ["pallets", "pieces", "companies"] as const;
const STICKER_TABLES = [
  "sticker_employees",
  "sticker_production_records",
  "pallets",
  "pieces",
] as const;

export function tablesForPath(pathname: string): string[] {
  if (pathname === "/" || pathname.startsWith("/dashboard")) {
    return [...ALL_TABLES];
  }
  if (pathname.startsWith("/activity-log")) {
    return [...ALL_TABLES];
  }
  if (pathname.startsWith("/companies") || pathname.startsWith("/search")) {
    return [...ALL_TABLES];
  }
  if (pathname.startsWith("/pieces")) {
    return ["pieces", "companies"];
  }
  if (
    pathname.startsWith("/inventory") ||
    pathname.startsWith("/pallets") ||
    pathname.startsWith("/warehouse-map") ||
    pathname.startsWith("/material-totals")
  ) {
    return ["pallets", "pieces", "companies"];
  }
  if (pathname.startsWith("/stickers")) {
    return [...STICKER_TABLES];
  }
  return [];
}
