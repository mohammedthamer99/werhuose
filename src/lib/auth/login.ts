import { hashClientIpForRateLimit } from "./client-ip.ts";
import { SESSION_TTL_SECONDS } from "./constants.ts";
import { getAdminPinHash, getAuthIpHashSecret } from "./config.ts";
import { normalizePinInput, verifyAdminPin } from "./pin.ts";
import {
  generateSessionToken,
  hashSessionToken,
  pinFingerprint,
} from "./session-core.ts";
import { supabaseAuthStore, type AdminAuthStore } from "../supabase/store.ts";

export type PinAuthResult =
  | {
      ok: true;
      token: string;
      expiresAt: Date;
    }
  | {
      ok: false;
      error: string;
      retryAfterSeconds?: number;
    };

export type AuthenticatePinOptions = {
  store?: AdminAuthStore;
  hash?: string | null;
  verifyPin?: (pin: string, hash: string) => Promise<boolean>;
  now?: () => Date;
  generateToken?: () => string;
  clientIp?: string | null;
  ipHashSecret?: string | null;
};

export function formatRateLimitMessage(seconds: number): string {
  const safeSeconds = Math.max(1, Math.ceil(seconds));
  if (safeSeconds >= 60) {
    const minutes = Math.ceil(safeSeconds / 60);
    return `تم تقييد المحاولات مؤقتاً. حاول مرة أخرى بعد ${minutes} دقيقة.`;
  }
  return `تم تقييد المحاولات مؤقتاً. حاول مرة أخرى بعد ${safeSeconds} ثانية.`;
}

export async function authenticateAdminPin(
  pinInput: unknown,
  options: AuthenticatePinOptions = {},
): Promise<PinAuthResult> {
  const pin = normalizePinInput(pinInput);
  if (!pin) {
    return { ok: false, error: "أدخل رمزاً مكوناً من 6 أرقام" };
  }

  const hash = "hash" in options ? options.hash ?? null : getAdminPinHash();
  if (!hash) {
    return {
      ok: false,
      error: "لم يتم إعداد رمز الدخول بعد. أضف ADMIN_PIN_HASH إلى متغيرات البيئة.",
    };
  }

  const clientIp = options.clientIp ?? null;
  const ipHashSecret =
    "ipHashSecret" in options ? options.ipHashSecret ?? null : getAuthIpHashSecret();
  const rateLimitScope = hashClientIpForRateLimit(clientIp, ipHashSecret);
  if (!rateLimitScope) {
    return {
      ok: false,
      error: "تعذر التحقق من عنوان الطلب حالياً. حاول مرة أخرى.",
    };
  }

  const store = options.store ?? supabaseAuthStore;
  const verifyPin = options.verifyPin ?? verifyAdminPin;

  try {
    const claim = await store.claimAttempt(rateLimitScope);
    if (!claim.allowed) {
      return {
        ok: false,
        error: formatRateLimitMessage(claim.retryAfterSeconds),
        retryAfterSeconds: claim.retryAfterSeconds,
      };
    }

    const valid = await verifyPin(pin, hash);
    if (!valid) {
      const failure = await store.recordFailure(rateLimitScope);
      if (failure.retryAfterSeconds > 0) {
        return {
          ok: false,
          error: `الرمز غير صحيح. ${formatRateLimitMessage(failure.retryAfterSeconds)}`,
          retryAfterSeconds: failure.retryAfterSeconds,
        };
      }
      return { ok: false, error: "الرمز غير صحيح" };
    }

    await store.clearFailures(rateLimitScope);

    const now = (options.now ?? (() => new Date()))();
    const fingerprint = pinFingerprint(hash);
    const token = (options.generateToken ?? generateSessionToken)();
    const tokenHash = hashSessionToken(token);
    const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000);

    await store.deleteExpiredSessions(now.toISOString());
    await store.deleteStalePinSessions(fingerprint);
    await store.createSession({
      tokenHash,
      pinFingerprint: fingerprint,
      expiresAt: expiresAt.toISOString(),
    });

    return { ok: true, token, expiresAt };
  } catch (error) {
    console.error(
      "Admin PIN authentication failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    return {
      ok: false,
      error: "تعذر التحقق من الرمز حالياً. حاول مرة أخرى.",
    };
  }
}
