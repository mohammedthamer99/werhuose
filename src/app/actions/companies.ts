"use server";

import { getActionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { revalidateCompanies } from "@/lib/revalidate";
import { createAdminClient } from "@/lib/supabase/admin";
import { getServiceRoleKey } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { formatDbError } from "@/lib/utils";
import {
  companySchema,
  companyUpdateSchema,
} from "@/lib/validations/company";
import type { ActionResult } from "@/types/domain";

async function getCompaniesClient() {
  return getServiceRoleKey() ? createAdminClient() : createClient();
}

export async function createCompanyAction(
  values: unknown,
): Promise<ActionResult<{ id: string }>> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (!hasPermission(user, "materials.create")) {
    return { ok: false, message: "ليس لديك صلاحية إضافة الشركات" };
  }

  const parsed = companySchema.safeParse(values);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "اسم الشركة غير صحيح",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  try {
    const supabase = await getCompaniesClient();
    const { data, error } = await supabase
      .from("companies")
      .insert({ name: parsed.data.name })
      .select("id")
      .single();
    if (error) throw error;
    revalidateCompanies();
    return {
      ok: true,
      message: "تمت إضافة الشركة",
      data: { id: data.id },
    };
  } catch (error) {
    return { ok: false, message: formatDbError(error, "تعذر إضافة الشركة") };
  }
}

export async function updateCompanyAction(
  values: unknown,
): Promise<ActionResult> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (!hasPermission(user, "materials.edit")) {
    return { ok: false, message: "ليس لديك صلاحية تعديل الشركات" };
  }

  const parsed = companyUpdateSchema.safeParse(values);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "بيانات الشركة غير صحيحة",
    };
  }

  try {
    const supabase = await getCompaniesClient();
    const { error } = await supabase
      .from("companies")
      .update({ name: parsed.data.name })
      .eq("id", parsed.data.id);
    if (error) throw error;
    revalidateCompanies();
    return { ok: true, message: "تم تعديل اسم الشركة" };
  } catch (error) {
    return { ok: false, message: formatDbError(error, "تعذر تعديل الشركة") };
  }
}

export async function deleteCompanyAction(id: string): Promise<ActionResult> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (!hasPermission(user, "materials.delete")) {
    return { ok: false, message: "ليس لديك صلاحية حذف الشركات" };
  }

  try {
    const supabase = await getCompaniesClient();
    const [pallets, pieces] = await Promise.all([
      supabase
        .from("pallets")
        .select("id", { count: "exact", head: true })
        .eq("company_id", id),
      supabase
        .from("pieces")
        .select("id", { count: "exact", head: true })
        .eq("company_id", id),
    ]);
    if (pallets.error) throw pallets.error;
    if (pieces.error) throw pieces.error;

    const linked = (pallets.count ?? 0) + (pieces.count ?? 0);
    if (linked > 0) {
      return {
        ok: false,
        message: `لا يمكن حذف الشركة لارتباطها بـ ${linked} سجل. أعد ربط السجلات أولاً.`,
      };
    }

    const { error } = await supabase.from("companies").delete().eq("id", id);
    if (error) throw error;
    revalidateCompanies();
    return { ok: true, message: "تم حذف الشركة" };
  } catch (error) {
    return { ok: false, message: formatDbError(error, "تعذر حذف الشركة") };
  }
}
