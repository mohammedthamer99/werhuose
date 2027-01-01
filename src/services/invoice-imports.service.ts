import { fetchAllRows } from "../lib/supabase/fetch-all.ts";
import {
  groupInventoryByBatch,
  groupInvoiceRows,
  normalizeBatchCode,
  normalizeMaterialName,
} from "../lib/invoice-imports-core.ts";
import { normalizeArabic } from "../lib/utils.ts";
import type { Pallet } from "../types/domain.ts";
export {
  extractTextFromPdfBytes,
  groupInventoryByBatch,
  groupInvoiceRows,
  normalizeBatchCode,
  normalizeMaterialName,
  parseInvoiceText,
  sha256Hex,
} from "../lib/invoice-imports-core.ts";
export type {
  BatchInventoryLocation,
  BatchInventoryResult,
  GroupedInvoiceMaterial,
  ParsedInvoiceLine,
} from "../lib/invoice-imports-core.ts";

// New tables are added by migration 20261231000500_invoice_imports.sql; generated DB types may lag.
type LooseQuery = {
  select: (cols: string) => LooseQuery;
  order: (col: string, opts: { ascending: boolean }) => LooseQuery & Promise<{ data: unknown[] | null; error: { message?: string } | null }>;
  limit: (n: number) => Promise<{ data: unknown[] | null; error: { message?: string } | null }> & LooseQuery;
  eq: (col: string, val: string) => LooseQuery & Promise<{ data: unknown[] | null; error: { message?: string } | null }>;
  in: (col: string, vals: string[]) => LooseQuery & Promise<{ data: unknown[] | null; error: { message?: string } | null }>;
  maybeSingle: () => Promise<{ data: Record<string, unknown> | null; error: { message?: string } | null }>;
  range: (from: number, to: number) => Promise<{ data: unknown[] | null; error: { message?: string } | null }>;
  ilike: (col: string, val: string) => LooseQuery;
};
type AnySupabase = { from: (table: string) => LooseQuery };

export type InvoiceImportStatus = "pending_review" | "approved" | "rejected";

export type InvoiceImportRow = {
  id: string;
  import_id: string;
  line_no: number;
  material_name: string;
  material_name_normalized: string;
  batch_code: string;
  quantity: number;
  source_invoice_number: string | null;
  source_file_name: string | null;
  note: string | null;
  created_at: string;
};

export type InvoiceImport = {
  id: string;
  file_name: string;
  file_hash: string;
  file_size: number;
  mime_type: string | null;
  invoice_number: string | null;
  status: InvoiceImportStatus;
  extraction_method: string | null;
  extraction_warning: string | null;
  uploaded_by_name: string;
  approved_by_name: string | null;
  created_at: string;
  reviewed_at: string | null;
  approved_at: string | null;
  row_count: number;
  rows?: InvoiceImportRow[];
};

async function getDb(): Promise<AnySupabase> {
  const { createAdminClient } = await import("../lib/supabase/admin.ts");
  return (await createAdminClient()) as unknown as AnySupabase;
}

export async function listInvoiceImports(limit = 30): Promise<InvoiceImport[]> {
  const supabase = await getDb();
  const { data, error } = await supabase
    .from("invoice_imports")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;

  const imports = (data ?? []) as unknown as Omit<InvoiceImport, "row_count">[];
  const ids = imports.map((r) => r.id);
  if (ids.length === 0) return [];

  const { data: rows, error: rowsError } = await supabase
    .from("invoice_import_rows")
    .select("id, import_id")
    .in("import_id", ids);
  if (rowsError) throw rowsError;
  const counts = new Map<string, number>();
  for (const row of (rows ?? []) as Array<{ import_id: string }>) {
    counts.set(row.import_id, (counts.get(row.import_id) ?? 0) + 1);
  }
  return imports.map((imp) => ({ ...imp, row_count: counts.get(imp.id) ?? 0 }));
}

export async function getInvoiceImportWithRows(id: string): Promise<InvoiceImport | null> {
  const supabase = await getDb();
  const { data, error } = await supabase
    .from("invoice_imports")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const { data: rows, error: rowsError } = await supabase
    .from("invoice_import_rows")
    .select("*")
    .eq("import_id", id)
    .order("line_no", { ascending: true })
    .order("created_at", { ascending: true });
  if (rowsError) throw rowsError;
  const rowList = (rows ?? []) as unknown as InvoiceImportRow[];
  return { ...(data as unknown as Omit<InvoiceImport, "row_count">), row_count: rowList.length, rows: rowList };
}

