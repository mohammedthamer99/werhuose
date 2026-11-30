"use server";

import { z } from "zod";
import { warehouseRequest } from "@/lib/api/warehouse";
import { getActionUser } from "@/lib/auth";
import { revalidateWarehouse } from "@/lib/revalidate";
import {
  moveSchema,
  palletSchema,
  withdrawSchema,
} from "@/lib/validations/pallet";
import type { ActionResult } from "@/types/domain";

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

  const result = id
    ? await warehouseRequest<{ id: string; warning: string | null }>(
        `/api/pallets/${id}/`,
        { method: "PATCH", body: parsed.data },
      )
    : await warehouseRequest<{ id: string; warning: string | null }>(
        "/api/pallets/",
        { method: "POST", body: parsed.data },
      );

  if (!result.ok) {
    return {
      ok: false,
      message: result.message,
      fieldErrors: result.fieldErrors,
    };
  }

  revalidateWarehouse();
  return {
    ok: true,
    message: id ? "تم تحديث بيانات الباليت" : "تم حفظ الباليت",
    data: { warning: result.data.warning, id: result.data.id },
  };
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

  const result = await warehouseRequest<{
    remaining: number;
    cleared: boolean;
  }>("/api/pallets/withdraw/", {
    method: "POST",
    body: parsed.data,
  });

  if (!result.ok) {
    return { ok: false, message: result.message };
  }

  revalidateWarehouse();
  const { remaining, cleared } = result.data;
  return {
    ok: true,
    message:
      Number(remaining) <= 0
        ? "تم سحب الكمية وإخلاء الموقع"
        : `تم السحب، الكمية المتبقية: ${remaining}`,
    data: { remaining, cleared },
  };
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

  const result = await warehouseRequest<{ destination: string }>(
    "/api/pallets/move/",
    { method: "POST", body: parsed.data },
  );

  if (!result.ok) {
    return {
      ok: false,
      message: result.message,
      fieldErrors: result.fieldErrors,
    };
  }

  revalidateWarehouse();
  return {
    ok: true,
    message: `تم نقل الباليت إلى ${result.data.destination}`,
    data: { destination: result.data.destination },
  };
}

export async function clearPalletAction(
  id: string,
): Promise<ActionResult> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };

  const parsed = z.string().uuid().safeParse(id);
  if (!parsed.success) return { ok: false, message: "معرف الباليت غير صحيح" };

  const result = await warehouseRequest(`/api/pallets/${id}/`, {
    method: "DELETE",
  });

  if (!result.ok) {
    return { ok: false, message: result.message };
  }

  revalidateWarehouse();
  return { ok: true, message: "تم إخلاء الموقع" };
}
