import { createHash } from "node:crypto";
import { getPalletItems } from "./pallet-items.ts";
import { normalizeArabic } from "./utils.ts";
import type { Pallet } from "../types/domain.ts";

export type ParsedInvoiceLine = {
  material_name: string;
  batch_code: string;
  quantity: number;
  package_size?: string | null;
  bonus_quantity?: number | null;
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

function decodePdfHexString(hex: string): string {
  const clean = hex.replace(/\s+/g, "");
  if (!clean) return "";
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 2) {
    const pair = clean.slice(i, i + 2);
    if (pair.length === 1) bytes.push(Number.parseInt(pair + "0", 16));
    else bytes.push(Number.parseInt(pair, 16));
  }
  if (bytes.length === 0) return "";
  // UTF-16BE BOM
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    const u16: number[] = [];
    for (let i = 2; i + 1 < bytes.length; i += 2) u16.push((bytes[i] << 8) | bytes[i + 1]);
    return String.fromCharCode(...u16);
  }
  // Heuristic: many zero high-bytes => UTF-16BE-ish
  const zeroHigh = bytes.filter((_, i) => i % 2 === 0 && bytes[i] === 0).length;
  if (bytes.length >= 4 && zeroHigh >= Math.floor(bytes.length / 4)) {
    let out = "";
    for (let i = 0; i + 1 < bytes.length; i += 2) {
      const code = (bytes[i] << 8) | bytes[i + 1];
      if (code === 0) continue;
      out += String.fromCharCode(code);
    }
    if (out.trim()) return out;
  }
  // Try UTF-8 first
  try {
    const utf8 = Buffer.from(bytes).toString("utf8");
    // if it contains replacement chars and latin1 would look printable, fallback
    const replacements = (utf8.match(/\uFFFD/g) ?? []).length;
    if (replacements === 0) return utf8;
    const latin = Buffer.from(bytes).toString("latin1");
    const latinPrintable = (latin.match(/[\x20-\x7E\u00A0-\u00FF]/g) ?? []).length;
    if (latinPrintable > replacements) return latin;
    return utf8;
  } catch {
    return Buffer.from(bytes).toString("latin1");
  }
}

function decodePdfLiteralString(input: string): string {
  // Handle UTF-16BE BOM inside literal strings: \xFE\xFF...
  if (input.startsWith("\\376\\377")) {
    const bytes: number[] = [];
    const rest = input.slice(8);
    const re = /\\([0-7]{1,3})|([\s\S])/g;
    for (const m of rest.matchAll(re)) {
      if (m[1]) bytes.push(Number.parseInt(m[1], 8));
      else bytes.push(m[2]!.charCodeAt(0));
    }
    let out = "";
    for (let i = 0; i + 1 < bytes.length; i += 2) out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    return out;
  }
  return decodePdfTextEscapes(input);
}

function extractStringsFromTjArray(chunk: string): string {
  let line = "";
  for (const sm of chunk.matchAll(/<([0-9A-Fa-f\s]+)>|\(((?:\\.|[^\\()])*)\)/g)) {
    if (sm[1] !== undefined) line += decodePdfHexString(sm[1]);
    else line += decodePdfLiteralString(sm[2] ?? "");
  }
  return line;
}

