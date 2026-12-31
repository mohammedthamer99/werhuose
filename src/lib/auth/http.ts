function firstHeaderValue(headers: Headers, name: string): string | null {
  const value = headers.get(name);
  if (!value) return null;
  const first = value.split(",")[0]?.trim();
  return first || null;
}

function normalizeOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin.toLowerCase();
  } catch {
    return null;
  }
}

export function isTrustedRequestOrigin(
  requestHeaders: Headers,
  configuredOrigin: string | null = process.env.APP_ORIGIN?.trim() || null,
): boolean {
  const host = firstHeaderValue(requestHeaders, "x-forwarded-host") ??
    firstHeaderValue(requestHeaders, "host");
  if (!host) return false;

  const proto = firstHeaderValue(requestHeaders, "x-forwarded-proto") ??
    (host.startsWith("localhost") ||
    host.startsWith("127.") ||
    host.startsWith("[::1]")
      ? "http"
      : "https");
  const hostOrigin = normalizeOrigin(`${proto}://${host}`);
  if (!hostOrigin) return false;

  const expectedConfigured = configuredOrigin
    ? normalizeOrigin(configuredOrigin)
    : null;
  if (configuredOrigin && !expectedConfigured) return false;

  const expectedOrigin = expectedConfigured ?? hostOrigin;
  const origin = firstHeaderValue(requestHeaders, "origin");

  if (origin) {
    const actualOrigin = normalizeOrigin(origin);
    return actualOrigin !== null && actualOrigin === expectedOrigin;
  }

  const fetchSite = firstHeaderValue(requestHeaders, "sec-fetch-site");
  if (fetchSite !== "same-origin") return false;
  return expectedOrigin === hostOrigin;
}
