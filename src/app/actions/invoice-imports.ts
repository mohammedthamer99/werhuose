"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getActionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDbError } from "@/lib/utils";
import type { ActionResult } from "@/types/domain";
import {
  deleteInvoiceImport,
  extractTextFromPdfBytes,
  findInventoryByBatch,
  getApprovedGroupedMaterials,
  getApprovedGroupedMaterialsWithLocations,
  getInvoiceImportWithRows,
  listInvoiceImports,
  normalizeBatchCode,
  normalizeMaterialName,
  parseInvoiceText,
  sha256Hex,
  type BatchInventoryResult,
  type GroupedInvoiceMaterialWithLocations,
  type InvoiceImport,
  type ParsedInvoiceLine,
} from "@/services/invoice-imports.service";
import { extractPdfText } from "@/lib/pdf-extract";
import { isPdfTextReliable } from "@/lib/pdf-extract";

const MAX_FILES = 10;
const MAX_FILE_SIZE = 8 * 1024 * 1024;
const ALLOWED_EXT = new Set([".pdf", ".jpg", ".jpeg", ".png", ".txt", ".csv"]);

function extOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i >= 0 ? name.slice(i).toLowerCase() : "";
}

function isAllowedFile(file: File): boolean {
  const ext = extOf(file.name);
  if (ALLOWED_EXT.has(ext)) return true;
  const t = (file.type || "").toLowerCase();
  return t === "application/pdf" || t.startsWith("image/") || t === "text/plain" || t === "text/csv";
}

type ReviewRow = ParsedInvoiceLine & {
  line_no: number;
  source_file_name: string;
};

export type UploadedInvoicePreview = {
  file_name: string;
  file_hash: string;
  file_size: number;
  mime_type: string | null;
  status: "parsed" | "duplicate" | "unsupported" | "error";
  message: string;
  extraction_method: string | null;
  rows: ReviewRow[];
};

function revalidateInvoices() {
  revalidatePath("/invoice-imports");
}