export function extractTextFromPdfBytes(bytes: Uint8Array): string {
  const latin = Buffer.from(bytes).toString("latin1");
  const parts: string[] = [];

  const paren = /(<[0-9A-Fa-f\s]+>|\((?:\\.|[^\\()])*\))\s*(Tj|'|")/g;
  for (const m of latin.matchAll(paren)) {
    const token = m[1] ?? "";
    const text = token.startsWith("<")
      ? decodePdfHexString(token.slice(1, -1)).trim()
      : decodePdfLiteralString(token.slice(1, -1)).trim();
    if (text) parts.push(text);
  }

  const tjArray = /\[([\s\S]*?)\]\s*TJ/g;
  for (const m of latin.matchAll(tjArray)) {
    const cleaned = extractStringsFromTjArray(m[1] ?? "").trim();
    if (cleaned) parts.push(cleaned);
  }

  if (parts.length === 0) {
    // Fallback: try to recover readable unicode/ASCII runs
    const utf8 = Buffer.from(bytes).toString("utf8");
    const source = ((utf8.match(/\uFFFD/g) ?? []).length < (latin.match(/[^\x20-\x7E\n\r\t]/g) ?? []).length) ? utf8 : latin;
    const runs = source.match(/[\x20-\x7E\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]{4,}/g) ?? [];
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
    .replace(/[٬,٬]/g, "")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[٫]/g, ".")
    .replace(/[^\d.\-]/g, "")
    .trim();
  if (!normalized) return null;
  const n = Number(normalized);
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

function parseOptionalNumber(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const t = String(raw).trim();
  if (!t || t === "-" || t === "—") return null;
  return parseQuantity(t);
}

function looksLikeBatchCode(value: string): boolean {
  const v = normalizeBatchCode(value);
  if (!v) return false;
  if (/^\d{1,4}[./-]\d{1,4}[./-]\d{2,4}$/.test(v)) return false; // date
  return /[A-Za-z0-9]/.test(v) && /(\d|[\/._-])/.test(v);
}

function looksLikeMaterialName(value: string): boolean {
  const v = value.trim();
  if (v.length < 2) return false;
  if (!/[A-Za-z\u0600-\u06FF0-9]/.test(v)) return false;
  if (/^(material|item|batch|lot|qty|quantity|package|pack|bonus|note|pcs|المادة|اسم المادة|الصنف|الباج|الكمية|الحزمة|حزمة|الباكج|البورنص|بونص|ملاحظة|الوحدة|رمزالمادة|وصفالمادة|سعرالوحدة|القيمة)$/i.test(normalizeHeaderToken(v))) return false;
  return true;
}

function normalizeHeaderToken(value: string): string {
  return normalizeArabic(value)
    .replace(/[^A-Z0-9\u0600-\u06FF]+/g, " ")
    .trim()
    .toLowerCase();
}

type ColumnIndexes = {
  material: number;
  batch: number;
  quantity: number;
  packageSize: number;
  bonus: number;
  invoice: number;
  note: number;
};

function detectColumnIndexes(headerCols: string[]): ColumnIndexes | null {
  const norm = headerCols.map(normalizeHeaderToken);
  const find = (preds: ((s: string) => boolean)[]) => norm.findIndex((s) => preds.some((p) => p(s)));
  const material = find([
    (s) => s.includes("اسم الماده") || s === "الماده" || s.includes("material") || s.includes("item") || s.includes("الصنف") || s.includes("الوصف") || s.includes("description"),
  ]);
  const batch = find([
    (s) => s.includes("باج") || s.includes("batch") || s.includes("lot"),
  ]);
  const quantity = find([
    (s) => s === "الكميه" || s.includes("quantity") || s === "qty" || s.includes("عدد"),
  ]);
  const packageSize = find([
    (s) => s.includes("حزمه") || s.includes("حزمة") || s.includes("باكج") || s.includes("عبوه") || s.includes("pack") || s.includes("package"),
  ]);
  const bonus = find([
    (s) => s.includes("بورنص") || s.includes("بونص") || s.includes("bonus") || s.includes("مجاني") || s.includes("هديه"),
  ]);
  const invoice = find([
    (s) => s.includes("فاتوره") || s.includes("invoice"),
  ]);
  const note = find([
    (s) => s.includes("ملاحظه") || s.includes("note") || s.includes("remark"),
  ]);
  if (material < 0 || batch < 0 || quantity < 0) return null;
  return { material, batch, quantity, packageSize, bonus, invoice, note };
}

function splitDelimitedLine(line: string, fallback: string | null): string[] | null {
  const delim = line.includes("\t") ? "\t" : (line.includes(";") ? ";" : (line.includes(",") ? "," : (line.includes("|") ? "|" : fallback)));
  if (!delim) return null;
  return line.split(delim).map((c) => c.trim());
}

function mergeNote(parts: Array<string | null | undefined>): string | null {
  const cleaned = parts.map((p) => (p ?? "").trim()).filter(Boolean);
  if (cleaned.length === 0) return null;
  return cleaned.join(" | ");
}

function maybeFixMojibake(value: string): string {
  const v = String(value ?? "");
  if (!v) return v;
  // Common mojibake markers when UTF-8 Arabic is decoded as latin1/cp1252
  if (!/[ÃÂØÙÛÐÑÕ]/.test(v)) return v;
  try {
    const repaired = Buffer.from(v, "latin1").toString("utf8");
    const badBefore = (v.match(/[ÃÂØÙÛÐÑÕ�]/g) ?? []).length;
    const badAfter = (repaired.match(/[ÃÂØÙÛÐÑÕ�]/g) ?? []).length;
    const arabicAfter = (repaired.match(/[\u0600-\u06FF]/g) ?? []).length;
    if (arabicAfter > 0 && badAfter <= badBefore) return repaired;
  } catch {
    // ignore
  }
  return v;
}

function cleanCell(value: string | null | undefined): string {
  return maybeFixMojibake(String(value ?? ""))
    .replace(/\u0000/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function detectInvoiceNumber(text: string): string | null {
  const patterns = [
    /(?:invoice\s*(?:no|number|#)?|فاتورة\s*(?:رقم)?|رقم\s*الفاتورة)\s*[:#\-]?\s*([A-Za-z0-9\-\/._]+)/i,
    /(?:رقمالفاتورة|رقمفاتورة)\s*[:#\-]?\s*([A-Za-z0-9\-\/._]+)/i,
    /\b([0-9]{5,})\b\s*(?:رقمالفاتورة|رقمفاتورة)/i,
    /(?:رقمالفاتورة|رقمفاتورة)\s*[:#\-]?\s*\b([0-9]{4,})\b/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    const v = m?.[1]?.trim();
    if (v) return v;
  }
  return null;
}

export function parseInvoiceText(text: string, sourceFileName?: string | null): ParsedInvoiceLine[] {
  const cleaned = cleanText(maybeFixMojibake(text));
  if (!cleaned) return [];
  const invoiceNo = detectInvoiceNumber(cleaned);
  const lines = cleaned.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const out: ParsedInvoiceLine[] = [];
  let headerIndexes: ColumnIndexes | null = null;
  let headerSeen = false;

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+/g, " ").trim();
    if (!line) continue;

    // Detect delimited rows (CSV/TSV/;/|)
    const delimited = splitDelimitedLine(rawLine, null);
    if (delimited && delimited.length >= 3) {
      const cols = delimited.map(cleanCell);
      const maybeHeader = detectColumnIndexes(cols);
      if (maybeHeader) {
        headerIndexes = maybeHeader;
        headerSeen = true;
        continue;
      }
      if (headerIndexes) {
        const material = cleanCell(cols[headerIndexes.material] ?? "");
        const batch = normalizeBatchCode(cleanCell(cols[headerIndexes.batch] ?? ""));
        const qty = parseQuantity(cleanCell(cols[headerIndexes.quantity] ?? ""));
        const packageSize = headerIndexes.packageSize >= 0 ? cleanCell(cols[headerIndexes.packageSize] ?? "") : "";
        const bonus = headerIndexes.bonus >= 0 ? parseOptionalNumber(cols[headerIndexes.bonus]) : null;
        const sourceInvoice = (headerIndexes.invoice >= 0 ? cleanCell(cols[headerIndexes.invoice] ?? "") : "") || invoiceNo;
        const note = mergeNote([
          sourceFileName ?? null,
          packageSize ? `الحزمة: ${packageSize}` : null,
          bonus !== null ? `البورنص: ${bonus}` : null,
          headerIndexes.note >= 0 ? cleanCell(cols[headerIndexes.note] ?? "") : null,
        ]);
        if (material && batch && qty !== null && looksLikeMaterialName(material) && looksLikeBatchCode(batch)) {
          out.push({
            material_name: material,
            batch_code: batch,
            quantity: qty,
            package_size: packageSize || null,
            bonus_quantity: bonus,
            source_invoice_number: sourceInvoice || null,
            note,
          });
        }
        continue;
      }

      // No header: try common layouts
      // [material, batch, qty, package?, bonus?]
      const c = cols;
      let parsedRow: ParsedInvoiceLine | null = null;
      if (c.length >= 5) {
        const q = parseQuantity(c[2] ?? "");
        const b = cleanCell(c[1] ?? "");
        const m = cleanCell(c[0] ?? "");
        const pkg = cleanCell(c[3] ?? "");
        const bonus = parseOptionalNumber(c[4]);
        if (m && looksLikeMaterialName(m) && looksLikeBatchCode(b) && q !== null) {
          parsedRow = {
            material_name: m,
            batch_code: normalizeBatchCode(b),
            quantity: q,
            package_size: pkg || null,
            bonus_quantity: bonus,
            source_invoice_number: invoiceNo,
            note: mergeNote([sourceFileName ?? null, pkg ? `الحزمة: ${pkg}` : null, bonus !== null ? `البورنص: ${bonus}` : null, cleanCell(c.slice(5).join(" ")) || null]),
          };
        }
      }
      if (!parsedRow && c.length >= 4) {
        const q = parseQuantity(c[2] ?? "");
        const b = cleanCell(c[1] ?? "");
        const m = cleanCell(c[0] ?? "");
        const pkgOrNote = cleanCell(c[3] ?? "");
        if (m && looksLikeMaterialName(m) && looksLikeBatchCode(b) && q !== null) {
          parsedRow = {
            material_name: m,
            batch_code: normalizeBatchCode(b),
            quantity: q,
            package_size: pkgOrNote || null,
            bonus_quantity: parseOptionalNumber(c[4]),
            source_invoice_number: invoiceNo,
            note: mergeNote([sourceFileName ?? null, pkgOrNote ? `الحزمة: ${pkgOrNote}` : null, cleanCell(c.slice(4).join(" ")) || null]),
          };
        }
      }
      if (!parsedRow && c.length >= 3) {
        const q = parseQuantity(c[c.length - 1] ?? "");
        const b = cleanCell(c[c.length - 2] ?? "");
        const m = cleanCell(c.slice(0, -2).join(" "));
        if (m && looksLikeMaterialName(m) && looksLikeBatchCode(b) && q !== null) {
          parsedRow = { material_name: m, batch_code: normalizeBatchCode(b), quantity: q, source_invoice_number: invoiceNo, note: sourceFileName ?? null };
        }
      }
      if (parsedRow) {
        out.push(parsedRow);
        continue;
      }
      // fallthrough to generic parsing if delimited parse failed
    }

    // Labeled inline format
    const labeled = rawLine.match(/(?:material|item|مادة|الصنف|اسم المادة)\s*[:\-]\s*(.+?)\s+(?:batch|lot|baj|باج|رقم الباج)\s*[:\-]\s*([A-Za-z0-9\-\/._]+)\s+(?:qty|quantity|الكمية|كمية)\s*[:\-]\s*([0-9٠-٩,٬.]+)/i);
    if (labeled) {
      const qty = parseQuantity(labeled[3] ?? "");
      const batch = normalizeBatchCode(labeled[2] ?? "");
      const material = cleanCell(labeled[1] ?? "");
      if (material && batch && qty !== null) {
        out.push({ material_name: material, batch_code: batch, quantity: qty, source_invoice_number: invoiceNo, note: sourceFileName ?? null });
        continue;
      }
    }

    // Generic row parsing (space-delimited extracted PDF lines)
    const normalizedSpaces = cleanCell(rawLine);
    const tokens = normalizedSpaces.split(" ").filter(Boolean);
    if (tokens.length >= 4) {
      // Layout common in Arabic invoices extracted from PDF:
      // [total] [unit_price] [bonus] [qty] [batch] [unit?] [material ...] [item_code]
      const nums = tokens
        .map((t, i) => ({ t, i, n: parseOptionalNumber(t.replace(/[()]/g, "")) }))
        .filter((x) => x.n !== null && /^[-+()]?[0-9٠-٩][0-9٠-٩,٬.\/-]*[)]?$/.test(x.t));
      if (nums.length >= 4) {
        const first = nums[0];
        const second = nums[1];
        const third = nums[2];
        const fourth = nums[3];
        const batchToken = tokens[fourth.i + 1] ?? "";
        const materialStart = fourth.i + 2;
        const materialTokens = tokens.slice(materialStart);
        // Heuristic: first 3 are money/bonus/qty and next token is batch code
        const firstLooksMoney = /[.,٬٫]/.test(first.t) || first.t.length >= 4;
        const secondLooksMoney = /[.,٬٫]/.test(second.t) || second.t.length >= 3;
        const qtyCandidate = fourth.n;
        const bonusCandidate = parseOptionalNumber(third.t.replace(/[()]/g, ""));
        if (firstLooksMoney && secondLooksMoney && qtyCandidate !== null && looksLikeBatchCode(batchToken) && materialTokens.length >= 1) {
          const unitToken = /^(pcs|pc|box|tb|cap|amp|vial|unit|كرتون|علبة|قطعة|عبوة)$/i.test(materialTokens[0] ?? "") ? materialTokens[0] : "";
          const nameTokens = unitToken ? materialTokens.slice(1) : materialTokens;
          // drop trailing item code if it's a plain integer and name still has content
          let trailingCode = "";
          if (nameTokens.length >= 2 && /^\d{3,}$/.test(nameTokens[nameTokens.length - 1] ?? "")) {
            trailingCode = nameTokens[nameTokens.length - 1] ?? "";
            nameTokens.pop();
          }
          const material = cleanCell(nameTokens.join(" "));
          if (looksLikeMaterialName(material)) {
            out.push({
              material_name: material,
              batch_code: normalizeBatchCode(batchToken),
              quantity: qtyCandidate,
              package_size: unitToken || null,
              bonus_quantity: bonusCandidate,
              source_invoice_number: invoiceNo,
              note: mergeNote([
                sourceFileName ?? null,
                unitToken ? `الوحدة: ${unitToken}` : null,
                bonusCandidate !== null ? `البورنص: ${bonusCandidate}` : null,
                trailingCode ? `رمز المادة: ${trailingCode}` : null,
              ]),
            });
            continue;
          }
        }
      }

      // Fallback generic: <material> <batch> <qty> [package] [bonus]
      let batchIdx = -1;
      for (let i = tokens.length - 2; i >= 1; i--) {
        if (looksLikeBatchCode(tokens[i]) && !/^[0-9٠-٩]+([.,٬٫][0-9٠-٩]+)?$/.test(tokens[i])) {
          batchIdx = i;
          break;
        }
      }
      if (batchIdx === -1) {
        for (let i = tokens.length - 2; i >= 1; i--) {
          if (looksLikeBatchCode(tokens[i])) { batchIdx = i; break; }
        }
      }
      if (batchIdx > 0 && batchIdx < tokens.length - 1) {
        const material = cleanCell(tokens.slice(0, batchIdx).join(" "));
        const batch = normalizeBatchCode(tokens[batchIdx]);
        const qty = parseQuantity(tokens[batchIdx + 1] ?? "");
        const trailing = tokens.slice(batchIdx + 2);
        const packageSize = trailing[0] ? cleanCell(trailing[0]) : "";
        const bonus = trailing[1] ? parseOptionalNumber(trailing[1]) : null;
        const looksLikeHeader = /^(material|item|batch|lot|qty|quantity|الماده|اسم الماده|الباج|الكميه|الحزمه|البورنص)$/.test(normalizeHeaderToken(material));
        if (!looksLikeHeader && looksLikeMaterialName(material) && looksLikeBatchCode(batch) && qty !== null) {
          out.push({
            material_name: material,
            batch_code: batch,
            quantity: qty,
            package_size: packageSize || null,
            bonus_quantity: bonus,
            source_invoice_number: invoiceNo,
            note: mergeNote([
              sourceFileName ?? null,
              packageSize ? `الحزمة: ${packageSize}` : null,
              bonus !== null ? `البورنص: ${bonus}` : null,
              trailing.slice(2).length ? cleanCell(trailing.slice(2).join(" ")) : null,
            ]),
          });
          continue;
        }
      }
    }

    // Fallback old generic regex (for simple lines)
    const generic = normalizedSpaces.match(/^(.+?)\s+([A-Za-z0-9][A-Za-z0-9\-\/._]{1,})\s+([0-9٠-٩][0-9٠-٩,٬.]*)$/);
    if (generic) {
      const material = cleanCell(generic[1] ?? "");
      const batch = normalizeBatchCode(generic[2] ?? "");
      const qty = parseQuantity(generic[3] ?? "");
      const looksLikeHeader = /^(material|item|batch|lot|qty|quantity|المادة|الباج|الكمية)$/.test(normalizeHeaderToken(material));
      if (!looksLikeHeader && looksLikeMaterialName(material) && looksLikeBatchCode(batch) && qty !== null) {
        out.push({ material_name: material, batch_code: batch, quantity: qty, source_invoice_number: invoiceNo, note: sourceFileName ?? null });
      }
    }
  }

  const seen = new Set<string>();
  return out.filter((row) => {
    const k = `${normalizeMaterialName(row.material_name)}|${normalizeBatchCode(row.batch_code)}|${row.quantity}|${row.package_size ?? ""}|${row.bonus_quantity ?? ""}|${row.source_invoice_number ?? ""}`;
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
