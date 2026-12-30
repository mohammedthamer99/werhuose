import type { SupabaseClient } from "@supabase/supabase-js";
import { PAGE_SIZE } from "@/lib/constants";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import { normalizeArabic } from "@/lib/utils";
import type { Database } from "@/types/database.types";
import type { ActivityLog, Paginated } from "@/types/domain";
import { findCompanyIdsBySearch } from "./companies.service";

type DbClient = SupabaseClient<Database>;

export type ActivityFilters = {
  q?: string;
  action?: string;
  userId?: string;
  companyId?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  pageSize?: number;
};

async function attachNames(
  rows: {
    id: string;
    action_type: string;
    item_name: string | null;
    company_id: string | null;
    batch_code: string | null;
    quantity: number | null;
    remaining_quantity: number | null;
    source_location: string | null;
    destination_location: string | null;
    user_id: string | null;
    metadata: unknown;
    legacy_key: string | null;
    created_at: string;
  }[],
  client?: DbClient,
): Promise<ActivityLog[]> {
  try {
    const supabase = client ?? (await createClient());
    const companyIds = [
      ...new Set(rows.map((row) => row.company_id).filter(Boolean)),
    ] as string[];
    const userIds = [
      ...new Set(rows.map((row) => row.user_id).filter(Boolean)),
    ] as string[];

    const [companies, profiles] = await Promise.all([
      companyIds.length > 0
        ? supabase.from("companies").select("id, name").in("id", companyIds)
        : Promise.resolve({ data: [], error: null }),
      userIds.length > 0
        ? supabase.from("profile_directory").select("id, full_name").in("id", userIds)
        : Promise.resolve({ data: [], error: null }),
    ]);

    const companyMap = new Map(
      (companies.data ?? []).map((c) => [c.id, c.name]),
    );
    const profileMap = new Map(
      (profiles.data ?? []).map((p) => [p.id, p.full_name]),
    );

    return rows.map((row) => ({
      ...row,
      metadata: (row.metadata && typeof row.metadata === "object"
        ? (row.metadata as Record<string, unknown>)
        : {}) as Record<string, unknown>,
      company_name: row.company_id ? companyMap.get(row.company_id) ?? null : null,
      user_name: row.user_id ? profileMap.get(row.user_id) ?? null : null,
    }));
  } catch {
    return rows.map((row) => ({
      ...row,
      metadata: {},
      company_name: null,
      user_name: null,
    }));
  }
}

export async function listActivityLogs(
  filters: ActivityFilters = {},
): Promise<Paginated<ActivityLog>> {
  try {
    const supabase = await createClient();
    const page = Math.max(1, filters.page ?? 1);
    const pageSize = filters.pageSize ?? PAGE_SIZE;
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    let query = supabase.from("activity_logs").select("*", { count: "exact" });

    const rawTerm = (filters.q ?? "").trim();
    if (rawTerm) {
      const safe = rawTerm.replace(/[%,()"'\\]/g, " ").trim().slice(0, 60);
      const normalized = normalizeArabic(safe);
      const conditions = [
        `item_name.ilike.%${safe}%`,
        `batch_code.ilike.%${safe}%`,
        `source_location.ilike.%${safe.toUpperCase()}%`,
        `destination_location.ilike.%${safe.toUpperCase()}%`,
      ];
      const companyIds = await findCompanyIdsBySearch(supabase, normalized);
      if (companyIds.length > 0) {
        conditions.push(`company_id.in.(${companyIds.join(",")})`);
      }
      query = query.or(conditions.join(","));
    }

    if (filters.action && filters.action !== "all") {
      query = query.eq("action_type", filters.action);
    }
    if (filters.userId && filters.userId !== "all") {
      query = query.eq("user_id", filters.userId);
    }
    if (filters.companyId && filters.companyId !== "all") {
      query = query.eq("company_id", filters.companyId);
    }
    if (filters.dateFrom) {
      query = query.gte("created_at", `${filters.dateFrom}T00:00:00Z`);
    }
    if (filters.dateTo) {
      query = query.lte("created_at", `${filters.dateTo}T23:59:59Z`);
    }

    const { data, error, count } = await query
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to);

    if (error) {
      return { rows: [], total: 0, page: 1, pageSize, pageCount: 1 };
    }

    const rows = await attachNames(data ?? [], supabase);
    const total = count ?? 0;
    const pageCount = Math.max(1, Math.ceil(total / pageSize));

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

export async function getRecentActivity(limit = 7): Promise<ActivityLog[]> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("activity_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);

    if (error) return [];
    return attachNames(data ?? [], supabase);
  } catch {
    return [];
  }
}

export async function listAllActivityForExport(
  filters: ActivityFilters = {},
  client?: DbClient,
): Promise<ActivityLog[]> {
  try {
    const supabase = client ?? (await createClient());
    const baseQuery = () => {
      let query = supabase.from("activity_logs").select("*");

      if (filters.action && filters.action !== "all") {
        query = query.eq("action_type", filters.action);
      }
      if (filters.companyId && filters.companyId !== "all") {
        query = query.eq("company_id", filters.companyId);
      }
      if (filters.dateFrom) {
        query = query.gte("created_at", `${filters.dateFrom}T00:00:00Z`);
      }
      if (filters.dateTo) {
        query = query.lte("created_at", `${filters.dateTo}T23:59:59Z`);
      }

      return query
        .order("created_at", { ascending: false })
        .order("id", { ascending: false });
    };

    const rows = await fetchAllRows((from, to) =>
      baseQuery().range(from, to),
    );

    return attachNames(rows, supabase);
  } catch {
    return [];
  }
}
