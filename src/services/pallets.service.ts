import type { SupabaseClient } from "@supabase/supabase-js";
import { PAGE_SIZE } from "@/lib/constants";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { getPalletItems } from "@/lib/pallet-items";
import { normalizeArabic, todayISO } from "@/lib/utils";
import type { Database } from "@/types/database.types";
import type { Company, Pallet, PalletStatus } from "@/types/domain";
import type { Paginated } from "@/types/domain";
import {
  companyNamesById,
  companyNamesByIds,
  listCompanies,
} from "./companies.service";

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

export type PalletsPageData = {
  result: Paginated<Pallet>;
  companies: Company[];
};

type CompanyNamesInput =
  | Map<string, string>
  | Promise<Map<string, string>>
  | null;

async function getPalletsClient() {
  return createAdminClient();
}

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00`);
  value.setDate(value.getDate() + days);
  return value.toISOString().slice(0, 10);
}

export async function listPallets(
  filters: PalletFilters = {},
): Promise<Paginated<Pallet>> {
  const { result } = await listPalletsWithCompanies(filters);
  return result;
}

export async function listPalletsWithCompanies(
  filters: PalletFilters = {},
): Promise<PalletsPageData> {
  const pageSize = filters.pageSize ?? PAGE_SIZE;
  const supabase = await getPalletsClient();
  const page = Math.max(1, filters.page ?? 1);
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const rawTerm = (filters.q ?? "").trim();
  const safe = rawTerm.replace(/[%,()"'\\]/g, " ").trim().slice(0, 60);
  const normalized = normalizeArabic(safe);
  const companiesPromise = listCompanies(supabase);

  const buildQuery = () => {
    let query = supabase.from("pallets").select("*", { count: "exact" });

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

  if (rawTerm) {
    const [data, companies] = await Promise.all([
      fetchAllRows((pageFrom, pageTo) =>
        buildQuery().range(pageFrom, pageTo),
      ),
      companiesPromise,
    ]);
    const names = new Map(
      companies.map((company) => [company.id, company.name]),
    );
    const upperTerm = safe.toUpperCase();
    const allRows: Pallet[] = data.map((row) => ({
      ...row,
      company_name: row.company_id
        ? names.get(row.company_id) ?? null
        : null,
    }));
    const filtered = allRows.filter((row) => {
      if (!safe || !normalized) return false;
      const locationMatch = row.location_code.toUpperCase().includes(upperTerm);
      const companyMatch =
        row.company_name !== null &&
        normalizeArabic(row.company_name).includes(normalized);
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
      result: {
        rows: filtered.slice(pageFrom, pageFrom + pageSize),
        total,
        page: safePage,
        pageSize,
        pageCount,
      },
      companies,
    };
  }

  const [response, companies] = await Promise.all([
    buildQuery().range(from, to),
    companiesPromise,
  ]);
  const { data, error, count } = response;
  if (error) throw error;

  const names = new Map(
    companies.map((company) => [company.id, company.name]),
  );
  const total = count ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  let safePage = page;
  let dataRows = data ?? [];
  if (total > 0 && page > pageCount) {
    safePage = pageCount;
    const clampedFrom = (safePage - 1) * pageSize;
    const clamped = await buildQuery().range(
      clampedFrom,
      clampedFrom + pageSize - 1,
    );
    if (clamped.error) throw clamped.error;
    dataRows = clamped.data ?? [];
  }

  const rows: Pallet[] = dataRows.map((row) => ({
    ...row,
    company_name: row.company_id ? names.get(row.company_id) ?? null : null,
  }));

  return {
    result: { rows, total, page: safePage, pageSize, pageCount },
    companies,
  };
}

function fetchAllPalletRows(supabase: DbClient) {
  return fetchAllRows((from, to) =>
    supabase
      .from("pallets")
      .select("*")
      .order("row_code", { ascending: true })
      .order("position_number", { ascending: true })
      .order("level_number", { ascending: true })
      .range(from, to),
  );
}

async function loadAllPallets(
  supabase: DbClient,
  companyNames?: CompanyNamesInput,
): Promise<Pallet[]> {
  const rowsPromise = fetchAllPalletRows(supabase);
  const namesPromise: Promise<Map<string, string>> =
    companyNames === null
      ? Promise.resolve(new Map<string, string>())
      : Promise.resolve(companyNames ?? companyNamesById(supabase));
  const [data, names] = await Promise.all([rowsPromise, namesPromise]);
  return data.map((row) => ({
    ...row,
    company_name: row.company_id ? names.get(row.company_id) ?? null : null,
  }));
}

export async function listAllPallets(
  client?: DbClient,
  companyNames?: CompanyNamesInput,
): Promise<Pallet[]> {
  const supabase = client ?? (await getPalletsClient());
  return loadAllPallets(supabase, companyNames);
}

export async function listAllPalletsWithCompanies(): Promise<{
  pallets: Pallet[];
  companies: Company[];
}> {
  const supabase = await getPalletsClient();
  const rowsPromise = fetchAllPalletRows(supabase);
  const companiesPromise = listCompanies(supabase);
  const [data, companies] = await Promise.all([rowsPromise, companiesPromise]);
  const names = new Map(
    companies.map((company) => [company.id, company.name]),
  );
  return {
    pallets: data.map((row) => ({
      ...row,
      company_name: row.company_id ? names.get(row.company_id) ?? null : null,
    })),
    companies,
  };
}

export async function getPalletByLocation(
  location: string,
): Promise<Pallet | null> {
  const supabase = await getPalletsClient();
  const { data, error } = await supabase
    .from("pallets")
    .select("*")
    .eq("location_code", location)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  const names = await companyNamesByIds(supabase, [data.company_id]);
  return {
    ...data,
    company_name: data.company_id ? names.get(data.company_id) ?? null : null,
  };
}

export async function getExpiringPallets(limit = 8): Promise<Pallet[]> {
  const supabase = await getPalletsClient();
  const today = todayISO();
  const { data, error } = await supabase
    .from("pallets")
    .select("*")
    .not("expiry_date", "is", null)
    .lte("expiry_date", addDays(today, 30))
    .order("expiry_date", { ascending: true })
    .limit(limit);

  if (error) throw error;
  if (!data || data.length === 0) return [];
  const names = await companyNamesByIds(
    supabase,
    data.map((row) => row.company_id),
  );
  return data.map((row) => ({
    ...row,
    company_name: row.company_id ? names.get(row.company_id) ?? null : null,
  }));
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
  const supabase = await getPalletsClient();
  return fetchAllRows((from, to) =>
    supabase
      .from("pallets")
      .select(
        "id, location_code, company_id, item_name, batch_code, quantity, status",
      )
      .order("location_code", { ascending: true })
      .range(from, to),
  );
}
