export const IS_PRODUCTION = process.env.NODE_ENV === "production";

const COOKIE_PREFIX = IS_PRODUCTION ? "__Host-" : "";

export const SESSION_COOKIE_NAMES = {
  access: `${COOKIE_PREFIX}mw_at`,
  refresh: `${COOKIE_PREFIX}mw_rt`,
  csrf: `${COOKIE_PREFIX}mw_csrf`,
} as const;

export const ACCESS_TOKEN_MAX_AGE = 60 * 15;
export const REFRESH_TOKEN_MAX_AGE = 60 * 60 * 24 * 7;

export type SessionTokens = {
  access: string;
  refresh: string;
};

type CookieOptions = {
  httpOnly: boolean;
  secure: boolean;
  sameSite: "lax" | "strict" | "none";
  path: string;
  maxAge: number;
};

export const accessCookieOptions: CookieOptions = {
  httpOnly: true,
  secure: IS_PRODUCTION,
  sameSite: "lax",
  path: "/",
  maxAge: ACCESS_TOKEN_MAX_AGE,
};

export const refreshCookieOptions: CookieOptions = {
  httpOnly: true,
  secure: IS_PRODUCTION,
  sameSite: "lax",
  path: "/",
  maxAge: REFRESH_TOKEN_MAX_AGE,
};

export const csrfCookieOptions: CookieOptions = {
  httpOnly: false,
  secure: IS_PRODUCTION,
  sameSite: "lax",
  path: "/",
  maxAge: REFRESH_TOKEN_MAX_AGE,
};

function base64UrlDecode(value: string): string {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(
    normalized.length + ((4 - (normalized.length % 4)) % 4),
    "=",
  );
  if (typeof atob === "function") {
    return atob(padded);
  }
  return Buffer.from(padded, "base64").toString("binary");
}

export function decodeJwtPayload(
  token: string,
): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  try {
    const json = base64UrlDecode(parts[1]);
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function getJwtExpiry(token: string): number | null {
  const payload = decodeJwtPayload(token);
  const exp = payload?.exp;
  return typeof exp === "number" ? exp : null;
}

export function isAccessTokenExpired(
  token: string | undefined,
  skewSeconds = 30,
): boolean {
  if (!token) return true;
  const exp = getJwtExpiry(token);
  if (!exp) return true;
  const now = Math.floor(Date.now() / 1000);
  return exp - skewSeconds <= now;
}

export function generateCsrfToken(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, "");
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
}

export function safeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let result = 0;
  for (let index = 0; index < left.length; index += 1) {
    result |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return result === 0;
}

export function sanitizeNextPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const path = value.trim();
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  if (path.startsWith("/login") || path.startsWith("/reset-password")) {
    return null;
  }
  return path;
}

