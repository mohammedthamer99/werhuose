"use server";

import { warehouseRequest } from "@/lib/api/warehouse";
import { getActionUser } from "@/lib/auth";
import { revalidateCompanies } from "@/lib/revalidate";
import {
  companySchema,
  companyUpdateSchema,
} from "@/lib/validations/company";
import type { ActionResult } from "@/types/domain";

export async function createCompanyAction(
  values: unknown,
): Promise<ActionResult<{ id: string }>> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };

  const parsed = companySchema.safeParse(values);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "اسم الشركة غير صحيح",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const result = await warehouseRequest<{ id: string }>("/api/companies/", {
    method: "POST",
    body: { name: parsed.data.name },
  });

  if (!result.ok) {
    return {
      ok: false,
      message: result.message,
      fieldErrors: result.fieldErrors,
    };
  }

  revalidateCompanies();
  return {
    ok: true,
    message: "تمت إضافة الشركة",
    data: { id: result.data.id },
  };
}

export async function updateCompanyAction(
  values: unknown,
): Promise<ActionResult> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (user.role !== "admin") {
    return { ok: false, message: "تعديل الشركات متاح للمدير فقط" };
  }

  const parsed = companyUpdateSchema.safeParse(values);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "بيانات الشركة غير صحيحة",
    };
  }

  const result = await warehouseRequest(`/api/companies/${parsed.data.id}/`, {
    method: "PATCH",
    body: { name: parsed.data.name },
  });

  if (!result.ok) {
    return {
      ok: false,
      message: result.message,
      fieldErrors: result.fieldErrors,
    };
  }

  revalidateCompanies();
  return { ok: true, message: "تم تعديل اسم الشركة" };
}

export async function deleteCompanyAction(id: string): Promise<ActionResult> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (user.role !== "admin") {
    return { ok: false, message: "حذف الشركات متاح للمدير فقط" };
  }

  const result = await warehouseRequest(`/api/companies/${id}/`, {
    method: "DELETE",
  });

  if (!result.ok) {
    return { ok: false, message: result.message };
  }

  revalidateCompanies();
  return { ok: true, message: "تم حذف الشركة" };
}
