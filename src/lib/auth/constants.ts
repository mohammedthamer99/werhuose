export const SESSION_COOKIE_NAME = "werhuose_admin_session";
export const SESSION_TTL_SECONDS = 12 * 60 * 60;
export const SESSION_TOKEN_BYTES = 32;
export const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const PIN_LENGTH = 6;
export const PIN_PATTERN = /^\d{6}$/;
export const PIN_RATE_LIMIT_SCOPE_PREFIX = "admin_pin:ip:";

export function isSessionTokenFormat(value: unknown): value is string {
  return typeof value === "string" && SESSION_TOKEN_PATTERN.test(value);
}
