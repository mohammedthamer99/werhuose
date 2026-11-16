import { redirect } from "next/navigation";
import { cache } from "react";
import type { SessionUser } from "@/types/domain";
import { createClient } from "./supabase/server";
import { isSupabaseConfigured } from "./supabase/env";

export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  if (!isSupabaseConfigured()) return null;

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) return null;

    const { data: profile } = await supabase
      .from("profiles")
      .select("full_name, role")
      .eq("id", user.id)
      .maybeSingle();

    const email = user.email ?? "";
    return {
      id: user.id,
      email,
      full_name: profile?.full_name || email.split("@")[0] || "مستخدم",
      role: profile?.role === "admin" ? "admin" : "employee",
    };
  } catch {
    return null;
  }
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
