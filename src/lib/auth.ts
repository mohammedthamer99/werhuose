import { cache } from "react";
import { redirect } from "next/navigation";
import {
  ALL_PERMISSIONS,
  canAccessAccounts,
  hasPermission,
  type PermissionKey,
} from "@/lib/permissions";
import type { SessionUser } from "@/types/domain";

export const DEFAULT_USER: SessionUser = {
  id: "00000000-0000-0000-0000-000000000000",
  username: "admin",
  full_name: "مدير النظام",
  role: "super_admin",
  permissions: [...ALL_PERMISSIONS],
};

export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  return DEFAULT_USER;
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

export async function requireAccountsAccess(): Promise<SessionUser> {
  const user = await requireUser();
  if (!canAccessAccounts(user)) redirect("/forbidden");
  return user;
}

export async function getActionUser(): Promise<SessionUser | null> {
  return getSessionUser();
}
