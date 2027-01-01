import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { getPalletItems } from "@/lib/pallet-items";
import { normalizeArabic } from "@/lib/utils";
import type { Company } from "@/types/domain";
import { listCompanies } from "./companies.service";

export type MaterialTotalRow = {
  key: string;
  item_name: string;
  batch_code: string;
  pallet_quantity: number;
  pallet_rows: number;
  piece_quantity: number;
  piece_rows: number;
  total_quantity: number;
};

export type MaterialTotalsResult = {
  rows: MaterialTotalRow[];
  totals: {
    materials: number;
    pallet_quantity: number;
    piece_quantity: number;
    total_quantity: number;
  };
  companies: Company[];
};

export type MaterialTotalsFilters = {
  q?: string;
  companyId?: string | "all";
};

type Acc = {
  key: string;
  item_name: string;
  batch_code: string;
  pallet_quantity: number;
  pallet_rows: number;
  piece_quantity: number;
  piece_rows: number;
};

function add(
  map: Map<string, Acc>,
  rawName: string | null | undefined,
  rawBatch: string | null | undefined,
  quantity: number | null | undefined,
  source: "pallet" | "piece",
) {
  const name = (rawName ?? "").trim();
  if (!name) return;
  const batch = (rawBatch ?? "").trim();
  const qty = Number(quantity ?? 0);
  const safeQty = Number.isFinite(qty) ? qty : 0;
  // Group by material + batch (depends on batch).
  const nameKey = normalizeArabic(name) || name.toLowerCase();
  const batchKey = normalizeArabic(batch) || batch.toLowerCase();
  const key = `${nameKey}||${batchKey}`;
  const existing = map.get(key);
  if (existing) {
    if (source === "pallet") {
      existing.pallet_quantity += safeQty;
      existing.pallet_rows += 1;
    } else {
      existing.piece_quantity += safeQty;
      existing.piece_rows += 1;
    }
    if (name.length > existing.item_name.length) existing.item_name = name;
    if (batch && (!existing.batch_code || batch.length > existing.batch_code.length)) {
      existing.batch_code = batch;
    }
    return;
  }
  map.set(key, {
    key,
    item_name: name,
    batch_code: batch,
    pallet_quantity: source === "pallet" ? safeQty : 0,
    pallet_rows: source === "pallet" ? 1 : 0,
    piece_quantity: source === "piece" ? safeQty : 0,
    piece_rows: source === "piece" ? 1 : 0,
  });
}

export async function getMaterialTotals(
  filters: MaterialTotalsFilters = {},
): Promise<MaterialTotalsResult> {
  const supabase = await createAdminClient();
  const q = normalizeArabic((filters.q ?? "").trim());
  const companyId = filters.companyId && filters.companyId !== "all" ? filters.companyId : null;

  const [pallets, pieces, companies] = await Promise.all([
    fetchAllRows((from, to) => {
      let query = supabase
        .from("pallets")
        .select("item_name, batch_code, quantity, carton_packing, expiry_date, has_sticker, metadata, company_id")
        .order("id", { ascending: true });
      if (companyId) query = query.eq("company_id", companyId);
      return query.range(from, to);
    }),
    fetchAllRows((from, to) => {
      let query = supabase
        .from("pieces")
        .select("item_name, batch_code, quantity, company_id")
        .order("id", { ascending: true });
      if (companyId) query = query.eq("company_id", companyId);
      return query.range(from, to);
    }),
    listCompanies(supabase),
  ]);

  const map = new Map<string, Acc>();
  for (const pallet of pallets) {
    const items = getPalletItems(pallet);
    for (const item of items) add(map, item.item_name, item.batch_code, item.quantity, "pallet");
  }
  for (const piece of pieces) {
    add(map, piece.item_name, piece.batch_code, piece.quantity, "piece");
  }

  let rows: MaterialTotalRow[] = Array.from(map.values()).map((row) => ({
    ...row,
    total_quantity: row.pallet_quantity + row.piece_quantity,
  }));

  if (q) {
    rows = rows.filter((row) => {
      const hay = `${normalizeArabic(row.item_name)} ${normalizeArabic(row.batch_code)}`;
      return hay.includes(q);
    });
  }

  rows.sort((a, b) => {
    const batchCmp = a.batch_code.localeCompare(b.batch_code, "en", { numeric: true, sensitivity: "base" });
    if (batchCmp !== 0) return batchCmp;
    const nameCmp = a.item_name.localeCompare(b.item_name, "ar");
    if (nameCmp !== 0) return nameCmp;
    return b.total_quantity - a.total_quantity;
  });

  const totals = rows.reduce(
    (acc, row) => {
      acc.materials += 1;
      acc.pallet_quantity += row.pallet_quantity;
      acc.piece_quantity += row.piece_quantity;
      acc.total_quantity += row.total_quantity;
      return acc;
    },
    { materials: 0, pallet_quantity: 0, piece_quantity: 0, total_quantity: 0 },
  );

  return { rows, totals, companies };
}