export async function parseInvoiceFilesAction(formData: FormData): Promise<ActionResult<{ files: UploadedInvoicePreview[] }>> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (!hasPermission(user, "inventory.create") && !hasPermission(user, "inventory.edit")) {
    return { ok: false, message: "ليس لديك صلاحية استيراد الفواتير" };
  }

  const files = formData.getAll("files").filter((v): v is File => v instanceof File && v.size > 0);
  if (files.length === 0) return { ok: false, message: "اختر ملف فاتورة واحداً على الأقل" };
  if (files.length > MAX_FILES) return { ok: false, message: `الحد الأقصى ${MAX_FILES} ملفات في المرة الواحدة` };

  const supabase = await createAdminClient();
  const db = supabase as unknown as {
    from: (t: "invoice_imports") => { select: (c: string) => { eq: (k: string, v: string) => { maybeSingle: () => Promise<{ data: { id: string; status?: string } | null; error: { message?: string } | null }> } } };
    rpc: (fn: string, args: object) => Promise<{ data: unknown; error: { message?: string } | null }>;
  };
  const seenHashes = new Set<string>();
  const previews: UploadedInvoicePreview[] = [];

  for (const file of files.slice(0, MAX_FILES)) {
    const name = file.name || "invoice";
    const ext = extOf(name);
    const mime = file.type || null;
    if (!isAllowedFile(file)) {
      previews.push({ file_name: name, file_hash: "", file_size: file.size, mime_type: mime, status: "unsupported", message: "نوع الملف غير مدعوم. استخدم PDF أو صورة أو CSV/TXT.", extraction_method: null, rows: [] });
      continue;
    }
    if (file.size > MAX_FILE_SIZE) {
      previews.push({ file_name: name, file_hash: "", file_size: file.size, mime_type: mime, status: "error", message: "حجم الملف كبير (الحد 8MB).", extraction_method: null, rows: [] });
      continue;
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const hash = sha256Hex(bytes);
    if (seenHashes.has(hash)) {
      previews.push({ file_name: name, file_hash: hash, file_size: file.size, mime_type: mime, status: "duplicate", message: "ملف مكرر ضمن نفس عملية الرفع.", extraction_method: null, rows: [] });
      continue;
    }
    seenHashes.add(hash);

    const { data: existing, error: existingError } = await db
      .from("invoice_imports")
      .select("id, file_name, status")
      .eq("file_hash", hash)
      .maybeSingle();
    if (existingError) return { ok: false, message: formatDbError(existingError, "تعذر التحقق من تكرار الفاتورة") };
    if (existing) {
      previews.push({ file_name: name, file_hash: hash, file_size: file.size, mime_type: mime, status: "duplicate", message: `هذه الفاتورة موجودة مسبقاً (${(existing as { status?: string }).status ?? "مسجلة"}).`, extraction_method: null, rows: [] });
      continue;
    }

    let extractionMethod: string | null = null;
    let text = "";
    let warning = "";
    if (ext === ".txt" || ext === ".csv" || mime === "text/plain" || mime === "text/csv") {
      text = new TextDecoder("utf-8").decode(bytes);
      extractionMethod = "text";
    } else if (ext === ".pdf" || mime === "application/pdf") {
      try {
        const extracted = await extractPdfText(bytes);
        text = extracted.reliable ? extracted.text : "";
        extractionMethod = extracted.method;
        if (extracted.warning) warning = extracted.warning;
        if (!extracted.reliable && extracted.text.trim()) {
          // keep warning; do not parse garbled PDF text into rows
          text = "";
        }
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        console.error("PDF text extraction failed:", msg);
        // Fallback: lightweight built-in extractor (no pdfjs runtime dependency)
        try {
          const fallbackText = extractTextFromPdfBytes(bytes);
          const quality = isPdfTextReliable(fallbackText);
          if (quality.reliable) {
            text = fallbackText;
            extractionMethod = "pdf_text_fallback";
            warning = "";
          } else {
            warning = `تعذر قراءة نص PDF على الخادم (${msg.slice(0, 120)}). إذا كانت الفاتورة ممسوحة ضوئياً ارفعها كصورة واضحة (JPG/PNG) ليتم OCR أو أدخل الأسطر يدوياً.`;
            extractionMethod = "pdf_text";
          }
        } catch {
          warning = `تعذر قراءة نص PDF على الخادم (${msg.slice(0, 120)}). إذا كانت الفاتورة ممسوحة ضوئياً ارفعها كصورة واضحة (JPG/PNG) ليتم OCR أو أدخل الأسطر يدوياً.`;
          extractionMethod = "pdf_text";
        }
      }
    } else {
      extractionMethod = "image_ocr";
      try {
        const { createWorker } = await import("tesseract.js");
        const worker = await createWorker(["eng", "ara"], 1, {
          // keep server-side default paths; no logger in server action
        });
        try {
          const result = await worker.recognize(Buffer.from(bytes));
          text = result.data.text || "";
        } finally {
          await worker.terminate();
        }
        if (!text.trim()) {
          warning = "تمت محاولة OCR للصورة لكن لم يُستخرج نص واضح. راجع الصورة أو أدخل الأسطر يدوياً.";
        }
      } catch (error) {
        console.error("Invoice OCR failed:", error instanceof Error ? error.message : "unknown error");
        warning = "تعذر تشغيل OCR للصورة على الخادم. أدخل الأسطر يدوياً أو ارفع PDF نصي/CSV.";
      }
    }

    const parsedRows = parseInvoiceText(text, name).map((row, index) => ({ ...row, line_no: index + 1, source_file_name: name }));
    const garbled = parsedRows.filter((r) => /[ÃÂØÙÛÐÑÕ�]{2,}/.test(`${r.material_name} ${r.batch_code} ${r.note ?? ""}`));
    const hasGarbled = garbled.length > 0;
    if (hasGarbled) {
      warning = "تم اكتشاف نصوص مشوهة بعد الاستخراج، لذلك لم يتم اعتمادها تلقائياً. ارفع الفاتورة كصورة واضحة (JPG/PNG) لإجراء OCR أو أدخل الأسطر يدوياً.";
    }
    previews.push({
      file_name: name,
      file_hash: hash,
      file_size: file.size,
      mime_type: mime,
      status: !hasGarbled && parsedRows.length > 0 ? "parsed" : "error",
      message: !hasGarbled && parsedRows.length > 0
        ? (warning || `تم استخراج ${parsedRows.length} سطر. راجعها قبل الاعتماد.`)
        : (warning || "لم يتم التعرف على أسطر مادة/باج/كمية. تأكد من صيغة الملف أو أدخل البيانات يدوياً."),
      extraction_method: extractionMethod,
      rows: hasGarbled ? [] : parsedRows,
    });
  }

  return { ok: true, message: "تمت معالجة الملفات.", data: { files: previews } };
}

