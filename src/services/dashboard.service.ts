import { warehouseData } from "@/lib/api/warehouse";
import type { DashboardStats } from "@/types/domain";

export async function getDashboardStats(): Promise<DashboardStats> {
  return warehouseData<DashboardStats>("/api/dashboard/stats/");
}
