import type { SupabaseClient } from "@supabase/supabase-js";
import { PAGE_SIZE } from "@/lib/constants";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { normalizeArabic } from "@/lib/utils";
import type { Database } from "@/types/database.types";
import type { ActivityLog, Paginated } from "@/types/domain";
import {
  companyNamesByIds,
  findCompanyIdsBySearch,
} from "./companies.service";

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
  const supabase = client ?? (await createAdminClient());
  const companyIds = rows
    .map((row) => row.company_id)
    .filter((id): id is string => Boolean(id));
  const userIds = [
    ...new Set(rows.map((row) => row.user_id).filter(Boolean)),
  ] as string[];

  const [companyMap, profileMap] = await Promise.all([
    companyNamesByIds(supabase, companyIds),
    (async () => {
      const names = new Map<string, string>();
      if (userIds.length === 0) return names;
      const chunkSize = 100;
      const chunks: string[][] = [];
      for (let index = 0; index < userIds.length; index += chunkSize) {
        chunks.push(userIds.slice(index, index + chunkSize));
      }
      const responses = await Promise.all(
        chunks.map((chunk) =>
          supabase.from("profile_directory").select("id, full_name").in("id", chunk),
        ),
      );
      for (const response of responses) {
        if (response.error) throw response.error;
        for (const profile of response.data ?? []) {
          names.set(profile.id, profile.full_name);
        }
      }
      return names;
    })(),
  ]);

  return rows.map((row) => {
    const metadata = (row.metadata && typeof row.metadata === "object"
      ? row.metadata
      : {}) as Record<string, unknown>;
    return {
      ...row,
      metadata,
      company_name: row.company_id ? companyMap.get(row.company_id) ?? null : null,
      user_name: row.user_id
        ? profileMap.get(row.user_id) ?? null
        : typeof metadata.actor_name === "string"
          ? metadata.actor_name
          : null,
    };
  });
}

export async function listActivityLogs(
  filters: ActivityFilters = {},
): Promise<Paginated<ActivityLog>> {
  const supabase = await createAdminClient();
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = filters.pageSize ?? PAGE_SIZE;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let query = supabase.from("activity_logs").select("*", { count: "exact" });

  const rawTerm = (filters.q ?? "").trim();
  if (rawTerm) {
    const safe = rawTerm.replace(/[%,()"'\\]/g, " ").trim().slice(0, 60);
    const normalized = normalizeArabic(safe);
    if (!safe || !normalized) {
      return { rows: [], total: 0, page: 1, pageSize, pageCount: 1 };
    }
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

  if (error) throw error;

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
}

export async function getRecentActivity(limit = 7): Promise<ActivityLog[]> {
  const supabase = await createAdminClient();
  const { data, error } = await supabase
    .from("activity_logs")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw error;
  return attachNames(data ?? [], supabase);
}

export async function listAllActivityForExport(
  filters: ActivityFilters = {},
  client?: DbClient,
): Promise<ActivityLog[]> {
  const supabase = client ?? (await createAdminClient());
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
}