const commitRowSchema = z.object({
  material_name: z.string().trim().min(1).max(200),
  batch_code: z.string().trim().min(1).max(100),
  quantity: z.coerce.number().min(0).max(1_000_000_000),
  package_size: z.string().trim().max(120).optional().nullable(),
  bonus_quantity: z.coerce.number().min(0).max(1_000_000_000).optional().nullable(),
  source_invoice_number: z.string().trim().max(100).optional().nullable(),
  note: z.string().trim().max(500).optional().nullable(),
});

const commitSchema = z.object({
  file_name: z.string().trim().min(1).max(255),
  file_hash: z.string().regex(/^[0-9a-f]{64}$/),
  file_size: z.number().int().min(0).max(MAX_FILE_SIZE),
  mime_type: z.string().trim().max(120).optional().nullable(),
  invoice_number: z.string().trim().max(100).optional().nullable(),
  extraction_method: z.string().trim().max(60).optional().nullable(),
  extraction_warning: z.string().trim().max(1000).optional().nullable(),
  rows: z.array(commitRowSchema).min(1).max(500),
});

export async function commitInvoiceImportAction(input: unknown): Promise<ActionResult<{ importId: string }>> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (!hasPermission(user, "inventory.create") && !hasPermission(user, "inventory.edit")) {
    return { ok: false, message: "ليس لديك صلاحية اعتماد الفواتير" };
  }

  const parsed = commitSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "بيانات الفاتورة غير صحيحة" };
  }

  try {
    const supabase = await createAdminClient();
    const payload = parsed.data;
    const actorName = user.full_name || "مدير النظام";

    const { data: existing } = await supabase
      .from("invoice_imports")
      .select("id, status")
      .eq("file_hash", payload.file_hash)
      .maybeSingle();
    if (existing) {
      return { ok: false, message: "هذه الفاتورة مرفوعة مسبقاً ولا يمكن اعتمادها مرة أخرى." };
    }

    const db = supabase as unknown as { rpc: (fn: string, args: object) => Promise<{ data: unknown; error: { message?: string } | null }> };
    const { data, error } = await db.rpc("commit_invoice_import", {
      p_file_name: payload.file_name,
      p_file_hash: payload.file_hash,
      p_file_size: payload.file_size,
      p_mime_type: payload.mime_type ?? null,
      p_invoice_number: payload.invoice_number ?? payload.rows.find((r) => r.source_invoice_number)?.source_invoice_number ?? null,
      p_extraction_method: payload.extraction_method ?? null,
      p_extraction_warning: payload.extraction_warning ?? null,
      p_actor_name: actorName,
      p_rows: payload.rows.map((row) => {
        const extras: string[] = [];
        const pkg = row.package_size?.trim();
        const bonus = row.bonus_quantity;
        if (pkg) extras.push(`الحزمة: ${pkg}`);
        if (bonus !== null && bonus !== undefined && Number.isFinite(Number(bonus))) extras.push(`البورنص: ${Number(bonus)}`);
        const baseNote = row.note?.trim() || "";
        const note = [baseNote, ...extras.filter((e) => !baseNote.includes(e))].filter(Boolean).join(" | ") || null;
        return {
          material_name: row.material_name.trim(),
          material_name_normalized: normalizeMaterialName(row.material_name),
          batch_code: normalizeBatchCode(row.batch_code),
          quantity: row.quantity,
          source_invoice_number: row.source_invoice_number ?? null,
          note,
        };
      }),
    });
    if (error) throw error;

    const result = (data ?? {}) as { id?: string };
    if (!result.id) throw new Error("لم يتم حفظ الفاتورة");

    revalidateInvoices();
    return { ok: true, message: "تم اعتماد الفاتورة وحفظ بياناتها للمراجعة/التجميع (لم يتم تعديل المخزون).", data: { importId: result.id } };
  } catch (error) {
    return { ok: false, message: formatDbError(error, "تعذر اعتماد الفاتورة") };
  }
}

