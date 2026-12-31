import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { SESSION_TOKEN_BYTES } from "./constants.ts";

export type StoredAdminSession = {
  token_hash: string;
  pin_fingerprint: string;
  created_at?: string;
  expires_at: string;
};

export function generateSessionToken(): string {
  return randomBytes(SESSION_TOKEN_BYTES).toString("base64url");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function pinFingerprint(pinHash: string): string {
  return createHash("sha256").update(pinHash, "utf8").digest("hex");
}

export function constantTimeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function isSessionActive(
  session: StoredAdminSession | null | undefined,
  fingerprint: string,
  now: Date = new Date(),
): boolean {
  if (!session) return false;
  const expiresAt = Date.parse(session.expires_at);
  if (!Number.isFinite(expiresAt) || expiresAt <= now.getTime()) return false;
  return constantTimeEqual(session.pin_fingerprint, fingerprint);
}
