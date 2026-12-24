import type { SupabaseClient } from "@supabase/supabase-js";
import { PAGE_SIZE } from "@/lib/constants";
import { createAdminClient } from "@/lib/supabase/admin";
import { getServiceRoleKey } from "@/lib/supabase/env";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import { normalizeArabic, todayISO } from "@/lib/utils";
import type { Database } from "@/types/database.types";
import type { Paginated, Piece } from "@/types/domain";
import {
  companyNamesById,
  findCompanyIdsBySearch,
} from "./companies.service";

type DbClient = SupabaseClient<Database>;

async function getPiecesClient() {
  return getServiceRoleKey() ? createAdminClient() : createClient();
}

export type PieceFilters = {
  q?: string;
  companyId?: string | "all";
  page?: number;
  pageSize?: number;
};

export async function listPieces(
  filters: PieceFilters = {},
): Promise<Paginated<Piece>> {
  try {
    const supabase = await getPiecesClient();
    const page = Math.max(1, filters.page ?? 1);
    const pageSize = filters.pageSize ?? PAGE_SIZE;
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    let query = supabase.from("pieces").select("*", { count: "exact" });

    const rawTerm = (filters.q ?? "").trim();
    if (rawTerm) {
      const safe = rawTerm.replace(/[%,()"'\\]/g, " ").trim().slice(0, 60);
      const normalized = normalizeArabic(safe);
      const conditions = [
        `search_text.ilike.%${normalized}%`,
        `storage_location.ilike.%${safe}%`,
      ];
      const companyIds = await findCompanyIdsBySearch(supabase, safe);
      if (companyIds.length > 0) {
        conditions.push(`company_id.in.(${companyIds.join(",")})`);
      }
      query = query.or(conditions.join(","));
    }

    if (filters.companyId && filters.companyId !== "all") {
      query = query.eq("company_id", filters.companyId);
    }

    const { data, error, count } = await query
      .order("updated_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to);

    if (error) {
      return { rows: [], total: 0, page: 1, pageSize, pageCount: 1 };
    }
    const names = await companyNamesById(supabase);
    const rows: Piece[] = (data ?? []).map((row) => ({
      ...row,
      company_name: row.company_id ? names.get(row.company_id) ?? null : null,
    }));

    const total = count ?? 0;
    const pageCount = Math.max(1, Math.ceil(total / pageSize));
    if (total > 0 && page > pageCount) {
      return listPieces({ ...filters, page: pageCount, pageSize });
    }
    return {
      rows,
      total,
      page,
      pageSize,
      pageCount,
    };
  } catch {
    return { rows: [], total: 0, page: 1, pageSize: filters.pageSize ?? PAGE_SIZE, pageCount: 1 };
  }
}

export async function listAllPieces(client?: DbClient): Promise<Piece[]> {
  try {
    const supabase = client ?? (await getPiecesClient());
    const data = await fetchAllRows((from, to) =>
      supabase
        .from("pieces")
        .select("*")
        .order("item_name", { ascending: true })
        .order("id", { ascending: true })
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

export async function findPalletMatches(input: {
  itemName: string;
  batchCode?: string | null;
  companyName?: string | null;
}) {
  try {
    const supabase = await getPiecesClient();
    const batch = (input.batchCode ?? "").trim();
    const item = (input.itemName ?? "").trim();
    if (!batch && !item) return [];

    let query = supabase
      .from("pallets")
      .select(
        "id, location_code, item_name, batch_code, quantity, status, company_id",
      )
      .limit(20);

    if (batch) {
      query = query.ilike("batch_code", batch);
    } else {
      query = query.ilike("item_name", item);
    }

    if (input.companyName?.trim()) {
      const { data: company } = await supabase
        .from("companies")
        .select("id")
        .ilike("name", input.companyName.trim())
        .limit(1)
        .maybeSingle();
      if (company) query = query.eq("company_id", company.id);
    }

    const { data, error } = await query;
    if (error) return [];
    return data ?? [];
  } catch {
    return [];
  }
}
