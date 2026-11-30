"use server";

import { z } from "zod";
import { getActionUser } from "@/lib/auth";
import { revalidateWarehouse } from "@/lib/revalidate";
import { createClient } from "@/lib/supabase/server";
import { formatDbError } from "@/lib/utils";
import {
  moveSchema,
  palletSchema,
  withdrawSchema,
} from "@/lib/validations/pallet";
import type { ActionResult } from "@/types/domain";
import { resolveCompanyId } from "@/services/companies.service";

async function duplicateWarning(input: {
  itemName: string;
  batchCode: string;
  companyId: string | null;
  excludeId?: string;
}): Promise<string | null> {
  const supabase = await createClient();
  let query = supabase
    .from("pallets")
    .select("location_code, quantity")
    .limit(4);

  if (input.batchCode) {
    query = query.ilike("batch_code", input.batchCode);
  } else {
    query = query.ilike("item_name", input.itemName);
    if (input.companyId) query = query.eq("company_id", input.companyId);
  }
  if (input.excludeId) query = query.neq("id", input.excludeId);

  const { data } = await query;
  if (!data || data.length === 0) return null;

  const locations = data
    .map((row) => `${row.location_code} (${row.quantity ?? 0})`)
    .join("، ");
  return `تنبيه: المادة أو الباتش موجود مسبقاً في: ${locations}`;
}

export async function savePalletAction(
  values: unknown,
  id?: string,
): Promise<ActionResult<{ warning: string | null; id: string }>> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };

  const parsed = palletSchema.safeParse(values);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "بيانات الباليت غير صحيحة",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  try {
    const supabase = await createClient();
    const input = parsed.data;
    const companyId = await resolveCompanyId(supabase, input.company_name);

    let savedId = id ?? "";
    if (id) {
      const { data, error } = await supabase
        .from("pallets")
        .update({
          company_id: companyId,
          item_name: input.item_name,
          batch_code: input.batch_code || null,
          quantity: input.quantity,
          status: input.status,
          expiry_date: input.expiry_date || null,
          updated_by: user.id,
        })
        .eq("id", id)
        .select("id")
        .single();
      if (error) throw error;
      savedId = data.id;
    } else {
      const { data, error } = await supabase
        .from("pallets")
        .insert({
          row_code: input.row_code,
          position_number: input.position_number,
          level_number: input.level_number,
          company_id: companyId,
          item_name: input.item_name,
          batch_code: input.batch_code || null,
          quantity: input.quantity,
          status: input.status,
          expiry_date: input.expiry_date || null,
          created_by: user.id,
          updated_by: user.id,
        })
        .select("id")
        .single();
      if (error) throw error;
      savedId = data.id;
    }

    const warning = await duplicateWarning({
      itemName: input.item_name,
      batchCode: input.batch_code ?? "",
      companyId,
      excludeId: savedId,
    });

    revalidateWarehouse();
    return {
      ok: true,
      message: id ? "تم تحديث بيانات الباليت" : "تم حفظ الباليت",
      data: { warning, id: savedId },
    };
  } catch (error) {
    return { ok: false, message: formatDbError(error, "تعذر حفظ الباليت") };
  }
}

export async function withdrawPalletAction(
  values: unknown,
): Promise<ActionResult<{ remaining: number; cleared: boolean }>> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };

  const parsed = withdrawSchema.safeParse(values);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "بيانات السحب غير صحيحة",
    };
  }

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("withdraw_quantity", {
      p_location: parsed.data.location,
      p_quantity: parsed.data.quantity,
    });
    if (error) throw error;

    revalidateWarehouse();
    const result = data as unknown as { remaining: number; cleared: boolean };
    return {
      ok: true,
      message:
        Number(result.remaining) <= 0
          ? "تم سحب الكمية وإخلاء الموقع"
          : `تم السحب، الكمية المتبقية: ${result.remaining}`,
      data: result,
    };
  } catch (error) {
    return { ok: false, message: formatDbError(error, "تعذر سحب الكمية") };
  }
}

export async function movePalletAction(
  values: unknown,
): Promise<ActionResult<{ destination: string }>> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };

  const parsed = moveSchema.safeParse(values);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "بيانات النقل غير صحيحة",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("move_pallet", {
      p_source: parsed.data.source,
      p_row: parsed.data.row_code,
      p_position: parsed.data.position_number,
      p_level: parsed.data.level_number,
    });
    if (error) throw error;

    revalidateWarehouse();
    const result = data as unknown as { destination: string };
    return {
      ok: true,
      message: `تم نقل الباليت إلى ${result.destination}`,
      data: result,
    };
  } catch (error) {
    return { ok: false, message: formatDbError(error, "تعذر نقل الباليت") };
  }
}

export async function clearPalletAction(
  id: string,
): Promise<ActionResult> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };

  const parsed = z.string().uuid().safeParse(id);
  if (!parsed.success) return { ok: false, message: "معرف الباليت غير صحيح" };

  try {
    const supabase = await createClient();
    const { error } = await supabase.from("pallets").delete().eq("id", id);
    if (error) throw error;
    revalidateWarehouse();
    return { ok: true, message: "تم إخلاء الموقع" };
  } catch (error) {
    return { ok: false, message: formatDbError(error, "تعذر إخلاء الموقع") };
  }
}
