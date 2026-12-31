import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { getServiceRoleKey } from "@/lib/supabase/env";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database.types";
import type { Company } from "@/types/domain";

type DbClient = SupabaseClient<Database>;

async function getCompaniesClient() {
  return getServiceRoleKey() ? createAdminClient() : createClient();
}

export async function listCompanies(adminClient?: DbClient): Promise<Company[]> {
  try {
    const supabase = adminClient ?? (await getCompaniesClient());
    const companies = await fetchAllRows((from, to) =>
      supabase
        .from("companies")
        .select("id, name, created_at, updated_at")
        .order("name", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    );
    return companies;
  } catch {
    return [];
  }
}

export type CompanyUsage = Company & {
  pallets_count: number;
  pieces_count: number;
  materials_count: number;
  pallets_quantity: number;
  pieces_quantity: number;
  total_quantity: number;
};

export type CompaniesTotals = {
  companies: number;
  pallets: number;
  pieces: number;
  pallets_quantity: number;
  pieces_quantity: number;
  total_quantity: number;
  unassigned_pallets: number;
  unassigned_pieces: number;
};

export type CompaniesOverview = {
  rows: CompanyUsage[];
  totals: CompaniesTotals;
};

const EMPTY_TOTALS: CompaniesTotals = {
  companies: 0,
  pallets: 0,
  pieces: 0,
  pallets_quantity: 0,
  pieces_quantity: 0,
  total_quantity: 0,
  unassigned_pallets: 0,
  unassigned_pieces: 0,
};

function toNumber(value: unknown): number {
  const numberValue = Number(value ?? 0);
  return Number.isFinite(numberValue) ? numberValue : 0;
}

async function loadCompaniesUsage(supabase: DbClient): Promise<CompaniesOverview> {
  const { data, error } = await supabase.rpc("get_companies_usage");
  if (error || !data) {
    throw new Error(error?.message ?? "تعذر تحميل استخدام الشركات");
  }

  const result = data as unknown as {
    rows?: Array<{
      id: string;
      name: string;
      created_at: string;
      updated_at: string;
      pallets_count?: number;
      pieces_count?: number;
      materials_count?: number;
      pallets_quantity?: number;
      pieces_quantity?: number;
      total_quantity?: number;
    }>;
    totals?: Partial<CompaniesTotals>;
  };

  const rows: CompanyUsage[] = (result.rows ?? []).map((company) => {
    const palletsCount = toNumber(company.pallets_count);
    const piecesCount = toNumber(company.pieces_count);
    const palletsQuantity = toNumber(company.pallets_quantity);
    const piecesQuantity = toNumber(company.pieces_quantity);

    return {
      id: company.id,
      name: company.name,
      created_at: company.created_at,
      updated_at: company.updated_at,
      pallets_count: palletsCount,
      pieces_count: piecesCount,
      materials_count: toNumber(company.materials_count ?? palletsCount + piecesCount),
      pallets_quantity: palletsQuantity,
      pieces_quantity: piecesQuantity,
      total_quantity: toNumber(company.total_quantity ?? palletsQuantity + piecesQuantity),
    };
  });

  const totals = result.totals;
  return {
    rows,
    totals: {
      companies: toNumber(totals?.companies ?? rows.length),
      pallets: toNumber(totals?.pallets),
      pieces: toNumber(totals?.pieces),
      pallets_quantity: toNumber(totals?.pallets_quantity),
      pieces_quantity: toNumber(totals?.pieces_quantity),
      total_quantity: toNumber(totals?.total_quantity),
      unassigned_pallets: toNumber(totals?.unassigned_pallets),
      unassigned_pieces: toNumber(totals?.unassigned_pieces),
    },
  };
}

export async function listCompaniesWithUsage(
  adminClient?: DbClient,
): Promise<CompanyUsage[]> {
  try {
    const supabase = adminClient ?? (await getCompaniesClient());
    const { rows } = await loadCompaniesUsage(supabase);
    return rows;
  } catch {
    return [];
  }
}

export async function getCompaniesOverview(
  adminClient?: DbClient,
): Promise<CompaniesOverview> {
  try {
    const supabase = adminClient ?? (await getCompaniesClient());
    const overview = await loadCompaniesUsage(supabase);
    return {
      rows: [...overview.rows].sort(
        (a, b) =>
          b.pallets_count - a.pallets_count ||
          a.name.localeCompare(b.name, "ar"),
      ),
      totals: overview.totals,
    };
  } catch {
    return { rows: [], totals: EMPTY_TOTALS };
  }
}

export async function resolveCompanyId(
  supabase: DbClient,
  name: string | null | undefined,
): Promise<string | null> {
  const clean = (name ?? "").trim();
  if (!clean) return null;

  try {
    const { data: existing } = await supabase
      .from("companies")
      .select("id")
      .ilike("name", clean)
      .limit(1)
      .maybeSingle();

    if (existing) return existing.id;

    const { data: inserted, error: insertError } = await supabase
      .from("companies")
      .insert({ name: clean })
      .select("id")
      .single();

    if (insertError) {
      if (insertError.code === "23505") {
        const { data: again } = await supabase
          .from("companies")
          .select("id")
          .ilike("name", clean)
          .limit(1)
          .maybeSingle();
        return again?.id ?? null;
      }
      return null;
    }

    return inserted?.id ?? null;
  } catch {
    return null;
  }
}

export async function findCompanyIdsBySearch(
  supabase: DbClient,
  term: string,
): Promise<string[]> {
  const clean = term.trim();
  if (!clean) return [];
  try {
    const { data, error } = await supabase
      .from("companies")
      .select("id")
      .ilike("name", `%${clean}%`)
      .limit(30);
    if (error) return [];
    return (data ?? []).map((row) => row.id);
  } catch {
    return [];
  }
}

export async function companyNamesById(
  client?: DbClient,
): Promise<Map<string, string>> {
  const companies = await listCompanies(client);
  return new Map(companies.map((company) => [company.id, company.name]));
}

export async function companyNamesByIds(
  client: DbClient,
  ids: Iterable<string | null | undefined>,
): Promise<Map<string, string>> {
  const unique = Array.from(
    new Set(Array.from(ids).filter((id): id is string => Boolean(id))),
  );
  if (unique.length === 0) return new Map();

  try {
    const chunkSize = 100;
    const chunks: string[][] = [];
    for (let index = 0; index < unique.length; index += chunkSize) {
      chunks.push(unique.slice(index, index + chunkSize));
    }
    const responses = await Promise.all(
      chunks.map((chunk) =>
        client.from("companies").select("id, name").in("id", chunk),
      ),
    );
    const names = new Map<string, string>();
    for (const response of responses) {
      if (response.error) continue;
      for (const row of response.data ?? []) {
        names.set(row.id, row.name);
      }
    }
    return names;
  } catch {
    return new Map();
  }
}
