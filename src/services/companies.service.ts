import { createClient } from "@/lib/supabase/server";
import type { Company } from "@/types/domain";

type DbClient = Awaited<ReturnType<typeof createClient>>;

export async function listCompanies(): Promise<Company[]> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("companies")
      .select("id, name, created_at, updated_at")
      .order("name", { ascending: true });

    if (error) return [];
    return data ?? [];
  } catch {
    return [];
  }
}

export type CompanyUsage = Company & {
  pallets_count: number;
  pieces_count: number;
  materials_count: number;
  total_quantity: number;
};

export async function listCompaniesWithUsage(): Promise<CompanyUsage[]> {
  try {
    const supabase = await createClient();
    const [companiesResult, palletsResult, piecesResult] = await Promise.all([
      supabase
        .from("companies")
        .select("id, name, created_at, updated_at")
        .order("name", { ascending: true }),
      supabase.from("pallets").select("company_id, quantity"),
      supabase.from("pieces").select("company_id, quantity"),
    ]);

    const usage = new Map<
      string,
      { pallets: number; pieces: number; quantity: number }
    >();

    for (const row of palletsResult.data ?? []) {
      if (!row.company_id) continue;
      const current = usage.get(row.company_id) ?? {
        pallets: 0,
        pieces: 0,
        quantity: 0,
      };
      current.pallets += 1;
      current.quantity += Number(row.quantity ?? 0);
      usage.set(row.company_id, current);
    }

    for (const row of piecesResult.data ?? []) {
      if (!row.company_id) continue;
      const current = usage.get(row.company_id) ?? {
        pallets: 0,
        pieces: 0,
        quantity: 0,
      };
      current.pieces += 1;
      current.quantity += Number(row.quantity ?? 0);
      usage.set(row.company_id, current);
    }

    return (companiesResult.data ?? []).map((company) => {
      const counts = usage.get(company.id) ?? {
        pallets: 0,
        pieces: 0,
        quantity: 0,
      };
      return {
        ...company,
        pallets_count: counts.pallets,
        pieces_count: counts.pieces,
        materials_count: counts.pallets + counts.pieces,
        total_quantity: counts.quantity,
      };
    });
  } catch {
    return [];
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

export async function companyNamesById(): Promise<Map<string, string>> {
  const companies = await listCompanies();
  return new Map(companies.map((company) => [company.id, company.name]));
}
