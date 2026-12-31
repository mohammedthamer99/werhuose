import { createRawAdminClient } from "./admin-raw.ts";
import { PIN_RATE_LIMIT_SCOPE } from "../auth/constants.ts";
import type { StoredAdminSession } from "../auth/session-core.ts";

export type RateLimitClaim = {
  allowed: boolean;
  retryAfterSeconds: number;
  failures: number;
};

export type RateLimitFailure = {
  failures: number;
  retryAfterSeconds: number;
  lockedUntil: string | null;
};

export type AdminAuthStore = {
  createSession(input: {
    tokenHash: string;
    pinFingerprint: string;
    expiresAt: string;
  }): Promise<void>;
  findSession(tokenHash: string): Promise<StoredAdminSession | null>;
  deleteSession(tokenHash: string): Promise<void>;
  deleteExpiredSessions(nowIso: string): Promise<void>;
  deleteStalePinSessions(pinFingerprint: string): Promise<void>;
  claimAttempt(): Promise<RateLimitClaim>;
  recordFailure(): Promise<RateLimitFailure>;
  clearFailures(): Promise<void>;
};

function firstRow<T>(data: T[] | T | null): T | null {
  if (Array.isArray(data)) return data[0] ?? null;
  return data ?? null;
}

export const supabaseAuthStore: AdminAuthStore = {
  async createSession(input) {
    const admin = createRawAdminClient();
    const { error } = await admin.from("admin_sessions").insert({
      token_hash: input.tokenHash,
      pin_fingerprint: input.pinFingerprint,
      expires_at: input.expiresAt,
    });
    if (error) throw error;
  },

  async findSession(tokenHash) {
    const admin = createRawAdminClient();
    const { data, error } = await admin
      .from("admin_sessions")
      .select("token_hash, pin_fingerprint, created_at, expires_at")
      .eq("token_hash", tokenHash)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  async deleteSession(tokenHash) {
    const admin = createRawAdminClient();
    const { error } = await admin
      .from("admin_sessions")
      .delete()
      .eq("token_hash", tokenHash);
    if (error) throw error;
  },

  async deleteExpiredSessions(nowIso) {
    const admin = createRawAdminClient();
    const { error } = await admin
      .from("admin_sessions")
      .delete()
      .lte("expires_at", nowIso);
    if (error) throw error;
  },

  async deleteStalePinSessions(pinFingerprint) {
    const admin = createRawAdminClient();
    const { error } = await admin
      .from("admin_sessions")
      .delete()
      .neq("pin_fingerprint", pinFingerprint);
    if (error) throw error;
  },

  async claimAttempt() {
    const admin = createRawAdminClient();
    const { data, error } = await admin.rpc("auth_claim_pin_attempt", {
      p_scope: PIN_RATE_LIMIT_SCOPE,
    });
    if (error) throw error;
    const row = firstRow(data);
    if (!row) throw new Error("تعذر التحقق من حالة المحاولات");
    return {
      allowed: Boolean(row.allowed),
      retryAfterSeconds: Math.max(0, Number(row.retry_after_seconds ?? 0)),
      failures: Math.max(0, Number(row.failures ?? 0)),
    };
  },

  async recordFailure() {
    const admin = createRawAdminClient();
    const { data, error } = await admin.rpc("auth_record_pin_failure", {
      p_scope: PIN_RATE_LIMIT_SCOPE,
    });
    if (error) throw error;
    const row = firstRow(data);
    if (!row) throw new Error("تعذر تسجيل محاولة الدخول");
    return {
      failures: Math.max(0, Number(row.failures ?? 0)),
      retryAfterSeconds: Math.max(0, Number(row.retry_after_seconds ?? 0)),
      lockedUntil: row.locked_until ?? null,
    };
  },

  async clearFailures() {
    const admin = createRawAdminClient();
    const { error } = await admin.rpc("auth_clear_pin_failures", {
      p_scope: PIN_RATE_LIMIT_SCOPE,
    });
    if (error) throw error;
  },
};
