import { createAdminClient } from "@/lib/supabase/admin";
import { getServiceRoleKey } from "@/lib/supabase/env";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import type {
  StickerEmployeeRow,
  StickerProductionRecordRow,
} from "@/types/database.types";

export type StickerEmployee = StickerEmployeeRow;

export type StickerProductionRecord = StickerProductionRecordRow & {
  employee_name: string | null;
};

export type StickerRecordFilters = {
  date?: string;
  dateFrom?: string;
  dateTo?: string;
  employeeId?: string;
  material?: string;
  batch?: string;
  limit?: number;
};

async function getStickersClient() {
  return getServiceRoleKey() ? createAdminClient() : createClient();
}

function cleanTerm(value: string): string {
  return value.trim().replace(/[%,()"'\\]/g, " ").replace(/\s+/g, " ").slice(0, 100);
}

export async function listStickerEmployees(
  includeInactive = false,
): Promise<StickerEmployee[]> {
  try {
    const supabase = await getStickersClient();
    return await fetchAllRows((from, to) => {
      let query = supabase
        .from("sticker_employees")
        .select("*")
        .order("full_name", { ascending: true })
        .order("id", { ascending: true });
      if (!includeInactive) {
        query = query.eq("is_active", true);
      }
      return query.range(from, to);
    });
  } catch {
    return [];
  }
}

export async function listStickerMaterialSuggestions(): Promise<string[]> {
  try {
    const supabase = await getStickersClient();
    const [palletRows, pieceRows] = await Promise.all([
      fetchAllRows((from, to) =>
        supabase
          .from("pallets")
          .select("item_name")
          .order("id", { ascending: true })
          .range(from, to),
      ),
      fetchAllRows((from, to) =>
        supabase
          .from("pieces")
          .select("item_name")
          .order("id", { ascending: true })
          .range(from, to),
      ),
    ]);
    const names = new Set<string>();
    for (const row of [...palletRows, ...pieceRows]) {
      const name = (row.item_name ?? "").trim();
      if (name) names.add(name);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b, "ar"));
  } catch {
    return [];
  }
}

export async function listStickerProductionRecords(
  filters: StickerRecordFilters = {},
  knownEmployees?: Pick<StickerEmployee, "id" | "full_name">[],
): Promise<StickerProductionRecord[]> {
  try {
    const supabase = await getStickersClient();
    const limit = Math.min(Math.max(filters.limit ?? 500, 1), 2000);

    const baseQuery = () => {
      let query = supabase
        .from("sticker_production_records")
        .select("*")
        .order("production_date", { ascending: false })
        .order("created_at", { ascending: false })
        .order("id", { ascending: false });

      if (filters.date) query = query.eq("production_date", filters.date);
      if (filters.dateFrom) query = query.gte("production_date", filters.dateFrom);
      if (filters.dateTo) query = query.lte("production_date", filters.dateTo);
      if (filters.employeeId) query = query.eq("employee_id", filters.employeeId);

      const material = cleanTerm(filters.material ?? "");
      if (material) query = query.ilike("material_name", `%${material}%`);

      const batch = cleanTerm(filters.batch ?? "");
      if (batch) query = query.ilike("batch_code", `%${batch}%`);

      return query;
    };

    const [records, employees] = await Promise.all([
      fetchAllRows((from, to) => baseQuery().range(from, to), limit),
      knownEmployees
        ? Promise.resolve(knownEmployees)
        : fetchAllRows((from, to) =>
            supabase
              .from("sticker_employees")
              .select("id, full_name")
              .order("full_name", { ascending: true })
              .order("id", { ascending: true })
              .range(from, to),
          ),
    ]);

    const employeeMap = new Map(
      employees.map((row) => [row.id, row.full_name]),
    );

    return records.map((row) => ({
      ...row,
      employee_name: employeeMap.get(row.employee_id) ?? null,
    }));
  } catch {
    return [];
  }
}
