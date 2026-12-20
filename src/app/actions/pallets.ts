"use server";

import { z } from "zod";
import { getActionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { buildLocation, parseLocation } from "@/lib/locations";
import { revalidateWarehouse } from "@/lib/revalidate";
import { createAdminClient } from "@/lib/supabase/admin";
import { getServiceRoleKey } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { formatDbError } from "@/lib/utils";
import {
  moveSchema,
  palletSchema,
  withdrawSchema,
} from "@/lib/validations/pallet";
import type { ActionResult } from "@/types/domain";
import { resolveCompanyId } from "@/services/companies.service";

async function getPalletsClient() {
  return getServiceRoleKey() ? createAdminClient() : createClient();
}

type PalletsClient = Awaited<ReturnType<typeof createClient>>;

async function propagateCartonPacking(
  supabase: PalletsClient,
  input: {
    item_name: string;
    batch_code?: string | null;
    carton_packing: number | null;
  },
): Promise<void> {
  const batch = (input.batch_code ?? "").trim();
  if (input.carton_packing === null || !batch) return;

  try {
    const { error } = await supabase
      .from("pallets")
      .update({ carton_packing: input.carton_packing })
      .eq("item_name", input.item_name)
      .eq("batch_code", batch);
    if (error) {
      console.warn("propagateCartonPacking error:", error);
    }
  } catch (error) {
    console.warn("propagateCartonPacking failed:", error);
  }
}

async function duplicateWarning(input: {
  itemName: string;
  batchCode: string;
  companyId: string | null;
  excludeId?: string;
}): Promise<string | null> {
  const supabase = await getPalletsClient();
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
  if (!hasPermission(user, id ? "inventory.edit" : "inventory.create")) {
    return { ok: false, message: "ليس لديك صلاحية حفظ الباليت" };
  }

  const parsed = palletSchema.safeParse(values);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "بيانات الباليت غير صحيحة",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  try {
    const supabase = await getPalletsClient();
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
          carton_packing: input.carton_packing,
          has_sticker: input.has_sticker,
          status: input.status,
          expiry_date: input.expiry_date || null,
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
          carton_packing: input.carton_packing,
          has_sticker: input.has_sticker,
          status: input.status,
          expiry_date: input.expiry_date || null,
        })
        .select("id")
        .single();
      if (error) throw error;
      savedId = data.id;
    }

    await propagateCartonPacking(supabase, input);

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

export async function listOccupiedLocationsAction(): Promise<
  ActionResult<{ locations: string[] }>
> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (!hasPermission(user, "inventory.view")) {
    return { ok: false, message: "ليس لديك صلاحية عرض المواقع" };
  }

  try {
    const supabase = await getPalletsClient();
    const { data, error } = await supabase
      .from("pallets")
      .select("location_code");
    if (error) throw error;

    return {
      ok: true,
      data: {
        locations: (data ?? []).map((row) => row.location_code),
      },
    };
  } catch (error) {
    return {
      ok: false,
      message: formatDbError(error, "تعذر تحميل المواقع المشغولة"),
    };
  }
}

export async function savePalletsAction(
  values: unknown,
  locations: string[],
): Promise<
  ActionResult<{
    created: number;
    skipped: string[];
    warning: string | null;
  }>
> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (!hasPermission(user, "inventory.create")) {
    return { ok: false, message: "ليس لديك صلاحية إضافة الباليتات" };
  }

  const codes = Array.from(
    new Set(
      (Array.isArray(locations) ? locations : [])
        .map((code) => code.trim().toUpperCase())
        .filter(Boolean),
    ),
  );
  if (codes.length === 0) {
    return { ok: false, message: "اختر موقعاً واحداً على الأقل" };
  }
  if (codes.length > 200) {
    return { ok: false, message: "لا يمكن إضافة أكثر من 200 موقع دفعة واحدة" };
  }

  const parsedLocations = codes.map((code) => parseLocation(code));
  if (parsedLocations.some((location) => !location)) {
    return { ok: false, message: "أحد المواقع المحددة غير صحيح" };
  }

  const first = parsedLocations[0]!;
  const baseValues =
    typeof values === "object" && values !== null
      ? (values as Record<string, unknown>)
      : {};

  const parsed = palletSchema.safeParse({
    ...baseValues,
    row_code: first.row,
    position_number: first.position,
    level_number: first.level,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "بيانات الباليت غير صحيحة",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  try {
    const supabase = await getPalletsClient();
    const input = parsed.data;
    const companyId = await resolveCompanyId(supabase, input.company_name);

    const { data: existing, error: existingError } = await supabase
      .from("pallets")
      .select("location_code")
      .in(
        "location_code",
        codes,
      );
    if (existingError) throw existingError;

    const occupied = new Set((existing ?? []).map((row) => row.location_code));
    const skipped = codes.filter((code) => occupied.has(code));
    const free = parsedLocations.filter(
      (location): location is NonNullable<typeof location> =>
        Boolean(location) && !occupied.has(location!.code),
    );

    if (free.length === 0) {
      return {
        ok: false,
        message: "كل المواقع المحددة مشغولة، اختر مواقع فارغة",
      };
    }

    const warning = await duplicateWarning({
      itemName: input.item_name,
      batchCode: input.batch_code ?? "",
      companyId,
    });

    const { error } = await supabase.from("pallets").insert(
      free.map((location) => ({
        row_code: location.row,
        position_number: location.position,
        level_number: location.level,
        company_id: companyId,
        item_name: input.item_name,
        batch_code: input.batch_code || null,
        quantity: input.quantity,
        carton_packing: input.carton_packing,
        has_sticker: input.has_sticker,
        status: input.status,
        expiry_date: input.expiry_date || null,
      })),
    );
    if (error) throw error;

    revalidateWarehouse();
    return {
      ok: true,
      message: `تمت إضافة ${free.length} باليت${
        skipped.length > 0 ? ` وتخطي ${skipped.length} موقع مشغول` : ""
      }`,
      data: { created: free.length, skipped, warning },
    };
  } catch (error) {
    return { ok: false, message: formatDbError(error, "تعذر حفظ الباليتات") };
  }
}

export type PalletBatchItem = {
  values: unknown;
  locations: string[];
};

export async function savePalletBatchAction(
  items: PalletBatchItem[],
): Promise<
  ActionResult<{
    created: number;
    skipped: string[];
    warning: string | null;
  }>
> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (!hasPermission(user, "inventory.create")) {
    return { ok: false, message: "ليس لديك صلاحية إضافة الباليتات" };
  }

  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, message: "أضف باليتاً واحداً على الأقل إلى القائمة" };
  }
  if (items.length > 200) {
    return { ok: false, message: "لا يمكن حفظ أكثر من 200 باليت دفعة واحدة" };
  }

  const validated: {
    values: Record<string, unknown>;
    locations: { code: string; row: string; position: number; level: number }[];
  }[] = [];
  const seenLocations = new Set<string>();

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    const rawLocations = Array.isArray(item?.locations) ? item.locations : [];
    const codes = Array.from(
      new Set(
        rawLocations
          .map((code) => String(code).trim().toUpperCase())
          .filter(Boolean),
      ),
    );
    if (codes.length === 0) {
      return {
        ok: false,
        message: `الباليت رقم ${index + 1} بلا موقع محدد`,
      };
    }

    const parsedLocations = codes.map((code) => parseLocation(code));
    if (parsedLocations.some((location) => !location)) {
      return {
        ok: false,
        message: `الباليت رقم ${index + 1} يحتوي موقعاً غير صحيح`,
      };
    }
    for (const code of codes) {
      if (seenLocations.has(code)) {
        return {
          ok: false,
          message: `الموقع ${code} مكرر أكثر من مرة في القائمة`,
        };
      }
      seenLocations.add(code);
    }

    const first = parsedLocations[0]!;
    const baseValues =
      typeof item.values === "object" && item.values !== null
        ? (item.values as Record<string, unknown>)
        : {};
    const parsed = palletSchema.safeParse({
      ...baseValues,
      row_code: first.row,
      position_number: first.position,
      level_number: first.level,
    });
    if (!parsed.success) {
      return {
        ok: false,
        message: `الباليت رقم ${index + 1}: ${
          parsed.error.issues[0]?.message ?? "بيانات الباليت غير صحيحة"
        }`,
      };
    }

    validated.push({
      values: parsed.data,
      locations: parsedLocations as NonNullable<
        (typeof parsedLocations)[number]
      >[],
    });
  }

  try {
    const supabase = await getPalletsClient();
    const allCodes = Array.from(seenLocations);

    const { data: existing, error: existingError } = await supabase
      .from("pallets")
      .select("location_code")
      .in("location_code", allCodes);
    if (existingError) throw existingError;

    const occupied = new Set(
      (existing ?? []).map((row) => row.location_code),
    );
    const skipped = allCodes.filter((code) => occupied.has(code));

    const companyCache = new Map<string, string | null>();
    const rows: {
      row_code: string;
      position_number: number;
      level_number: number;
      company_id: string | null;
      item_name: string;
      batch_code: string | null;
      quantity: number | null;
      carton_packing: number | null;
      has_sticker: boolean;
      status: "normal" | "hold" | "ret";
      expiry_date: string | null;
    }[] = [];
    const warnings = new Set<string>();

    for (const entry of validated) {
      const input = palletSchema.parse(entry.values);
      const companyName = input.company_name ?? "";
      let companyId = companyCache.get(companyName);
      if (companyId === undefined) {
        companyId = await resolveCompanyId(supabase, companyName);
        companyCache.set(companyName, companyId);
      }

      const free = entry.locations.filter(
        (location) => !occupied.has(location.code),
      );
      if (free.length === 0) continue;

      const warning = await duplicateWarning({
        itemName: input.item_name,
        batchCode: input.batch_code ?? "",
        companyId,
      });
      if (warning) warnings.add(warning);

      for (const location of free) {
        rows.push({
          row_code: location.row,
          position_number: location.position,
          level_number: location.level,
          company_id: companyId,
          item_name: input.item_name,
          batch_code: input.batch_code || null,
          quantity: input.quantity,
          carton_packing: input.carton_packing,
          has_sticker: input.has_sticker,
          status: input.status,
          expiry_date: input.expiry_date || null,
        });
      }
    }

    if (rows.length === 0) {
      return {
        ok: false,
        message: "كل المواقع المحددة مشغولة، اختر مواقع فارغة",
      };
    }

    const { error } = await supabase.from("pallets").insert(rows);
    if (error) throw error;

    const cartonTargets = new Map<
      string,
      { item_name: string; batch_code: string; carton_packing: number }
    >();
    for (const row of rows) {
      if (row.carton_packing === null || !row.batch_code) continue;
      const key = `${row.item_name}\u0000${row.batch_code}`;
      cartonTargets.set(key, {
        item_name: row.item_name,
        batch_code: row.batch_code,
        carton_packing: row.carton_packing,
      });
    }
    for (const target of cartonTargets.values()) {
      await propagateCartonPacking(supabase, target);
    }

    revalidateWarehouse();
    return {
      ok: true,
      message: `تمت إضافة ${rows.length} باليت${
        skipped.length > 0 ? ` وتخطي ${skipped.length} موقع مشغول` : ""
      }`,
      data: {
        created: rows.length,
        skipped,
        warning: warnings.size > 0 ? Array.from(warnings).join(" | ") : null,
      },
    };
  } catch (error) {
    return { ok: false, message: formatDbError(error, "تعذر حفظ الباليتات") };
  }
}

