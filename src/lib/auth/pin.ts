import { verify } from "@node-rs/argon2";
import { PIN_PATTERN } from "./constants.ts";
import { getAdminPinHash } from "./config.ts";

export function normalizePinInput(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const pin = value.trim();
  return PIN_PATTERN.test(pin) ? pin : null;
}

export async function verifyAdminPin(
  pin: string,
  hash: string | null = getAdminPinHash(),
): Promise<boolean> {
  const normalized = normalizePinInput(pin);
  if (!normalized || !hash || !hash.startsWith("$argon2id$")) return false;

  try {
    return await verify(hash, normalized);
  } catch {
    return false;
  }
}
