import { buildQuery, warehouseData } from "@/lib/api/warehouse";
import { PAGE_SIZE } from "@/lib/constants";
import type { ActivityLog, Paginated } from "@/types/domain";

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

function filterParams(filters: ActivityFilters) {
  return {
    q: filters.q?.trim() || undefined,
    action: filters.action && filters.action !== "all" ? filters.action : undefined,
    user: filters.userId && filters.userId !== "all" ? filters.userId : undefined,
    company:
      filters.companyId && filters.companyId !== "all"
        ? filters.companyId
        : undefined,
    date_from: filters.dateFrom || undefined,
    date_to: filters.dateTo || undefined,
  };
}

export async function listActivityLogs(
  filters: ActivityFilters = {},
): Promise<Paginated<ActivityLog>> {
  const query = buildQuery({
    ...filterParams(filters),
    page: filters.page ?? 1,
    page_size: filters.pageSize ?? PAGE_SIZE,
  });

  return warehouseData<Paginated<ActivityLog>>(`/api/activity-logs/${query}`);
}

export async function getRecentActivity(limit = 6): Promise<ActivityLog[]> {
  return warehouseData<ActivityLog[]>(
    `/api/activity-logs/recent/${buildQuery({ limit })}`,
  );
}

export async function listAllActivityForExport(
  filters: ActivityFilters = {},
): Promise<ActivityLog[]> {
  const query = buildQuery(filterParams(filters));
  return warehouseData<ActivityLog[]>(`/api/activity-logs/all/${query}`);
}
