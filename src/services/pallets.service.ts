import type { SupabaseClient } from "@supabase/supabase-js";
import { PAGE_SIZE } from "@/lib/constants";
import { createAdminClient } from "@/lib/supabase/admin";
import { getServiceRoleKey } from "@/lib/supabase/env";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import { getPalletItems } from "@/lib/pallet-items";
import { normalizeArabic, todayISO } from "@/lib/utils";
import type { Database } from "@/types/database.types";
import type { Pallet, PalletStatus } from "@/types/domain";
import type { Paginated } from "@/types/domain";
import { companyNamesById, findCompanyIdsBySearch } from "./companies.service";

type DbClient = SupabaseClient<Database>;

export type PalletSort =
  | "location_asc"
  | "location_desc"
  | "expiry_asc"
  | "expiry_desc"
  | "updated_desc"
  | "item_asc";

export type ExpiryFilter = "all" | "expired" | "soon30" | "soon7" | "none";

export type PalletFilters = {
  q?: string;
  status?: PalletStatus | "all";
  companyId?: string | "all";
  expiry?: ExpiryFilter;
  sort?: PalletSort;
  page?: number;
  pageSize?: number;
};

async function getPalletsClient() {
  return getServiceRoleKey() ? createAdminClient() : createClient();
}

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00`);
  value.setDate(value.getDate() + days);
  return value.toISOString().slice(0, 10);
}

export async function listPallets(
  filters: PalletFilters = {},
): Promise<Paginated<Pallet>> {
  try {
    const supabase = await getPalletsClient();
    const page = Math.max(1, filters.page ?? 1);
    const pageSize = filters.pageSize ?? PAGE_SIZE;
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    const rawTerm = (filters.q ?? "").trim();
    const safe = rawTerm.replace(/[%,()"'\\]/g, " ").trim().slice(0, 60);
    const normalized = normalizeArabic(safe);
    const companyIds = rawTerm
      ? await findCompanyIdsBySearch(supabase, safe)
      : [];

    const buildQuery = (applySearch: boolean) => {
      let query = supabase.from("pallets").select("*", { count: "exact" });

      if (applySearch && rawTerm) {
        const conditions = [
          `search_text.ilike.%${normalized}%`,
          `location_code.ilike.%${safe.toUpperCase()}%`,
        ];
        if (companyIds.length > 0) {
          conditions.push(`company_id.in.(${companyIds.join(",")})`);
        }
        query = query.or(conditions.join(","));
      }

      if (filters.status && filters.status !== "all") {
        query = query.eq("status", filters.status);
      }

      if (filters.companyId && filters.companyId !== "all") {
        query = query.eq("company_id", filters.companyId);
      }

      const today = todayISO();
      switch (filters.expiry ?? "all") {
        case "expired":
          query = query.not("expiry_date", "is", null).lt("expiry_date", today);
          break;
        case "soon30":
          query = query
            .gte("expiry_date", today)
            .lte("expiry_date", addDays(today, 30));
          break;
        case "soon7":
          query = query
            .gte("expiry_date", today)
            .lte("expiry_date", addDays(today, 7));
          break;
        case "none":
          query = query.is("expiry_date", null);
          break;
        default:
          break;
      }

      switch (filters.sort ?? "location_asc") {
        case "location_desc":
          query = query
            .order("row_code", { ascending: false })
            .order("position_number", { ascending: false })
            .order("level_number", { ascending: false });
          break;
        case "expiry_asc":
          query = query
            .order("expiry_date", { ascending: true, nullsFirst: false })
            .order("location_code", { ascending: true });
          break;
        case "expiry_desc":
          query = query
            .order("expiry_date", { ascending: false, nullsFirst: false })
            .order("location_code", { ascending: true });
          break;
        case "updated_desc":
          query = query.order("updated_at", { ascending: false });
          break;
        case "item_asc":
          query = query
            .order("item_name", { ascending: true })
            .order("location_code", { ascending: true });
          break;
        default:
          query = query
            .order("row_code", { ascending: true })
            .order("position_number", { ascending: true })
            .order("level_number", { ascending: true });
          break;
      }

      return query.order("id", { ascending: true });
    };

    const names = await companyNamesById(supabase);

    if (rawTerm) {
      const data = await fetchAllRows((pageFrom, pageTo) =>
        buildQuery(false).range(pageFrom, pageTo),
      );
      const companyIdSet = new Set(companyIds);
      const upperTerm = safe.toUpperCase();
      const allRows: Pallet[] = data.map((row) => ({
        ...row,
        company_name: row.company_id
          ? names.get(row.company_id) ?? null
          : null,
      }));
      const filtered = allRows.filter((row) => {
        const locationMatch = row.location_code.toUpperCase().includes(upperTerm);
        const companyMatch =
          (row.company_name !== null &&
            normalizeArabic(row.company_name).includes(normalized)) ||
          (row.company_id !== null && companyIdSet.has(row.company_id));
        const itemsMatch = getPalletItems(row).some(
          (item) =>
            normalizeArabic(item.item_name).includes(normalized) ||
            normalizeArabic(item.batch_code ?? "").includes(normalized),
        );
        const legacyMatch =
          normalizeArabic(row.item_name).includes(normalized) ||
          normalizeArabic(row.batch_code ?? "").includes(normalized) ||
          normalizeArabic(row.search_text ?? "").includes(normalized);
        return locationMatch || companyMatch || itemsMatch || legacyMatch;
      });
      const total = filtered.length;
      const pageCount = Math.max(1, Math.ceil(total / pageSize));
      const safePage = Math.min(page, pageCount);
      const pageFrom = (safePage - 1) * pageSize;
      return {
        rows: filtered.slice(pageFrom, pageFrom + pageSize),
        total,
        page: safePage,
        pageSize,
        pageCount,
      };
    }

    const { data, error, count } = await buildQuery(true).range(from, to);
    if (error) {
      console.warn("listPallets query error:", error);
      return { rows: [], total: 0, page: 1, pageSize, pageCount: 1 };
    }

    const rows: Pallet[] = (data ?? []).map((row) => ({
      ...row,
      company_name: row.company_id ? names.get(row.company_id) ?? null : null,
    }));

    const total = count ?? 0;
    const pageCount = Math.max(1, Math.ceil(total / pageSize));
    if (total > 0 && page > pageCount) {
      return listPallets({ ...filters, page: pageCount, pageSize });
    }
    return {
      rows,
      total,
      page,
      pageSize,
      pageCount,
    };
  } catch (err) {
    console.warn("listPallets error:", err);
    return { rows: [], total: 0, page: 1, pageSize: filters.pageSize ?? PAGE_SIZE, pageCount: 1 };
  }
}

export async function listAllPallets(client?: DbClient): Promise<Pallet[]> {
  try {
    const supabase = client ?? (await getPalletsClient());
    const data = await fetchAllRows((from, to) =>
      supabase
        .from("pallets")
        .select("*")
        .order("row_code", { ascending: true })
        .order("position_number", { ascending: true })
        .order("level_number", { ascending: true })
        .range(from, to),
    );

    const names = await companyNamesById(supabase);
    return data.map((row) => ({
      ...row,
      company_name: row.company_id ? names.get(row.company_id) ?? null : null,
    }));
  } catch {
    return [];
  }
}

export async function getPalletByLocation(
  location: string,
): Promise<Pallet | null> {
  try {
    const supabase = await getPalletsClient();
    const { data, error } = await supabase
      .from("pallets")
      .select("*")
      .eq("location_code", location)
      .maybeSingle();

    if (error || !data) return null;

    const names = await companyNamesById(supabase);
    return {
      ...data,
      company_name: data.company_id ? names.get(data.company_id) ?? null : null,
    };
  } catch {
    return null;
  }
}

export async function getExpiringPallets(limit = 8): Promise<Pallet[]> {
  try {
    const supabase = await getPalletsClient();
    const today = todayISO();
    const { data, error } = await supabase
      .from("pallets")
      .select("*")
      .not("expiry_date", "is", null)
      .lte("expiry_date", addDays(today, 30))
      .order("expiry_date", { ascending: true })
      .limit(limit);

    if (error) return [];
    const names = await companyNamesById(supabase);
    return (data ?? []).map((row) => ({
      ...row,
      company_name: row.company_id ? names.get(row.company_id) ?? null : null,
    }));
  } catch {
    return [];
  }
}

export async function getPalletIndexForWarnings(): Promise<
  {
    id: string;
    location_code: string;
    company_id: string | null;
    item_name: string;
    batch_code: string | null;
    quantity: number | null;
    status: PalletStatus;
  }[]
> {
  try {
    const supabase = await getPalletsClient();
    return await fetchAllRows((from, to) =>
      supabase
        .from("pallets")
        .select(
          "id, location_code, company_id, item_name, batch_code, quantity, status",
        )
        .order("location_code", { ascending: true })
        .range(from, to),
    );
  } catch {
    return [];
  }
}
