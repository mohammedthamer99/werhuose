import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { PIN_RATE_LIMIT_SCOPE_PREFIX } from "./constants.ts";

export const VERCEL_CLIENT_IP_HEADER = "x-vercel-forwarded-for";
export const IP_HASH_SECRET_MIN_LENGTH = 32;
const LOCAL_DEV_IP = "127.0.0.1";

type ClientIpEnv = {
  VERCEL?: string;
  NODE_ENV?: string;
};

function canonicalizeIpv6(ip: string): string | null {
  try {
    const hostname = new URL(`http://[${ip}]/`).hostname;
    return hostname.slice(1, -1).toLowerCase();
  } catch {
    return null;
  }
}

export function normalizeClientIp(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let ip = value.trim();
  if (!ip) return null;
  if (ip.startsWith("[") && ip.endsWith("]")) ip = ip.slice(1, -1);
  ip = ip.toLowerCase();

  if (ip.startsWith("::ffff:") && isIP(ip.slice(7)) === 4) {
    return ip.slice(7);
  }

  const version = isIP(ip);
  if (version === 4) return ip;
  if (version === 6) return canonicalizeIpv6(ip);
  return null;
}

export function getTrustedClientIp(
  requestHeaders: Headers,
  env: ClientIpEnv = process.env,
): string | null {
  if (env.VERCEL !== "1") {
    return env.NODE_ENV === "production" ? null : LOCAL_DEV_IP;
  }

  // Vercel overwrites x-vercel-forwarded-for at the platform edge. Never
  // fall back to client-controlled x-forwarded-for/x-real-ip headers.
  const raw = requestHeaders.get(VERCEL_CLIENT_IP_HEADER);
  if (!raw) return null;
  const first = raw.split(",")[0]?.trim();
  return normalizeClientIp(first);
}

export function hashClientIpForRateLimit(
  clientIp: unknown,
  secret: string | null | undefined,
): string | null {
  const ip = normalizeClientIp(clientIp);
  if (!ip || !secret || secret.length < IP_HASH_SECRET_MIN_LENGTH) return null;
  const digest = createHmac("sha256", secret)
    .update(`werhuose:pin-rate-limit:v1:${ip}`, "utf8")
    .digest("hex");
  return `${PIN_RATE_LIMIT_SCOPE_PREFIX}${digest}`;
}
