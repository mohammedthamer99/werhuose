import { createHash } from "node:crypto";
import { getPalletItems } from "./pallet-items.ts";
import { normalizeArabic } from "./utils.ts";
import type { Pallet } from "../types/domain.ts";

export type ParsedInvoiceLine = {
  material_name: string;
  batch_code: string;
  quantity: number;
  source_invoice_number?: string | null;
  note?: string | null;
};

export type GroupedInvoiceMaterial = {
  key: string;
  material_name: string;
  batch_code: string;
  invoice_quantity: number;
  row_count: number;
  source_files: string[];
};

export type BatchInventoryLocation = {
  pallet_id: string;
  location_code: string;
  item_name: string;
  batch_code: string;
  quantity: number | null;
  status: string;
};

export type BatchInventoryResult = {
  material_name: string;
  batch_code: string;
  inventory_quantity: number;
  locations: BatchInventoryLocation[];
};

function asNumber(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function normalizeBatchCode(value: unknown): string {
  return String(value ?? "").trim().replace(/\s+/g, " ");
}

export function normalizeMaterialName(value: unknown): string {
  const raw = String(value ?? "").trim().replace(/\s+/g, " ");
  return normalizeArabic(raw);
}

function cleanText(value: string): string {
  return value
    .replace(/\u0000/g, " ")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function decodePdfTextEscapes(input: string): string {
  return input
    .replace(/\\([nrtbf()\\])/g, (_, c: string) => {
      switch (c) {
        case "n": return "\n";
        case "r": return "\r";
        case "t": return "\t";
        case "b": return "\b";
        case "f": return "\f";
        default: return c;
      }
    })
    .replace(/\\([0-7]{1,3})/g, (_, oct: string) => {
      const code = Number.parseInt(oct, 8);
      return Number.isFinite(code) ? String.fromCharCode(code) : "";
    });
}

export function extractTextFromPdfBytes(bytes: Uint8Array): string {
  const latin = Buffer.from(bytes).toString("latin1");
  const parts: string[] = [];

  const paren = /\(((?:\\.|[^\\()])*)\)\s*(Tj|'|")/g;
  for (const m of latin.matchAll(paren)) {
    const text = decodePdfTextEscapes(m[1] ?? "").trim();
    if (text) parts.push(text);
  }

  const tjArray = /\[([\s\S]*?)\]\s*TJ/g;
  for (const m of latin.matchAll(tjArray)) {
    const chunk = m[1] ?? "";
    let line = "";
    for (const sm of chunk.matchAll(/\(((?:\\.|[^\\()])*)\)/g)) {
      line += decodePdfTextEscapes(sm[1] ?? "");
    }
    const cleaned = line.trim();
    if (cleaned) parts.push(cleaned);
  }

  if (parts.length === 0) {
    const runs = latin.match(/[\x20-\x7E\u0600-\u06FF]{4,}/g) ?? [];
    for (const run of runs) {
      const cleaned = run.replace(/\s+/g, " ").trim();
      if (cleaned && !/^(obj|endobj|stream|xref|startxref|\/[A-Za-z])/.test(cleaned)) {
        parts.push(cleaned);
      }
    }
  }

  return cleanText(parts.join("\n"));
}

function parseQuantity(raw: string): number | null {
  const normalized = raw
    .replace(/[٬,]/g, "")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[^\d.\-]/g, "")
    .trim();
  if (!normalized) return null;
  const n = Number(normalized);
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

function detectInvoiceNumber(text: string): string | null {
  const m = text.match(/(?:invoice\s*(?:no|number|#)?|فاتورة\s*(?:رقم)?|رقم\s*الفاتورة)\s*[:#\-]?\s*([A-Za-z0-9\-\/._]+)/i);
  return m?.[1]?.trim() || null;
}

export function parseInvoiceText(text: string, sourceFileName?: string | null): ParsedInvoiceLine[] {
  const cleaned = cleanText(text);
  if (!cleaned) return [];
  const invoiceNo = detectInvoiceNumber(cleaned);
  const lines = cleaned.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const out: ParsedInvoiceLine[] = [];

  for (const line of lines) {
    const delim = line.includes("\t") ? "\t" : (line.includes(";") ? ";" : (line.includes(",") ? "," : null));
    if (delim) {
      const cols = line.split(delim).map((c) => c.trim()).filter((c, i, a) => !(c === "" && i === a.length - 1));
      if (cols.length >= 3) {
        const qty = parseQuantity(cols[cols.length - 1] ?? "");
        const batch = normalizeBatchCode(cols[cols.length - 2] ?? "");
        const material = cols.slice(0, -2).join(" ").trim();
        if (material && batch && qty !== null) {
          out.push({ material_name: material, batch_code: batch, quantity: qty, source_invoice_number: invoiceNo, note: sourceFileName ?? null });
          continue;
        }
      }
    }

    const labeled = line.match(/(?:material|item|مادة|الصنف|اسم المادة)\s*[:\-]\s*(.+?)\s+(?:batch|lot|baj|باج|رقم الباج)\s*[:\-]\s*([A-Za-z0-9\-\/._]+)\s+(?:qty|quantity|الكمية|كمية)\s*[:\-]\s*([0-9٠-٩,٬.]+)/i);
    if (labeled) {
      const qty = parseQuantity(labeled[3] ?? "");
      const batch = normalizeBatchCode(labeled[2] ?? "");
      const material = (labeled[1] ?? "").trim();
      if (material && batch && qty !== null) {
        out.push({ material_name: material, batch_code: batch, quantity: qty, source_invoice_number: invoiceNo, note: sourceFileName ?? null });
        continue;
      }
    }

    const generic = line.match(/^(.+?)\s+([A-Za-z0-9][A-Za-z0-9\-\/._]{1,})\s+([0-9٠-٩][0-9٠-٩,٬.]*)$/);
    if (generic) {
      const material = (generic[1] ?? "").trim();
      const batch = normalizeBatchCode(generic[2] ?? "");
      const qty = parseQuantity(generic[3] ?? "");
      const looksLikeHeader = /^(material|item|batch|lot|qty|quantity|المادة|الباج|الكمية)$/i.test(material);
      if (!looksLikeHeader && material.length >= 2 && batch && qty !== null && /[A-Za-z\u0600-\u06FF]/.test(material)) {
        out.push({ material_name: material, batch_code: batch, quantity: qty, source_invoice_number: invoiceNo, note: sourceFileName ?? null });
      }
    }
  }

  const seen = new Set<string>();
  return out.filter((row) => {
    const k = `${normalizeMaterialName(row.material_name)}|${row.batch_code}|${row.quantity}|${row.source_invoice_number ?? ""}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

type GroupRow = { material_name: string; material_name_normalized: string; batch_code: string; quantity: number; source_file_name?: string | null };

export function groupInvoiceRows(rows: GroupRow[]): GroupedInvoiceMaterial[] {
  const map = new Map<string, GroupedInvoiceMaterial & { files: Set<string> }>();
  for (const row of rows) {
    const material = row.material_name.trim();
    const batch = normalizeBatchCode(row.batch_code);
    if (!material || !batch) continue;
    const normalizedMaterial = normalizeMaterialName(row.material_name_normalized || material);
    const key = `${normalizedMaterial}||${normalizeArabic(batch)}`;
    const existing = map.get(key);
    const qty = asNumber(row.quantity);
    if (existing) {
      existing.invoice_quantity += qty;
      existing.row_count += 1;
      if (row.source_file_name) existing.files.add(row.source_file_name);
      if (material.length > existing.material_name.length) existing.material_name = material;
      continue;
    }
    map.set(key, {
      key,
      material_name: material,
      batch_code: batch,
      invoice_quantity: qty,
      row_count: 1,
      source_files: [],
      files: new Set(row.source_file_name ? [row.source_file_name] : []),
    });
  }
  return Array.from(map.values())
    .map((r) => ({ key: r.key, material_name: r.material_name, batch_code: r.batch_code, invoice_quantity: r.invoice_quantity, row_count: r.row_count, source_files: Array.from(r.files.values()) }))
    .sort((a, b) => a.material_name.localeCompare(b.material_name, "ar") || a.batch_code.localeCompare(b.batch_code, "en"));
}

export function groupInventoryByBatch(pallets: Pallet[], batchCode: string): BatchInventoryResult[] {
  const batch = normalizeBatchCode(batchCode);
  if (!batch) return [];
  const batchNorm = normalizeArabic(batch);
  const map = new Map<string, BatchInventoryResult>();

  for (const pallet of pallets) {
    const items = getPalletItems(pallet);
    for (const item of items) {
      const itemBatch = normalizeBatchCode(item.batch_code);
      if (!itemBatch) continue;
      if (normalizeArabic(itemBatch) !== batchNorm) continue;
      const materialName = (item.item_name || pallet.item_name || "").trim();
      const materialNorm = normalizeMaterialName(materialName) || materialName.toLowerCase();
      const key = `${materialNorm}||${batchNorm}`;
      const loc: BatchInventoryLocation = {
        pallet_id: pallet.id,
        location_code: pallet.location_code,
        item_name: materialName,
        batch_code: itemBatch,
        quantity: item.quantity ?? null,
        status: pallet.status,
      };
      const existing = map.get(key);
      if (existing) {
        if (!existing.locations.some((l) => l.pallet_id === loc.pallet_id && l.item_name === loc.item_name && l.batch_code === loc.batch_code)) {
          existing.locations.push(loc);
          existing.inventory_quantity += asNumber(loc.quantity);
        }
        continue;
      }
      map.set(key, {
        material_name: materialName,
        batch_code: itemBatch,
        inventory_quantity: asNumber(loc.quantity),
        locations: [loc],
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => a.material_name.localeCompare(b.material_name, "ar"));
}