export async function getInvoiceImportsAction(): Promise<ActionResult<{ imports: InvoiceImport[]; grouped: GroupedInvoiceMaterialWithLocations[] }>> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (!hasPermission(user, "inventory.view")) return { ok: false, message: "ليس لديك صلاحية عرض البيانات" };
  try {
    const [imports, grouped] = await Promise.all([listInvoiceImports(30), getApprovedGroupedMaterialsWithLocations()]);
    return { ok: true, message: "ok", data: { imports, grouped } };
  } catch (error) {
    return { ok: false, message: formatDbError(error, "تعذر تحميل بيانات الفواتير") };
  }
}

export async function deleteInvoiceImportAction(id: string): Promise<ActionResult> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (!hasPermission(user, "inventory.edit") && !hasPermission(user, "inventory.create")) {
    return { ok: false, message: "ليس لديك صلاحية حذف الفاتورة" };
  }
  const parsed = z.string().uuid().safeParse(id);
  if (!parsed.success) return { ok: false, message: "معرف غير صالح" };
  try {
    await deleteInvoiceImport(parsed.data);
    revalidateInvoices();
    return { ok: true, message: "تم حذف الفاتورة. يمكنك رفعها من جديد." };
  } catch (error) {
    return { ok: false, message: formatDbError(error, "تعذر حذف الفاتورة") };
  }
}

export async function getInvoiceImportRowsAction(id: string): Promise<ActionResult<{ item: InvoiceImport | null }>> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (!hasPermission(user, "inventory.view")) return { ok: false, message: "ليس لديك صلاحية عرض البيانات" };
  const parsed = z.string().uuid().safeParse(id);
  if (!parsed.success) return { ok: false, message: "معرف غير صالح" };
  try {
    const item = await getInvoiceImportWithRows(parsed.data);
    return { ok: true, message: "ok", data: { item } };
  } catch (error) {
    return { ok: false, message: formatDbError(error, "تعذر تحميل تفاصيل الفاتورة") };
  }
}

export async function searchBatchAction(batchCode: string): Promise<ActionResult<{ batch: string; inventory: BatchInventoryResult[]; grouped: GroupedInvoiceMaterialWithLocations[] }>> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (!hasPermission(user, "inventory.view")) return { ok: false, message: "ليس لديك صلاحية البحث" };
  const batch = normalizeBatchCode(batchCode).slice(0, 100);
  if (!batch) return { ok: false, message: "أدخل رقم الباج" };
  try {
    const [inventory, groupedAll] = await Promise.all([findInventoryByBatch(batch), getApprovedGroupedMaterialsWithLocations()]);
    const batchNorm = batch.trim().toLowerCase();
    const grouped = groupedAll.filter((r) => r.batch_code.trim().toLowerCase() === batchNorm);
    return { ok: true, message: "ok", data: { batch, inventory, grouped } };
  } catch (error) {
    return { ok: false, message: formatDbError(error, "تعذر البحث عن الباج") };
  }
}
