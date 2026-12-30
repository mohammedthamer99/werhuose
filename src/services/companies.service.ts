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

async function loadCompaniesUsage(supabase: DbClient): Promise<CompaniesOverview> {
  const [companiesRows, palletsRows, piecesRows] = await Promise.all([
    fetchAllRows((from, to) =>
      supabase
        .from("companies")
        .select("id, name, created_at, updated_at")
        .order("name", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    ),
    fetchAllRows((from, to) =>
      supabase
        .from("pallets")
        .select("company_id, quantity")
        .order("id", { ascending: true })
        .range(from, to),
    ),
    fetchAllRows((from, to) =>
      supabase
        .from("pieces")
        .select("company_id, quantity")
        .order("id", { ascending: true })
        .range(from, to),
    ),
  ]);

  const usage = new Map<
    string,
    {
      pallets: number;
      pieces: number;
      palletsQuantity: number;
      piecesQuantity: number;
    }
  >();

  let unassignedPallets = 0;
  let unassignedPieces = 0;
  let totalPalletsQuantity = 0;
  let totalPiecesQuantity = 0;

  for (const row of palletsRows) {
    const quantity = Number(row.quantity ?? 0);
    totalPalletsQuantity += quantity;
    if (!row.company_id) {
      unassignedPallets += 1;
      continue;
    }
    const current = usage.get(row.company_id) ?? {
      pallets: 0,
      pieces: 0,
      palletsQuantity: 0,
      piecesQuantity: 0,
    };
    current.pallets += 1;
    current.palletsQuantity += quantity;
    usage.set(row.company_id, current);
  }

  for (const row of piecesRows) {
    const quantity = Number(row.quantity ?? 0);
    totalPiecesQuantity += quantity;
    if (!row.company_id) {
      unassignedPieces += 1;
      continue;
    }
    const current = usage.get(row.company_id) ?? {
      pallets: 0,
      pieces: 0,
      palletsQuantity: 0,
      piecesQuantity: 0,
    };
    current.pieces += 1;
    current.piecesQuantity += quantity;
    usage.set(row.company_id, current);
  }

  const rows: CompanyUsage[] = companiesRows.map((company) => {
    const counts = usage.get(company.id) ?? {
      pallets: 0,
      pieces: 0,
      palletsQuantity: 0,
      piecesQuantity: 0,
    };
    return {
      ...company,
      pallets_count: counts.pallets,
      pieces_count: counts.pieces,
      materials_count: counts.pallets + counts.pieces,
      pallets_quantity: counts.palletsQuantity,
      pieces_quantity: counts.piecesQuantity,
      total_quantity: counts.palletsQuantity + counts.piecesQuantity,
    };
  });

  return {
    rows,
    totals: {
      companies: rows.length,
      pallets: palletsRows.length,
      pieces: piecesRows.length,
      pallets_quantity: totalPalletsQuantity,
      pieces_quantity: totalPiecesQuantity,
      total_quantity: totalPalletsQuantity + totalPiecesQuantity,
      unassigned_pallets: unassignedPallets,
      unassigned_pieces: unassignedPieces,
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
