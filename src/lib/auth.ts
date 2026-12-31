import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  ALL_PERMISSIONS,
  hasPermission,
  type PermissionKey,
} from "@/lib/permissions";
import type { SessionUser } from "@/types/domain";
import {
  clearSessionCookie,
  readSessionCookie,
} from "@/lib/auth/cookie";
import { SESSION_COOKIE_NAME, isSessionTokenFormat } from "@/lib/auth/constants";
import { getAdminPinHash } from "@/lib/auth/config";
import { isTrustedRequestOrigin } from "@/lib/auth/http";
import {
  hashSessionToken,
  isSessionActive,
  pinFingerprint,
} from "@/lib/auth/session-core";
import { deleteSessionByToken } from "@/lib/auth/session-service";
import { supabaseAuthStore } from "@/lib/supabase/store";

const ADMIN_USER: SessionUser = {
  id: "00000000-0000-0000-0000-000000000000",
  username: "admin",
  full_name: "مدير النظام",
  role: "super_admin",
  permissions: [...ALL_PERMISSIONS],
};

export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const pinHash = getAdminPinHash();
  if (!pinHash) return null;

  const token = await readSessionCookie();
  if (!isSessionTokenFormat(token)) return null;

  const tokenHash = hashSessionToken(token);
  const fingerprint = pinFingerprint(pinHash);

  try {
    const session = await supabaseAuthStore.findSession(tokenHash);
    if (!session) return null;

    if (!isSessionActive(session, fingerprint)) {
      try {
        await supabaseAuthStore.deleteSession(tokenHash);
      } catch {
        // Invalid/expired sessions are still rejected even if cleanup fails.
      }
      return null;
    }

    return ADMIN_USER;
  } catch (error) {
    console.error(
      "Admin session validation failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    return null;
  }
});

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return user;
}

export async function requirePermission(
  permission: PermissionKey,
): Promise<SessionUser> {
  const user = await requireUser();
  if (!hasPermission(user, permission)) redirect("/forbidden");
  return user;
}

export async function requireAnyPermission(
  permissions: readonly PermissionKey[],
): Promise<SessionUser> {
  const user = await requireUser();
  if (!permissions.some((permission) => hasPermission(user, permission))) {
    redirect("/forbidden");
  }
  return user;
}

export async function getActionUser(): Promise<SessionUser | null> {
  try {
    const requestHeaders = await headers();
    if (!isTrustedRequestOrigin(requestHeaders)) return null;
  } catch {
    return null;
  }
  return getSessionUser();
}

export async function destroyCurrentSession(): Promise<void> {
  const token = await readSessionCookie();

  try {
    await deleteSessionByToken(token);
  } catch (error) {
    console.error(
      "Admin logout session cleanup failed:",
      error instanceof Error ? error.message : "unknown error",
    );
  }

  await clearSessionCookie();
}

export { SESSION_COOKIE_NAME };
