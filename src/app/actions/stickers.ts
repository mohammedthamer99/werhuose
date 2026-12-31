"use server";

import { z } from "zod";
import { getActionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { revalidateStickers } from "@/lib/revalidate";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  stickerEmployeeSchema,
  stickerEmployeeUpdateSchema,
  stickerProductionRecordSchema,
  stickerProductionRecordUpdateSchema,
} from "@/lib/stickers";
import { formatDbError, todayISO } from "@/lib/utils";
import type { ActionResult, SessionUser } from "@/types/domain";

type Supabase = Awaited<ReturnType<typeof createAdminClient>>;

async function getStickersClient() {
  return createAdminClient();
}

const idSchema = z.string().uuid();

async function resolveActorProfileId(
  supabase: Supabase,
  user: SessionUser,
): Promise<string | null> {
  const { data } = await supabase
    .from("profiles")
    .select("id")
    .eq("id", user.id)
    .maybeSingle();
  return data?.id ?? null;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    !!error &&
    typeof error === "object" &&
    "code" in error &&
    (error as { code?: unknown }).code === "23505"
  );
}

export async function createStickerEmployeeAction(
  values: unknown,
): Promise<ActionResult<{ id: string }>> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (!hasPermission(user, "stickers.employees")) {
    return { ok: false, message: "ليس لديك صلاحية إدارة موظفي الستيكر" };
  }

  const parsed = stickerEmployeeSchema.safeParse(values);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "اسم الموظف غير صحيح",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  try {
    const supabase = await getStickersClient();
    const { data, error } = await supabase
      .from("sticker_employees")
      .insert({ full_name: parsed.data.full_name })
      .select("id")
      .single();
    if (error) {
      if (isUniqueViolation(error)) {
        return { ok: false, message: "اسم الموظف موجود مسبقاً" };
      }
      throw error;
    }
    revalidateStickers();
    return {
      ok: true,
      message: "تمت إضافة الموظف",
      data: { id: data.id },
    };
  } catch (error) {
    return { ok: false, message: formatDbError(error, "تعذر إضافة الموظف") };
  }
}

export async function updateStickerEmployeeAction(
  values: unknown,
): Promise<ActionResult> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (!hasPermission(user, "stickers.employees")) {
    return { ok: false, message: "ليس لديك صلاحية إدارة موظفي الستيكر" };
  }

  const parsed = stickerEmployeeUpdateSchema.safeParse(values);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "بيانات الموظف غير صحيحة",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  try {
    const supabase = await getStickersClient();
    const { data, error } = await supabase
      .from("sticker_employees")
      .update({
        full_name: parsed.data.full_name,
        is_active: parsed.data.is_active,
      })
      .eq("id", parsed.data.id)
      .select("id, is_active")
      .maybeSingle();
    if (error) {
      if (isUniqueViolation(error)) {
        return { ok: false, message: "اسم الموظف موجود مسبقاً" };
      }
      throw error;
    }
    if (!data) return { ok: false, message: "الموظف غير موجود" };
    revalidateStickers();
    return {
      ok: true,
      message: data.is_active ? "تم تحديث بيانات الموظف" : "تم تعطيل الموظف",
    };
  } catch (error) {
    return {
      ok: false,
      message: formatDbError(error, "تعذر تحديث بيانات الموظف"),
    };
  }
}

export async function createStickerProductionRecordAction(
  values: unknown,
): Promise<ActionResult<{ id: string }>> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (!hasPermission(user, "stickers.create")) {
    return { ok: false, message: "ليس لديك صلاحية تسجيل الإنتاج" };
  }

  const parsed = stickerProductionRecordSchema.safeParse(values);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "بيانات سجل الإنتاج غير صحيحة",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }
  const effectiveDate = parsed.data.production_date ?? todayISO();
  if (effectiveDate !== todayISO() && !hasPermission(user, "stickers.history")) {
    return { ok: false, message: "تسجيل إنتاج تاريخ سابق يتطلب صلاحية السجلات السابقة" };
  }

  try {
    const supabase = await getStickersClient();
    const { data: employee, error: employeeError } = await supabase
      .from("sticker_employees")
      .select("id, is_active")
      .eq("id", parsed.data.employee_id)
      .maybeSingle();
    if (employeeError) throw employeeError;
    if (!employee) return { ok: false, message: "الموظف غير موجود" };
    if (!employee.is_active) {
      return { ok: false, message: "لا يمكن تسجيل إنتاج لموظف معطّل" };
    }

    const actorId = await resolveActorProfileId(supabase, user);
    const { data, error } = await supabase
      .from("sticker_production_records")
      .insert({
        employee_id: parsed.data.employee_id,
        material_name: parsed.data.material_name,
        batch_code: parsed.data.batch_code,
        quantity: parsed.data.quantity,
        production_date: parsed.data.production_date ?? todayISO(),
        created_by: actorId,
        created_by_name: user.full_name,
      })
      .select("id")
      .single();
    if (error) throw error;
    revalidateStickers();
    return {
      ok: true,
      message: "تم حفظ سجل الإنتاج",
      data: { id: data.id },
    };
  } catch (error) {
    return {
      ok: false,
      message: formatDbError(error, "تعذر حفظ سجل الإنتاج"),
    };
  }
}