export async function withdrawPalletAction(
  values: unknown,
): Promise<ActionResult<{ remaining: number; cleared: boolean }>> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (!hasPermission(user, "inventory.edit")) {
    return { ok: false, message: "ليس لديك صلاحية سحب الكميات" };
  }

  const parsed = withdrawSchema.safeParse(values);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "بيانات السحب غير صحيحة",
    };
  }

  try {
    const supabase = await getPalletsClient();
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

export type MovePalletResult =
  | { ok: true; message?: string; data?: { destination: string } }
  | {
      ok: false;
      message: string;
      fieldErrors?: Record<string, string[]>;
      occupied?: { id: string; itemName: string; location: string };
    };

export async function movePalletAction(
  values: unknown,
  options?: { replaceOccupied?: boolean },
): Promise<MovePalletResult> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (!hasPermission(user, "inventory.edit")) {
    return { ok: false, message: "ليس لديك صلاحية نقل الباليتات" };
  }

  const parsed = moveSchema.safeParse(values);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "بيانات النقل غير صحيحة",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  try {
    const supabase = await getPalletsClient();
    const { source, row_code, position_number, level_number } = parsed.data;
    const destination = buildLocation(row_code, position_number, level_number);

    if (destination === source) {
      return { ok: false, message: "اختر موقعاً مختلفاً عن الموقع الحالي" };
    }

    const { data: occupant, error: occupantError } = await supabase
      .from("pallets")
      .select("id, item_name, location_code")
      .eq("location_code", destination)
      .maybeSingle();
    if (occupantError) throw occupantError;

    if (occupant) {
      if (!options?.replaceOccupied) {
        return {
          ok: false,
          message: `الموقع ${destination} مشغول بالباليت «${occupant.item_name}». هل تريد النقل وحذف الباليت القديم؟`,
          occupied: {
            id: occupant.id,
            itemName: occupant.item_name,
            location: occupant.location_code,
          },
        };
      }

      const { data: sourcePallet, error: sourceError } = await supabase
        .from("pallets")
        .select("id")
        .eq("location_code", source)
        .maybeSingle();
      if (sourceError) throw sourceError;
      if (!sourcePallet) {
        return { ok: false, message: `الموقع ${source} غير موجود` };
      }

      if (!hasPermission(user, "inventory.delete")) {
        return { ok: false, message: "حذف الباليت القديم يتطلب صلاحية حذف المخزون" };
      }
      const { error: deleteError } = await supabase
        .from("pallets")
        .delete()
        .eq("id", occupant.id);
      if (deleteError) throw deleteError;
    }

    const { data, error } = await supabase.rpc("move_pallet", {
      p_source: source,
      p_row: row_code,
      p_position: position_number,
      p_level: level_number,
    });
    if (error) throw error;

    revalidateWarehouse();
    const result = data as unknown as { destination: string };
    return {
      ok: true,
      message: `تم نقل الباليت إلى ${result.destination}${
        occupant ? " وحذف الباليت القديم" : ""
      }`,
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
  if (!hasPermission(user, "inventory.delete")) {
    return { ok: false, message: "ليس لديك صلاحية إخلاء المواقع" };
  }

  const parsed = z.string().uuid().safeParse(id);
  if (!parsed.success) return { ok: false, message: "معرف الباليت غير صحيح" };

  try {
    const supabase = await getPalletsClient();
    const { error } = await supabase.from("pallets").delete().eq("id", id);
    if (error) throw error;
    revalidateWarehouse();
    return { ok: true, message: "تم إخلاء الموقع" };
  } catch (error) {
    return { ok: false, message: formatDbError(error, "تعذر إخلاء الموقع") };
  }
}
