"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { landingPathFor } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

const loginSchema = z.object({
  username: z
    .string()
    .trim()
    .min(1, "أدخل اسم المستخدم")
    .max(30, "اسم المستخدم طويل جداً")
    .transform((value) => value.toLowerCase()),
  password: z
    .string()
    .min(1, "أدخل كلمة المرور")
    .max(72, "كلمة المرور طويلة جداً"),
});

export type LoginState = {
  error?: string;
  username?: string;
};

export async function loginAction(
  _previous: LoginState,
  formData: FormData,
): Promise<LoginState> {
  if (!isSupabaseConfigured()) {
    return {
      error: "لم يتم إعداد Supabase بعد. أضف بيانات الاتصال في ملف .env.local",
    };
  }

  const rawUsername = String(formData.get("username") ?? "").trim();
  const parsed = loginSchema.safeParse({
    username: rawUsername,
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "بيانات الدخول غير صحيحة",
      username: rawUsername,
    };
  }

  try {
    const admin = createAdminClient();
    const { data: profile, error: lookupError } = await admin
      .from("profiles")
      .select("id, auth_email, is_active")
      .eq("username", parsed.data.username)
      .maybeSingle();

    if (lookupError) {
      return {
        error: "تعذر التحقق من بيانات الدخول، حاول مرة أخرى",
        username: rawUsername,
      };
    }

    if (!profile?.auth_email) {
      return {
        error: "اسم المستخدم أو كلمة المرور غير صحيحة",
        username: rawUsername,
      };
    }

    const supabase = await createClient();
    const { data: authData, error } = await supabase.auth.signInWithPassword({
      email: profile.auth_email,
      password: parsed.data.password,
    });

    if (error || !authData.user) {
      if (error?.status === 429) {
        return {
          error: "محاولات تسجيل دخول كثيرة، انتظر قليلاً ثم حاول مجدداً",
          username: rawUsername,
        };
      }
      return {
        error: "اسم المستخدم أو كلمة المرور غير صحيحة",
        username: rawUsername,
      };
    }

    const { data: activeProfile } = await supabase
      .from("profiles")
      .select("is_active")
      .eq("id", authData.user.id)
      .maybeSingle();

    if (!activeProfile?.is_active) {
      await supabase.auth.signOut();
      return {
        error: "هذا الحساب معطّل. تواصل مع مدير النظام.",
        username: rawUsername,
      };
    }

    await admin
      .from("profiles")
      .update({ last_login_at: new Date().toISOString() })
      .eq("id", authData.user.id);

    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      await supabase.auth.signOut();
      return {
        error: "تعذر إكمال تسجيل الدخول، حاول مرة أخرى",
        username: rawUsername,
      };
    }

    redirect(landingPathFor(sessionUser));
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "digest" in error &&
      String((error as { digest?: unknown }).digest).startsWith("NEXT_REDIRECT")
    ) {
      throw error;
    }
    return {
      error: "تعذر تسجيل الدخول حالياً، حاول مرة أخرى",
      username: rawUsername,
    };
  }
}

export async function logoutAction() {
  if (isSupabaseConfigured()) {
    try {
      const supabase = await createClient();
      await supabase.auth.signOut();
    } catch {
      // Ignore sign-out errors and still return to login.
    }
  }
  redirect("/login");
}
