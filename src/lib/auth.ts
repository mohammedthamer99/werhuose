import { cache } from "react";
import type { SessionUser } from "@/types/domain";

export const DEFAULT_USER: SessionUser = {
  id: "00000000-0000-0000-0000-000000000000",
  email: "admin@mustawadi.local",
  full_name: "مدير النظام",
  role: "admin",
};

export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  return DEFAULT_USER;
});

export async function requireUser(): Promise<SessionUser> {
  return DEFAULT_USER;
}

export async function requireAdmin(): Promise<SessionUser> {
  return DEFAULT_USER;
}

export async function getActionUser(): Promise<SessionUser | null> {
  return DEFAULT_USER;
}