export type GroupedInvoiceMaterialWithLocations = import("../lib/invoice-imports-core.ts").GroupedInvoiceMaterial & {
  storage_locations: string[];
  inventory_quantity: number;
};

export async function getApprovedGroupedMaterials(): Promise<import("../lib/invoice-imports-core.ts").GroupedInvoiceMaterial[]> {
  const supabase = await getDb();
  const { data: imports, error: importsError } = await supabase
    .from("invoice_imports")
    .select("id")
    .eq("status", "approved");
  if (importsError) throw importsError;
  const ids = ((imports ?? []) as Array<{ id: string }>).map((r) => r.id);
  if (ids.length === 0) return [];

  const rows = await fetchAllRows((from, to) => {
    const q = supabase
      .from("invoice_import_rows")
      .select("material_name, material_name_normalized, batch_code, quantity, source_file_name")
      .in("import_id", ids)
      .order("id", { ascending: true }) as unknown as { range: (f: number, t: number) => Promise<{ data: unknown[] | null; error: { message?: string } | null }> };
    return q.range(from, to);
  });
  return groupInvoiceRows(rows as unknown as Array<Pick<InvoiceImportRow, "material_name" | "material_name_normalized" | "batch_code" | "quantity" | "source_file_name">>);
}

export async function getApprovedGroupedMaterialsWithLocations(): Promise<GroupedInvoiceMaterialWithLocations[]> {
  const grouped = await getApprovedGroupedMaterials();
  if (grouped.length === 0) return [];
  // resolve inventory locations per batch (deduped by batch to limit queries)
  const byBatch = new Map<string, { storage_locations: string[]; inventory_quantity: number }>();
  const uniqueBatches = Array.from(new Set(grouped.map((g) => g.batch_code.trim()).filter(Boolean)));
  for (const batch of uniqueBatches) {
    const inv = await findInventoryByBatch(batch);
    const locations = Array.from(new Set(inv.flatMap((r) => r.locations.map((l) => l.location_code))));
    const inventoryQty = inv.reduce((s, r) => s + (Number(r.inventory_quantity) || 0), 0);
    byBatch.set(batch.trim().toLowerCase(), { storage_locations: locations, inventory_quantity: inventoryQty });
  }
  return grouped.map((g) => {
    const found = byBatch.get(g.batch_code.trim().toLowerCase());
    return {
      ...g,
      storage_locations: found?.storage_locations ?? [],
      inventory_quantity: found?.inventory_quantity ?? 0,
    };
  });
}

export async function deleteInvoiceImport(id: string): Promise<void> {
  const supabase = await getDb();
  const { error: rowsError } = await (supabase.from("invoice_import_rows") as unknown as { delete: () => { eq: (k:string,v:string)=>Promise<{error:{message?:string}|null}> } }).delete().eq("import_id", id);
  if (rowsError) throw rowsError;
  const { error } = await (supabase.from("invoice_imports") as unknown as { delete: () => { eq: (k:string,v:string)=>Promise<{error:{message?:string}|null}> } }).delete().eq("id", id);
  if (error) throw error;
}

export async function findInventoryByBatch(batchCode: string): Promise<import("../lib/invoice-imports-core.ts").BatchInventoryResult[]> {
  const batch = normalizeBatchCode(batchCode);
  if (!batch) return [];
  const supabase = await getDb();
  const raw = batch.replace(/[%,()"'\\]/g, " ").trim().slice(0, 60);
  let query: LooseQuery = supabase.from("pallets").select("id, location_code, item_name, batch_code, quantity, status, metadata").order("location_code", { ascending: true }) as unknown as LooseQuery;
  if (raw) query = query.ilike("batch_code", `%${raw}%`) as unknown as LooseQuery;
  const { data, error } = await (query.limit(1000) as unknown as Promise<{ data: unknown[] | null; error: { message?: string } | null }>);
  if (error) throw error;
  return groupInventoryByBatch((data ?? []) as unknown as Pallet[], batch);
}
