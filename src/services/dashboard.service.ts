import { createClient } from "@/lib/supabase/server";
import { DEFAULT_STATS, type DashboardStats } from "@/types/domain";

export async function getDashboardStats(): Promise<DashboardStats> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("dashboard_stats");
    if (error || !data) return DEFAULT_STATS;

    const result = data as unknown as Partial<DashboardStats>;
    return {
      occupied: Number(result.occupied ?? 0),
      empty: Number(result.empty ?? 0),
      pallets_count: Number(result.pallets_count ?? 0),
      materials_count: Number(result.materials_count ?? 0),
      pieces_count: Number(result.pieces_count ?? 0),
      pallets_quantity: Number(result.pallets_quantity ?? 0),
      pieces_quantity: Number(result.pieces_quantity ?? 0),
      total_quantity: Number(result.total_quantity ?? 0),
      hold_count: Number(result.hold_count ?? 0),
      ret_count: Number(result.ret_count ?? 0),
      expiring_count: Number(result.expiring_count ?? 0),
      expired_count: Number(result.expired_count ?? 0),
    };
  } catch {
    return DEFAULT_STATS;
  }
}
