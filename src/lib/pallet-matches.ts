import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRows } from "./supabase/fetch-all.ts";
import { normalizeArabic } from "./utils.ts";
import type { Database } from "@/types/database.types";
import type { PalletStatus } from "@/types/domain";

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

type PalletMatchRow = Omit<PalletMatch, "company_name">;

type CompanyNameRow = {
  id: string;
  name: string;
};

const MAX_MATCHES = 5;
const PALLET_MATCH_COLUMNS =
  "id, location_code, item_name, batch_code, quantity, status, company_id" as const;

function safeSearchTerm(value: string): string {
  return value.replace(/[%,()"'\\]/g, " ").trim().slice(0, 60);
}

function resolveCompanyIds(
  companies: CompanyNameRow[],
  companyName: string,
  companyNorm: string,
): string[] {
  const exactName = companyName.toLowerCase();
  const exact = companies.filter(
    (company) => company.name.trim().toLowerCase() === exactName,
  );
  if (exact.length === 1) return [exact[0].id];
  if (exact.length > 1) return [];

  const normalized = companies.filter(
    (company) => normalizeArabic(company.name) === companyNorm,
  );
  return normalized.length === 1 ? [normalized[0].id] : [];
}

async function loadCompanyDirectory(
  supabase: SupabaseClient<Database>,
): Promise<CompanyNameRow[]> {
  let pageError: unknown = null;
  const companies = await fetchAllRows<CompanyNameRow>((from, to) =>
    Promise.resolve(
      supabase
        .from("companies")
        .select("id, name")
        .order("id", { ascending: true })
        .range(from, to),
    ).then((response) => {
      pageError = response.error ?? null;
      return response;
    }),
  );
  if (pageError) throw pageError;
  return companies;
}

async function loadCompanyNames(
  supabase: SupabaseClient<Database>,
  ids: string[],
): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await supabase
    .from("companies")
    .select("id, name")
    .in("id", ids);
  if (error) throw error;
  return new Map((data ?? []).map((company) => [company.id, company.name]));
}

export async function findPalletMatchesWithClient(
  supabase: SupabaseClient<Database>,
  input: {
    itemName: string;
    batchCode?: string | null;
    companyName?: string | null;
  },
): Promise<PalletMatch[]> {
  try {
    const batch = (input.batchCode ?? "").trim();
    const item = (input.itemName ?? "").trim();
    const companyName = (input.companyName ?? "").trim();
    if (!batch && !item) return [];

    const term = batch || item;
    const rawSafe = safeSearchTerm(term);
    const normalized = normalizeArabic(rawSafe);
    if (!rawSafe || !normalized) return [];

    const batchNorm = normalizeArabic(batch);
    const itemNorm = normalizeArabic(item);
    const companyNorm = normalizeArabic(companyName);
    if (companyName && !companyNorm) return [];

    let companyIds: string[] | null = null;
    let directory: CompanyNameRow[] = [];
    if (companyName) {
      directory = await loadCompanyDirectory(supabase);
      companyIds = resolveCompanyIds(directory, companyName, companyNorm);
      if (companyIds.length === 0) return [];
    }

    const buildQuery = () => {
      let query = supabase
        .from("pallets")
        .select(PALLET_MATCH_COLUMNS);

      if (companyIds) {
        query = query.in("company_id", companyIds);
      }

      if (batch) {
        query = query.or(
          `search_text.ilike.%${normalized}%,batch_code.ilike.%${rawSafe}%`,
        );
      } else {
        query = query.or(
          `search_text.ilike.%${normalized}%,item_name.ilike.%${rawSafe}%`,
        );
      }

      return query
        .order("location_code", { ascending: true })
        .order("id", { ascending: true });
    };

    let pageError: unknown = null;
    const rows = await fetchAllRows<PalletMatchRow>((from, to) =>
      Promise.resolve(buildQuery().range(from, to)).then((response) => {
        pageError = response.error ?? null;
        return response;
      }),
    );
    if (pageError) throw pageError;

    const matched = rows
      .filter((row) => {
        if (companyIds) {
          if (!row.company_id || !companyIds.includes(row.company_id)) {
            return false;
          }
        }
        if (batch) {
          return normalizeArabic(row.batch_code) === batchNorm;
        }
        return Boolean(item) && normalizeArabic(row.item_name) === itemNorm;
      })
      .slice(0, MAX_MATCHES);

    if (matched.length === 0) return [];

    const names = companyName
      ? new Map(directory.map((company) => [company.id, company.name]))
      : await loadCompanyNames(
          supabase,
          Array.from(
            new Set(
              matched
                .map((row) => row.company_id)
                .filter((id): id is string => Boolean(id)),
            ),
          ),
        );

    return matched.map((row) => ({
      ...row,
      company_name: row.company_id ? names.get(row.company_id) ?? null : null,
    }));
  } catch {
    return [];
  }
}
