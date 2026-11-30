import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { SessionUser } from "@/types/domain";
import { fetchMe } from "./api/auth";
import { SESSION_COOKIE_NAMES } from "./session";

export async function getAccessToken(): Promise<string | null> {
  const cookieStore = await cookies();
  return cookieStore.get(SESSION_COOKIE_NAMES.access)?.value ?? null;
}

export async function getRefreshToken(): Promise<string | null> {
  const cookieStore = await cookies();
  return cookieStore.get(SESSION_COOKIE_NAMES.refresh)?.value ?? null;
}

export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const accessToken = await getAccessToken();
  if (!accessToken) return null;

  const user = await fetchMe(accessToken);
  if (!user || !user.is_active) return null;

  const email = user.email ?? "";
  return {
    id: user.id,
    email,
    full_name: user.full_name || email.split("@")[0] || "مستخدم",
    role: user.role === "admin" ? "admin" : "employee",
  };
});

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/dashboard");
  return user;
}

export async function getActionUser(): Promise<SessionUser | null> {
  return getSessionUser();
}