export async function updateStickerProductionRecordAction(
  values: unknown,
): Promise<ActionResult> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (!hasPermission(user, "stickers.edit")) {
    return { ok: false, message: "ليس لديك صلاحية تعديل السجلات" };
  }

  const parsed = stickerProductionRecordUpdateSchema.safeParse(values);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "بيانات سجل الإنتاج غير صحيحة",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }
  if (
    parsed.data.production_date &&
    parsed.data.production_date !== todayISO() &&
    !hasPermission(user, "stickers.history")
  ) {
    return { ok: false, message: "تعديل سجل تاريخ سابق يتطلب صلاحية السجلات السابقة" };
  }

  try {
    const supabase = await getStickersClient();
    const { data: existingRecord, error: existingRecordError } = await supabase
      .from("sticker_production_records")
      .select("production_date")
      .eq("id", parsed.data.id)
      .maybeSingle();
    if (existingRecordError) throw existingRecordError;
    if (!existingRecord) return { ok: false, message: "سجل الإنتاج غير موجود" };
    if (
      existingRecord.production_date !== todayISO() &&
      !hasPermission(user, "stickers.history")
    ) {
      return { ok: false, message: "تعديل سجل تاريخ سابق يتطلب صلاحية السجلات السابقة" };
    }

    const { data: employee, error: employeeError } = await supabase
      .from("sticker_employees")
      .select("id")
      .eq("id", parsed.data.employee_id)
      .maybeSingle();
    if (employeeError) throw employeeError;
    if (!employee) return { ok: false, message: "الموظف غير موجود" };

    const actorId = await resolveActorProfileId(supabase, user);
    const updatePayload: {
      employee_id: string;
      material_name: string;
      batch_code: string;
      quantity: number;
      updated_by: string | null;
      updated_by_name: string;
      production_date?: string;
    } = {
      employee_id: parsed.data.employee_id,
      material_name: parsed.data.material_name,
      batch_code: parsed.data.batch_code,
      quantity: parsed.data.quantity,
      updated_by: actorId,
      updated_by_name: user.full_name,
    };
    if (parsed.data.production_date) {
      updatePayload.production_date = parsed.data.production_date;
    }

    const { data, error } = await supabase
      .from("sticker_production_records")
      .update(updatePayload)
      .eq("id", parsed.data.id)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!data) return { ok: false, message: "سجل الإنتاج غير موجود" };
    revalidateStickers();
    return { ok: true, message: "تم تعديل سجل الإنتاج" };
  } catch (error) {
    return {
      ok: false,
      message: formatDbError(error, "تعذر تعديل سجل الإنتاج"),
    };
  }
}

export async function deleteStickerProductionRecordAction(
  id: string,
): Promise<ActionResult> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (!hasPermission(user, "stickers.delete")) {
    return { ok: false, message: "ليس لديك صلاحية حذف السجلات" };
  }

  const parsedId = idSchema.safeParse(id);
  if (!parsedId.success) {
    return { ok: false, message: "معرف السجل غير صحيح" };
  }

  try {
    const supabase = await getStickersClient();
    const { data: existingRecord, error: existingRecordError } = await supabase
      .from("sticker_production_records")
      .select("production_date")
      .eq("id", parsedId.data)
      .maybeSingle();
    if (existingRecordError) throw existingRecordError;
    if (
      existingRecord &&
      existingRecord.production_date !== todayISO() &&
      !hasPermission(user, "stickers.history")
    ) {
      return {
        ok: false,
        message: "حذف سجل تاريخ سابق يتطلب صلاحية السجلات السابقة",
      };
    }

    const { data, error } = await supabase
      .from("sticker_production_records")
      .delete()
      .eq("id", parsedId.data)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!data) {
      return {
        ok: false,
        message: "السجل غير موجود أو لا تملك صلاحية حذف سجل تاريخ سابق",
      };
    }
    revalidateStickers();
    return { ok: true, message: "تم حذف سجل الإنتاج" };
  } catch (error) {
    return {
      ok: false,
      message: formatDbError(error, "تعذر حذف سجل الإنتاج"),
    };
  }
}
