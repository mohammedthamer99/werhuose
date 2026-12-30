import type { SupabaseClient } from "@supabase/supabase-js";
import { PAGE_SIZE } from "@/lib/constants";
import { createAdminClient } from "@/lib/supabase/admin";
import { getServiceRoleKey } from "@/lib/supabase/env";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import { normalizeArabic, todayISO } from "@/lib/utils";
import type { Database } from "@/types/database.types";
import type {
  Company,
  Paginated,
  PalletStatus,
  Piece,
} from "@/types/domain";
import {
  companyNamesById,
  companyNamesByIds,
  findCompanyIdsBySearch,
  listCompanies,
} from "./companies.service";

type DbClient = SupabaseClient<Database>;

type CompanyNamesInput =
  | Map<string, string>
  | Promise<Map<string, string>>
  | null;

async function getPiecesClient() {
  return getServiceRoleKey() ? createAdminClient() : createClient();
}

export type PieceFilters = {
  q?: string;
  companyId?: string | "all";
  page?: number;
  pageSize?: number;
};

export type PiecesPageData = {
  result: Paginated<Piece>;
  companies: Company[];
};

export type PalletMatch = {
  id: string;
  location_code: string;
  item_name: string;
  batch_code: string | null;
  quantity: number | null;
  status: PalletStatus;
  company_id: string | null;
  company_name: string | null;
};

export async function listPieces(
  filters: PieceFilters = {},
): Promise<Paginated<Piece>> {
  const { result } = await listPiecesWithCompanies(filters);
  return result;
}

export async function listPiecesWithCompanies(
  filters: PieceFilters = {},
): Promise<PiecesPageData> {
  const pageSize = filters.pageSize ?? PAGE_SIZE;
  try {
    const supabase = await getPiecesClient();
    const page = Math.max(1, filters.page ?? 1);
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    const rawTerm = (filters.q ?? "").trim();
    const safe = rawTerm.replace(/[%,()"'\\]/g, " ").trim().slice(0, 60);
    const normalized = normalizeArabic(safe);
    const companiesPromise = listCompanies(supabase);
    const companyIds = rawTerm
      ? await findCompanyIdsBySearch(supabase, safe)
      : [];

    const buildQuery = () => {
      let query = supabase.from("pieces").select("*", { count: "exact" });

      if (rawTerm) {
        const conditions = [
          `search_text.ilike.%${normalized}%`,
          `storage_location.ilike.%${safe}%`,
        ];
        if (companyIds.length > 0) {
          conditions.push(`company_id.in.(${companyIds.join(",")})`);
        }
        query = query.or(conditions.join(","));
      }

      if (filters.companyId && filters.companyId !== "all") {
        query = query.eq("company_id", filters.companyId);
      }

      return query
        .order("updated_at", { ascending: false })
        .order("id", { ascending: false });
    };

    const [response, companies] = await Promise.all([
      buildQuery().range(from, to),
      companiesPromise,
    ]);
    const { data, error, count } = response;

    if (error) {
      return {
        result: { rows: [], total: 0, page: 1, pageSize, pageCount: 1 },
        companies,
      };
    }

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
      if (!clamped.error) dataRows = clamped.data ?? [];
    }

    const rows: Piece[] = dataRows.map((row) => ({
      ...row,
      company_name: row.company_id ? names.get(row.company_id) ?? null : null,
    }));

    return {
      result: { rows, total, page: safePage, pageSize, pageCount },
      companies,
    };
  } catch {
    return {
      result: {
        rows: [],
        total: 0,
        page: 1,
        pageSize,
        pageCount: 1,
      },
      companies: [],
    };
  }
}

function fetchAllPieceRows(supabase: DbClient) {
  return fetchAllRows((from, to) =>
    supabase
      .from("pieces")
      .select("*")
      .order("item_name", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to),
  );
}

async function loadAllPieces(
  supabase: DbClient,
  companyNames?: CompanyNamesInput,
): Promise<Piece[]> {
  const rowsPromise = fetchAllPieceRows(supabase);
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

export async function listAllPieces(
  client?: DbClient,
  companyNames?: CompanyNamesInput,
): Promise<Piece[]> {
  try {
    const supabase = client ?? (await getPiecesClient());
    return await loadAllPieces(supabase, companyNames);
  } catch {
    return [];
  }
}

export async function getExpiringPieces(limit = 5): Promise<Piece[]> {
  try {
    const supabase = await getPiecesClient();
    const today = todayISO();
    const date = new Date(`${today}T00:00:00`);
    date.setDate(date.getDate() + 30);
    const limitDate = date.toISOString().slice(0, 10);

    const { data, error } = await supabase
      .from("pieces")
      .select("*")
      .not("expiry_date", "is", null)
      .lte("expiry_date", limitDate)
      .order("expiry_date", { ascending: true })
      .limit(limit);

    if (error || !data || data.length === 0) return [];
    const names = await companyNamesByIds(
      supabase,
      data.map((row) => row.company_id),
    );
    return data.map((row) => ({
      ...row,
      company_name: row.company_id ? names.get(row.company_id) ?? null : null,
    }));
  } catch {
    return [];
  }
}

export async function countPiecesForCompany(
  companyId: string,
): Promise<number> {
  try {
    const supabase = await getPiecesClient();
    const { count, error } = await supabase
      .from("pieces")
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId);
    if (error) return 0;
    return count ?? 0;
  } catch {
    return 0;
  }
}

export async function findPalletMatches(input: {
  itemName: string;
  batchCode?: string | null;
  companyName?: string | null;
}): Promise<PalletMatch[]> {
  try {
    const supabase = await getPiecesClient();
    const batch = (input.batchCode ?? "").trim();
    const item = (input.itemName ?? "").trim();
    const companyName = (input.companyName ?? "").trim();
    if (!batch && !item) return [];

    const term = batch || item;
    const rawSafe = term.replace(/[%,()"'\\]/g, " ").trim().slice(0, 60);
    const normalized = normalizeArabic(rawSafe);
    if (!rawSafe || !normalized) return [];

    const { data, error } = await supabase
      .from("pallets")
      .select(
        "id, location_code, item_name, batch_code, quantity, status, company_id",
      )
      .or(
        [
          `search_text.ilike.%${normalized}%`,
          `item_name.ilike.%${rawSafe}%`,
          `batch_code.ilike.%${rawSafe}%`,
        ].join(","),
      )
      .order("location_code", { ascending: true })
      .limit(500);

    if (error || !data || data.length === 0) return [];

    const names = await companyNamesByIds(
      supabase,
      data.map((row) => row.company_id),
    );
    const batchNorm = normalizeArabic(batch);
    const itemNorm = normalizeArabic(item);
    const companyNorm = normalizeArabic(companyName);

    return data
      .map((row) => ({
        ...row,
        company_name: row.company_id
          ? names.get(row.company_id) ?? null
          : null,
      }))
      .filter((row) => {
        if (batch) return normalizeArabic(row.batch_code) === batchNorm;
        if (!item || normalizeArabic(row.item_name) !== itemNorm) return false;
        if (!companyNorm) return true;
        return (
          !row.company_name ||
          normalizeArabic(row.company_name) === companyNorm
        );
      })
      .slice(0, 5);
  } catch {
    return [];
  }
}
