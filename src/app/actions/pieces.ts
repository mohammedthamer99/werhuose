"use server";

import { z } from "zod";
import { warehouseRequest } from "@/lib/api/warehouse";
import { getActionUser } from "@/lib/auth";
import { revalidatePieces } from "@/lib/revalidate";
import { pieceSchema } from "@/lib/validations/piece";
import type { ActionResult } from "@/types/domain";
import {
  findPalletMatches,
  listAllPieces,
} from "@/services/pieces.service";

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

  const parsed = pieceSchema.safeParse(values);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "بيانات القطعة غير صحيحة",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const result = id
    ? await warehouseRequest<{ id: string; warning: string | null }>(
        `/api/pieces/${id}/`,
        { method: "PATCH", body: parsed.data },
      )
    : await warehouseRequest<{ id: string; warning: string | null }>(
        "/api/pieces/",
        { method: "POST", body: parsed.data },
      );

  if (!result.ok) {
    return {
      ok: false,
      message: result.message,
      fieldErrors: result.fieldErrors,
    };
  }

  revalidatePieces();
  return {
    ok: true,
    message: id ? "تم تحديث بيانات القطعة" : "تمت إضافة القطعة",
    data: { warning: result.data.warning, id: result.data.id },
  };
}

export async function deletePieceAction(id: string): Promise<ActionResult> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (user.role !== "admin") {
    return { ok: false, message: "حذف القطع متاح للمدير فقط" };
  }

  const parsed = z.string().uuid().safeParse(id);
  if (!parsed.success) return { ok: false, message: "معرف القطعة غير صحيح" };

  const result = await warehouseRequest(`/api/pieces/${id}/`, {
    method: "DELETE",
  });

  if (!result.ok) {
    return { ok: false, message: result.message };
  }

  revalidatePieces();
  return { ok: true, message: "تم حذف القطعة" };
}

export async function checkPiecePalletWarning(input: {
  itemName: string;
  batchCode?: string;
  companyName?: string;
}) {
  const user = await getActionUser();
  if (!user) return { warning: null as string | null };
  try {
    return { warning: await palletWarning(input) };
  } catch {
    return { warning: null as string | null };
  }
}

export async function getPiecesCountForCompany(companyId: string) {
  const pieces = await listAllPieces();
  return pieces.filter((piece) => piece.company_id === companyId).length;
}
