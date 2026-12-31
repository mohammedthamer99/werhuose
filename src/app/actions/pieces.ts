"use server";

import { z } from "zod";
import { getActionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { revalidatePieces } from "@/lib/revalidate";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDbError } from "@/lib/utils";
import { pieceSchema } from "@/lib/validations/piece";
import type { ActionResult } from "@/types/domain";
import {
  countPiecesForCompany,
  findPalletMatches,
  type PalletMatch,
} from "@/services/pieces.service";
import { resolveCompanyId } from "@/services/companies.service";

async function palletWarning(input: {
  itemName: string;
  batchCode?: string | null;
  companyName?: string | null;
}): Promise<string | null> {
  const matches = await findPalletMatches(input);
  if (matches.length === 0) return null;
  const locations = matches
    .map((row) => `${row.location_code} (${row.quantity ?? 0})`)
    .join("، ");
  return `تنبيه: هذه المادة موجودة أيضاً في الباليتات: ${locations}`;
}

export async function savePieceAction(
  values: unknown,
  id?: string,
): Promise<ActionResult<{ warning: string | null; id: string }>> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (!hasPermission(user, id ? "materials.edit" : "materials.create")) {
    return { ok: false, message: "ليس لديك صلاحية حفظ القطعة" };
  }

  const parsed = pieceSchema.safeParse(values);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "بيانات القطعة غير صحيحة",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  try {
    const supabase = await createAdminClient();
    const input = parsed.data;
    const companyId = await resolveCompanyId(supabase, input.company_name);

    let savedId = id ?? "";
    if (id) {
      const { data, error } = await supabase
        .from("pieces")
        .update({
          company_id: companyId,
          item_name: input.item_name,
          batch_code: input.batch_code || null,
          quantity: input.quantity,
          storage_location: input.storage_location || null,
          expiry_date: input.expiry_date || null,
        })
        .eq("id", id)
        .select("id")
        .single();
      if (error) throw error;
      savedId = data.id;
    } else {
      const { data, error } = await supabase
        .from("pieces")
        .insert({
          company_id: companyId,
          item_name: input.item_name,
          batch_code: input.batch_code || null,
          quantity: input.quantity,
          storage_location: input.storage_location || null,
          expiry_date: input.expiry_date || null,
        })
        .select("id")
        .single();
      if (error) throw error;
      savedId = data.id;
    }

    let warning: string | null = null;
    try {
      warning = await palletWarning({
        itemName: input.item_name,
        batchCode: input.batch_code,
        companyName: input.company_name,
      });
    } catch (error) {
      console.warn("palletWarning check failed after saving piece:", error);
      warning =
        "تم حفظ القطعة، لكن تعذر التحقق من وجودها في الباليتات. راجع المخزون يدوياً.";
    }

    revalidatePieces();
    return {
      ok: true,
      message: id ? "تم تحديث بيانات القطعة" : "تمت إضافة القطعة",
      data: { warning, id: savedId },
    };
  } catch (error) {
    return { ok: false, message: formatDbError(error, "تعذر حفظ القطعة") };
  }
}

export async function deletePieceAction(id: string): Promise<ActionResult> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (!hasPermission(user, "materials.delete")) {
    return { ok: false, message: "ليس لديك صلاحية حذف القطع" };
  }

  const parsed = z.string().uuid().safeParse(id);
  if (!parsed.success) return { ok: false, message: "معرف القطعة غير صحيح" };

  try {
    const supabase = await createAdminClient();
    const { error } = await supabase.from("pieces").delete().eq("id", id);
    if (error) throw error;
    revalidatePieces();
    return { ok: true, message: "تم حذف القطعة" };
  } catch (error) {
    return { ok: false, message: formatDbError(error, "تعذر حذف القطعة") };
  }
}

export async function checkPiecePalletWarning(input: {
  itemName: string;
  batchCode?: string;
  companyName?: string;
}): Promise<{ matches: PalletMatch[]; error: string | null }> {
  const user = await getActionUser();
  if (
    !user ||
    (!hasPermission(user, "materials.create") &&
      !hasPermission(user, "materials.edit"))
  ) {
    return { matches: [], error: null };
  }
  try {
    return { matches: await findPalletMatches(input), error: null };
  } catch (error) {
    console.warn("checkPiecePalletWarning failed:", error);
    return {
      matches: [],
      error: "تعذر التحقق من وجود المادة في الباليتات. حاول مرة أخرى.",
    };
  }
}

export async function getPiecesCountForCompany(
  companyId: string,
): Promise<ActionResult<{ count: number }>> {
  const user = await getActionUser();
  if (!user || !hasPermission(user, "materials.view")) {
    return { ok: false, message: "ليس لديك صلاحية عرض القطع" };
  }
  const parsed = z.string().uuid().safeParse(companyId);
  if (!parsed.success) {
    return { ok: false, message: "معرف الشركة غير صحيح" };
  }
  try {
    return {
      ok: true,
      data: { count: await countPiecesForCompany(parsed.data) },
    };
  } catch (error) {
    return {
      ok: false,
      message: formatDbError(error, "تعذر عد قطع الشركة"),
    };
  }
}
