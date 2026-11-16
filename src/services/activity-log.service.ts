import { PAGE_SIZE } from "@/lib/constants";
import { createClient } from "@/lib/supabase/server";
import { normalizeArabic } from "@/lib/utils";
import type { ActivityLog, Paginated } from "@/types/domain";
import { findCompanyIdsBySearch } from "./companies.service";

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
): Promise<ActivityLog[]> {
  const supabase = await createClient();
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
      ? supabase.from("profiles").select("id, full_name").in("id", userIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const companyNames = new Map(
    (companies.data ?? []).map((row) => [row.id, row.name]),
  );
  const userNames = new Map(
    (profiles.data ?? []).map((row) => [row.id, row.full_name]),
  );

  return rows.map((row) => ({
    ...row,
    action_type: row.action_type,
    company_name: row.company_id
      ? companyNames.get(row.company_id) ?? null
      : null,
    user_name: row.user_id ? userNames.get(row.user_id) ?? null : null,
    metadata:
      row.metadata && typeof row.metadata === "object"
        ? (row.metadata as Record<string, unknown>)
        : {},
  }));
}

export async function listActivityLogs(
  filters: ActivityFilters = {},
): Promise<Paginated<ActivityLog>> {
  const supabase = await createClient();
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = filters.pageSize ?? PAGE_SIZE;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let query = supabase
    .from("activity_logs")
    .select("*", { count: "exact" });

  const rawTerm = (filters.q ?? "").trim();
  if (rawTerm) {
    const safe = rawTerm.replace(/[%,()"'\\]/g, " ").trim().slice(0, 60);
    const normalized = normalizeArabic(safe);
    const conditions = [
      `item_name.ilike.%${safe}%`,
      `batch_code.ilike.%${safe}%`,
      `source_location.ilike.%${safe}%`,
      `destination_location.ilike.%${safe}%`,
    ];
    if (normalized !== safe) {
      conditions.push(`item_name.ilike.%${normalized}%`);
    }
    const companyIds = await findCompanyIdsBySearch(supabase, safe);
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
    query = query.gte("created_at", `${filters.dateFrom}T00:00:00`);
  }
  if (filters.dateTo) {
    query = query.lte("created_at", `${filters.dateTo}T23:59:59.999`);
  }

  const { data, error, count } = await query
    .order("created_at", { ascending: false })
    .range(from, to);

  if (error) throw error;

  const rows = await attachNames(data ?? []);
  const total = count ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  if (total > 0 && page > pageCount) {
    return listActivityLogs({ ...filters, page: pageCount, pageSize });
  }
  return {
    rows,
    total,
    page,
    pageSize,
    pageCount,
  };
}

export async function getRecentActivity(limit = 6): Promise<ActivityLog[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("activity_logs")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw error;
  return attachNames(data ?? []);
}

export async function listAllActivityForExport(
  filters: ActivityFilters = {},
): Promise<ActivityLog[]> {
  const supabase = await createClient();
  let query = supabase.from("activity_logs").select("*");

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
    query = query.gte("created_at", `${filters.dateFrom}T00:00:00`);
  }
  if (filters.dateTo) {
    query = query.lte("created_at", `${filters.dateTo}T23:59:59.999`);
  }

  const { data, error } = await query
    .order("created_at", { ascending: false })
    .limit(10000);

  if (error) throw error;
  return attachNames(data ?? []);
}
