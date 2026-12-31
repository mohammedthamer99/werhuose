"use server";

import { z } from "zod";
import { getActionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { buildLocation, parseLocation } from "@/lib/locations";
import { revalidateWarehouse } from "@/lib/revalidate";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { formatDbError } from "@/lib/utils";
import {
  buildPalletMetadata,
  derivePrimaryItem,
  getPalletItems,
  prefillPrimaryFromItems,
  type PalletItem,
} from "@/lib/pallet-items";
import {
  moveSchema,
  palletSchema,
  withdrawSchema,
} from "@/lib/validations/pallet";
import type { Json } from "@/types/database.types";
import type { ActionResult } from "@/types/domain";
import { resolveCompanyId } from "@/services/companies.service";

async function getPalletsClient() {
  return createAdminClient();
}

type PalletsClient = Awaited<ReturnType<typeof createAdminClient>>;

function resolveItems(input: {
  item_name: string;
  batch_code?: string;
  quantity: number | null;
  carton_packing: number | null;
  expiry_date: string | null;
  has_sticker: boolean;
  items?: {
    item_name: string;
    batch_code?: string;
    quantity: number | null;
    carton_packing: number | null;
    expiry_date: string | null;
    has_sticker: boolean;
  }[];
}): PalletItem[] {
  if (input.items && input.items.length > 0) {
    return input.items.map((item) => ({
      item_name: item.item_name,
      batch_code: (item.batch_code ?? "").trim() || null,
      quantity: item.quantity ?? null,
      carton_packing: item.carton_packing ?? null,
      expiry_date: item.expiry_date ?? null,
      has_sticker: Boolean(item.has_sticker),
    }));
  }
  return [
    {
      item_name: input.item_name,
      batch_code: (input.batch_code ?? "").trim() || null,
      quantity: input.quantity ?? null,
      carton_packing: input.carton_packing ?? null,
      expiry_date: input.expiry_date ?? null,
      has_sticker: Boolean(input.has_sticker),
    },
  ];
}

async function duplicateWarningsForItems(
  supabase: PalletsClient,
  items: PalletItem[],
  companyId: string | null,
  excludeId?: string,
): Promise<string | null> {
  const unique = new Map<
    string,
    { itemName: string; batchCode: string }
  >();
  for (const item of items) {
    const batchCode = item.batch_code ?? "";
    const key = `${item.item_name}\u0000${batchCode}`;
    if (!unique.has(key)) {
      unique.set(key, { itemName: item.item_name, batchCode });
    }
  }
  const results = await Promise.all(
    Array.from(unique.values()).map((item) =>
      duplicateWarning(supabase, {
        itemName: item.itemName,
        batchCode: item.batchCode,
        companyId,
        excludeId,
      }),
    ),
  );
  const warnings = Array.from(
    new Set(results.filter((warning): warning is string => Boolean(warning))),
  );
  return warnings.length > 0 ? warnings.join(" | ") : null;
}

async function propagateCartonPackingForItems(
  supabase: PalletsClient,
  items: PalletItem[],
): Promise<void> {
  const targets = new Map<
    string,
    { item_name: string; batch_code: string; carton_packing: number }
  >();
  for (const item of items) {
    if (item.carton_packing === null || !item.batch_code) continue;
    targets.set(`${item.item_name}\u0000${item.batch_code}`, {
      item_name: item.item_name,
      batch_code: item.batch_code,
      carton_packing: item.carton_packing,
    });
  }
  await Promise.all(
    Array.from(targets.values()).map((target) =>
      propagateCartonPacking(supabase, target),
    ),
  );
}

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

const DUPLICATE_CHECK_FAILED_MESSAGE =
  "تعذر التحقق من تكرار المواد في الباليتات؛ راجع المخزون يدوياً.";

function duplicateCheckFailure(error: unknown): string {
  console.warn("duplicateWarning failed:", error);
  return DUPLICATE_CHECK_FAILED_MESSAGE;
}

async function duplicateWarning(
  supabase: PalletsClient,
  input: {
    itemName: string;
    batchCode: string;
    companyId: string | null;
    excludeId?: string;
  },
): Promise<string | null> {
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

  const { data, error } = await query;
  if (error) throw error;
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

  const rawValues =
    typeof values === "object" && values !== null
      ? (values as Record<string, unknown>)
      : {};
  const parsed = palletSchema.safeParse(prefillPrimaryFromItems(rawValues));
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
    const items = resolveItems(input);
    const primary = derivePrimaryItem(items);
    const companyId = await resolveCompanyId(supabase, input.company_name);

    let savedId = id ?? "";
    if (id) {
      const { data: existingRow, error: existingError } = await supabase
        .from("pallets")
        .select("metadata")
        .eq("id", id)
        .single();
      if (existingError) throw existingError;
      const metadata = buildPalletMetadata(existingRow.metadata ?? {}, items);

      const { data, error } = await supabase
        .from("pallets")
        .update({
          company_id: companyId,
          item_name: primary.item_name,
          batch_code: primary.batch_code,
          quantity: primary.quantity,
          carton_packing: primary.carton_packing,
          has_sticker: primary.has_sticker,
          status: input.status,
          expiry_date: primary.expiry_date,
          metadata,
        })
        .eq("id", id)
        .select("id")
        .single();
      if (error) throw error;
      savedId = data.id;
    } else {
      const metadata = buildPalletMetadata({}, items);
      const { data, error } = await supabase
        .from("pallets")
        .insert({
          row_code: input.row_code,
          position_number: input.position_number,
          level_number: input.level_number,
          company_id: companyId,
          item_name: primary.item_name,
          batch_code: primary.batch_code,
          quantity: primary.quantity,
          carton_packing: primary.carton_packing,
          has_sticker: primary.has_sticker,
          status: input.status,
          expiry_date: primary.expiry_date,
          metadata,
        })
        .select("id")
        .single();
      if (error) throw error;
      savedId = data.id;
    }

    const [warning] = await Promise.all([
      duplicateWarningsForItems(supabase, items, companyId, savedId).catch(
        duplicateCheckFailure,
      ),
      propagateCartonPackingForItems(supabase, items),
    ]);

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
    const rows = await fetchAllRows((from, to) =>
      supabase
        .from("pallets")
        .select("location_code")
        .order("location_code", { ascending: true })
        .range(from, to),
    );

    return {
      ok: true,
      data: {
        locations: rows.map((row) => row.location_code),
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

  const parsed = palletSchema.safeParse(
    prefillPrimaryFromItems({
      ...baseValues,
      row_code: first.row,
      position_number: first.position,
      level_number: first.level,
    }),
  );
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
    const items = resolveItems(input);
    const primary = derivePrimaryItem(items);
    const metadata = buildPalletMetadata({}, items);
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

    let warning: string | null;
    try {
      warning = await duplicateWarningsForItems(supabase, items, companyId);
    } catch (error) {
      warning = duplicateCheckFailure(error);
    }

    const { error } = await supabase.from("pallets").insert(
      free.map((location) => ({
        row_code: location.row,
        position_number: location.position,
        level_number: location.level,
        company_id: companyId,
        item_name: primary.item_name,
        batch_code: primary.batch_code,
        quantity: primary.quantity,
        carton_packing: primary.carton_packing,
        has_sticker: primary.has_sticker,
        status: input.status,
        expiry_date: primary.expiry_date,
        metadata,
      })),
    );
    if (error) throw error;
    await propagateCartonPackingForItems(supabase, items);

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
    values: ReturnType<typeof palletSchema.parse>;
    items: PalletItem[];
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
    const parsed = palletSchema.safeParse(
      prefillPrimaryFromItems({
        ...baseValues,
        row_code: first.row,
        position_number: first.position,
        level_number: first.level,
      }),
    );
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
      items: resolveItems(parsed.data),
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

    const companyNames = Array.from(
      new Set(validated.map((entry) => entry.values.company_name ?? "")),
    );
    const resolvedCompanies = await Promise.all(
      companyNames.map(
        async (name) => [name, await resolveCompanyId(supabase, name)] as const,
      ),
    );
    const companyCache = new Map<string, string | null>(resolvedCompanies);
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
      metadata: Json;
    }[] = [];
    const warningTargets: {
      items: PalletItem[];
      companyId: string | null;
    }[] = [];
    const cartonTargets = new Map<
      string,
      { item_name: string; batch_code: string; carton_packing: number }
    >();

    for (const entry of validated) {
      const input = palletSchema.parse(entry.values);
      const primary = derivePrimaryItem(entry.items);
      const metadata = buildPalletMetadata({}, entry.items);
      const companyName = input.company_name ?? "";
      const companyId = companyCache.get(companyName) ?? null;

      const free = entry.locations.filter(
        (location) => !occupied.has(location.code),
      );
      if (free.length === 0) continue;

      warningTargets.push({ items: entry.items, companyId });

      for (const item of entry.items) {
        if (item.carton_packing === null || !item.batch_code) continue;
        cartonTargets.set(
          `${item.item_name}\u0000${item.batch_code}`,
          {
            item_name: item.item_name,
            batch_code: item.batch_code,
            carton_packing: item.carton_packing,
          },
        );
      }

      for (const location of free) {
        rows.push({
          row_code: location.row,
          position_number: location.position,
          level_number: location.level,
          company_id: companyId,
          item_name: primary.item_name,
          batch_code: primary.batch_code,
          quantity: primary.quantity,
          carton_packing: primary.carton_packing,
          has_sticker: primary.has_sticker,
          status: input.status,
          expiry_date: primary.expiry_date,
          metadata,
        });
      }
    }

    if (rows.length === 0) {
      return {
        ok: false,
        message: "كل المواقع المحددة مشغولة، اختر مواقع فارغة",
      };
    }

    const warningResults = await Promise.all(
      warningTargets.map((target) =>
        duplicateWarningsForItems(
          supabase,
          target.items,
          target.companyId,
        ).catch(duplicateCheckFailure),
      ),
    );
    const warnings = new Set(
      warningResults.filter((warning): warning is string => Boolean(warning)),
    );

    const { error } = await supabase.from("pallets").insert(rows);
    if (error) throw error;

    await Promise.all(
      Array.from(cartonTargets.values()).map((target) =>
        propagateCartonPacking(supabase, target),
      ),
    );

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
    const { data: palletRow, error: palletError } = await supabase
      .from("pallets")
      .select(
        "id, item_name, batch_code, quantity, carton_packing, expiry_date, has_sticker, metadata",
      )
      .eq("location_code", parsed.data.location)
      .maybeSingle();
    if (palletError) throw palletError;

    if (palletRow) {
      const items = getPalletItems(palletRow);
      if (items.length === 1) {
        if (
          palletRow.quantity !== null &&
          parsed.data.quantity >= palletRow.quantity &&
          !hasPermission(user, "inventory.delete")
        ) {
          return {
            ok: false,
            message: "سحب كامل الكمية يتطلب صلاحية حذف الباليتات",
          };
        }
      }
      if (items.length > 1) {
        const itemIndex = parsed.data.item_index ?? 0;
        const selected = items[itemIndex];
        if (!selected) {
          return { ok: false, message: "المادة المحددة غير موجودة في الباليت" };
        }
        if (selected.quantity === null) {
          return {
            ok: false,
            message: `لا توجد كمية مسجلة للمادة «${selected.item_name}»`,
          };
        }
        if (parsed.data.quantity > selected.quantity) {
          return {
            ok: false,
            message: `الكمية المطلوبة أكبر من المتوفر من «${selected.item_name}» (${selected.quantity})`,
          };
        }

        const remainingItem = selected.quantity - parsed.data.quantity;
        const updatedItems = items
          .map((item, index) =>
            index === itemIndex
              ? { ...item, quantity: remainingItem }
              : item,
          )
          .filter((item) => item.quantity === null || item.quantity > 0);

        if (updatedItems.length === 0) {
          if (!hasPermission(user, "inventory.delete")) {
            return {
              ok: false,
              message: "سحب كامل الكمية يتطلب صلاحية حذف الباليتات",
            };
          }
          const { error } = await supabase
            .from("pallets")
            .delete()
            .eq("id", palletRow.id);
          if (error) throw error;
          revalidateWarehouse();
          return {
            ok: true,
            message: "تم سحب الكمية وإخلاء الموقع",
            data: { remaining: 0, cleared: true },
          };
        }

        const primary = derivePrimaryItem(updatedItems);
        const metadata = buildPalletMetadata(
          palletRow.metadata ?? {},
          updatedItems,
        );
        const { error } = await supabase
          .from("pallets")
          .update({
            item_name: primary.item_name,
            batch_code: primary.batch_code,
            quantity: primary.quantity,
            carton_packing: primary.carton_packing,
            expiry_date: primary.expiry_date,
            has_sticker: primary.has_sticker,
            metadata,
          })
          .eq("id", palletRow.id);
        if (error) throw error;

        revalidateWarehouse();
        const remaining = primary.quantity ?? 0;
        return {
          ok: true,
          message: `تم السحب من «${selected.item_name}»، الكمية المتبقية للباليت: ${remaining}`,
          data: { remaining, cleared: false },
        };
      }
    }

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

    const { data: sourcePallet, error: sourceError } = await supabase
      .from("pallets")
      .select(
        "id, item_name, batch_code, quantity, carton_packing, expiry_date, has_sticker, status, company_id, metadata, location_code",
      )
      .eq("location_code", source)
      .maybeSingle();
    if (sourceError) throw sourceError;
    if (!sourcePallet) {
      return { ok: false, message: `الموقع ${source} غير موجود` };
    }

    const items = getPalletItems(sourcePallet);
    const itemIndex = parsed.data.item_index;
    const isPartialMove =
      typeof itemIndex === "number" && items.length > 1;
    if (
      typeof itemIndex === "number" &&
      items.length > 1 &&
      !items[itemIndex]
    ) {
      return { ok: false, message: "المادة المحددة غير موجودة في الباليت" };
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

      if (!hasPermission(user, "inventory.delete")) {
        return { ok: false, message: "حذف الباليت القديم يتطلب صلاحية حذف المخزون" };
      }
      const { error: deleteError } = await supabase
        .from("pallets")
        .delete()
        .eq("id", occupant.id);
      if (deleteError) throw deleteError;
    }

    if (!isPartialMove) {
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
    }

    const selected = items[itemIndex!]!;
    const remainingItems = items.filter((_, index) => index !== itemIndex);

    const { data: inserted, error: insertError } = await supabase
      .from("pallets")
      .insert({
        row_code,
        position_number,
        level_number,
        company_id: sourcePallet.company_id,
        item_name: selected.item_name,
        batch_code: selected.batch_code,
        quantity: selected.quantity,
        carton_packing: selected.carton_packing,
        has_sticker: selected.has_sticker,
        status: sourcePallet.status,
        expiry_date: selected.expiry_date,
        metadata: buildPalletMetadata({}, [selected]),
      })
      .select("id")
      .single();
    if (insertError) throw insertError;

    const newPrimary = derivePrimaryItem(remainingItems);
    const sourceMetadata = buildPalletMetadata(
      sourcePallet.metadata ?? {},
      remainingItems,
    );
    const { error: updateError } = await supabase
      .from("pallets")
      .update({
        item_name: newPrimary.item_name,
        batch_code: newPrimary.batch_code,
        quantity: newPrimary.quantity,
        carton_packing: newPrimary.carton_packing,
        expiry_date: newPrimary.expiry_date,
        has_sticker: newPrimary.has_sticker,
        metadata: sourceMetadata,
      })
      .eq("id", sourcePallet.id);
    if (updateError) {
      await supabase.from("pallets").delete().eq("id", inserted.id);
      throw updateError;
    }

    const { error: logError } = await supabase.from("activity_logs").insert({
      action_type: "move",
      item_name: selected.item_name,
      company_id: sourcePallet.company_id,
      batch_code: selected.batch_code,
      quantity: selected.quantity,
      source_location: source,
      destination_location: destination,
      user_id: null,
      metadata: {
        status: sourcePallet.status,
        partial: true,
        moved_item: selected.item_name,
        actor_name: user.full_name,
      },
    });
    if (logError) console.warn("partial move activity log error:", logError);

    revalidateWarehouse();
    return {
      ok: true,
      message: `تم نقل المادة «${selected.item_name}» إلى ${destination}${
        occupant ? " وحذف الباليت القديم" : ""
      }`,
      data: { destination },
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
