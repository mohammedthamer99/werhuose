import { isSessionTokenFormat } from "./constants.ts";
import { hashSessionToken } from "./session-core.ts";
import {
  supabaseAuthStore,
  type AdminAuthStore,
} from "../supabase/store.ts";

export async function deleteSessionByToken(
  token: string | null | undefined,
  store: AdminAuthStore = supabaseAuthStore,
): Promise<boolean> {
  if (!isSessionTokenFormat(token)) return false;
  await store.deleteSession(hashSessionToken(token));
  return true;
}
