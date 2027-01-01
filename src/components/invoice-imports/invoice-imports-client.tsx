"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileUp, Search, CheckCircle2, AlertTriangle, Loader2, Trash2, Plus, Download, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { formatDateTime, formatNumber } from "@/lib/utils";
import { downloadCsv } from "@/lib/download";
import {
  commitInvoiceImportAction,
  deleteInvoiceImportAction,
  parseInvoiceFilesAction,
  searchBatchAction,
  type UploadedInvoicePreview,
} from "@/app/actions/invoice-imports";
import type { BatchInventoryResult, GroupedInvoiceMaterial, InvoiceImport } from "@/services/invoice-imports.service";

type GroupedRow = GroupedInvoiceMaterial & { storage_locations?: string[]; inventory_quantity?: number };

type EditableRow = {
  material_name: string;
  batch_code: string;
  quantity: string;
  package_size: string;
  bonus_quantity: string;
  source_invoice_number: string;
  note: string;
};

type PreviewState = {
  file_name: string;
  file_hash: string;
  file_size: number;
  mime_type: string | null;
  status: UploadedInvoicePreview["status"];
  message: string;
  extraction_method: string | null;
  rows: EditableRow[];
  invoice_number: string;
};

function toEditable(rows: UploadedInvoicePreview["rows"]): EditableRow[] {
  return rows.map((r) => ({
    material_name: r.material_name ?? "",
    batch_code: r.batch_code ?? "",
    quantity: String(r.quantity ?? ""),
    package_size: r.package_size ?? "",
    bonus_quantity: r.bonus_quantity === null || r.bonus_quantity === undefined ? "" : String(r.bonus_quantity),
    source_invoice_number: r.source_invoice_number ?? "",
    note: r.note ?? "",
  }));
}

function emptyRow(): EditableRow {
  return { material_name: "", batch_code: "", quantity: "", package_size: "", bonus_quantity: "", source_invoice_number: "", note: "" };
}

function statusLabel(status: InvoiceImport["status"]) {
  if (status === "approved") return "معتمدة";
  if (status === "rejected") return "مرفوضة";
  return "بانتظار المراجعة";
}

function escapeCsv(value: string | number | null | undefined) {
  const s = String(value ?? "");
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function InvoiceImportsClient({
  canCommit,
  initialImports,
  initialGrouped,
}: {
  canCommit: boolean;
  initialImports: InvoiceImport[];
  initialGrouped: GroupedRow[];
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [isPending, startTransition] = useTransition();
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<PreviewState[]>([]);
  const [batchQuery, setBatchQuery] = useState("");
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchResult, setBatchResult] = useState<{ batch: string; inventory: BatchInventoryResult[]; grouped: GroupedInvoiceMaterial[] } | null>(null);
  const [batchError, setBatchError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  function onFilesPicked(list: FileList | null) {
    setFiles(Array.from(list ?? []));
  }

  function updatePreview(index: number, updater: (p: PreviewState) => PreviewState) {
    setPreviews((prev) => prev.map((p, i) => (i === index ? updater(p) : p)));
  }

  function updateRow(pIndex: number, rIndex: number, field: keyof EditableRow, value: string) {
    updatePreview(pIndex, (p) => {
      const rows = p.rows.map((r, i) => (i === rIndex ? { ...r, [field]: value } : r));
      return { ...p, rows };
    });
  }

  function addRow(pIndex: number) {
    updatePreview(pIndex, (p) => ({ ...p, rows: [...p.rows, emptyRow()] }));
  }

  function removeRow(pIndex: number, rIndex: number) {
    updatePreview(pIndex, (p) => ({ ...p, rows: p.rows.filter((_, i) => i !== rIndex) }));
  }

  function clearSelectedFiles() {
    setFiles([]);
    setPreviews([]);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function handleParse() {
    if (files.length === 0) {
      toast({ variant: "error", title: "اختر ملفات أولاً." });
      return;
    }
    const fd = new FormData();
    for (const f of files) fd.append("files", f);
    startTransition(async () => {
      const res = await parseInvoiceFilesAction(fd);
      if (!res.ok) {
        toast({ variant: "error", title: res.message || "حدث خطأ" });
        return;
      }
      const next = (res.data?.files ?? []).map((p) => ({
        ...p,
        invoice_number: p.rows[0]?.source_invoice_number ?? "",
        rows: toEditable(p.rows),
      }));
      setPreviews(next);
      toast({ variant: "success", title: res.message || "تم" });
    });
  }

  async function handleCommit(preview: PreviewState) {
    if (!canCommit) return;
    const rows = preview.rows
      .map((r) => ({
        material_name: r.material_name.trim(),
        batch_code: r.batch_code.trim(),
        quantity: Number(r.quantity),
        package_size: r.package_size.trim() || null,
        bonus_quantity: r.bonus_quantity.trim() === "" ? null : Number(r.bonus_quantity),
        source_invoice_number: r.source_invoice_number.trim() || preview.invoice_number.trim() || null,
        note: r.note.trim() || null,
      }))
      .filter((r) => r.material_name || r.batch_code || (r.quantity as number) !== 0 || r.source_invoice_number || r.note || r.package_size || r.bonus_quantity !== null);

    if (rows.length === 0) {
      toast({ variant: "error", title: "أضف سطر مادة واحداً على الأقل قبل الاعتماد." });
      return;
    }
    const invalid = rows.find((r) => !r.material_name || !r.batch_code || !Number.isFinite(r.quantity) || r.quantity < 0 || (r.bonus_quantity !== null && (!Number.isFinite(r.bonus_quantity) || (r.bonus_quantity as number) < 0)));
    if (invalid) {
      toast({ variant: "error", title: "تأكد من اسم المادة ورقم الباج والكمية (والبورنص إن وجد) لكل سطر." });
      return;
    }

    startTransition(async () => {
      const res = await commitInvoiceImportAction({
        file_name: preview.file_name,
        file_hash: preview.file_hash,
        file_size: preview.file_size,
        mime_type: preview.mime_type,
        invoice_number: preview.invoice_number.trim() || null,
        extraction_method: preview.extraction_method,
        extraction_warning: preview.message,
        rows,
      });
      if (!res.ok) {
        toast({ variant: "error", title: res.message || "حدث خطأ" });
        return;
      }
      toast({ variant: "success", title: res.message || "تم" });
      setPreviews((prev) => prev.filter((p) => p.file_hash !== preview.file_hash));
      router.refresh();
    });
  }

  async function handleDeleteImport(id: string) {
    if (!canCommit) return;
    if (!confirm("حذف هذه الفاتورة من السجل؟ يمكنك رفعها من جديد بعد الحذف.")) return;
    startTransition(async () => {
      const res = await deleteInvoiceImportAction(id);
      if (!res.ok) {
        toast({ variant: "error", title: res.message || "تعذر الحذف" });
        return;
      }
      toast({ variant: "success", title: res.message || "تم الحذف" });
      router.refresh();
    });
  }

  async function handleBatchSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = batchQuery.trim();
    if (!q) return;
    setBatchLoading(true);
    setBatchError(null);
    try {
      const res = await searchBatchAction(q);
      if (!res.ok || !res.data) {
        setBatchError(res.message ?? "تعذر البحث");
        setBatchResult(null);
      } else {
        setBatchResult(res.data);
      }
    } finally {
      setBatchLoading(false);
    }
  }

  function exportExcel() {
    const header = ["اسم المادة", "الباج", "الكمية الكلية", "مكان التخزين", "كمية المخزون الحالية", "عدد الأسطر"];
    const lines = initialGrouped.map((row) => [
      row.material_name,
      row.batch_code,
      row.invoice_quantity,
      (row.storage_locations ?? []).join(" | "),
      row.inventory_quantity ?? 0,
      row.row_count,
    ]);
    const csv = "\uFEFF" + [header, ...lines].map((r) => r.map(escapeCsv).join(",")).join("\n");
    downloadCsv(`invoice-totals-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  }

  const totalPreviewRows = useMemo(() => previews.reduce((s, p) => s + p.rows.length, 0), [previews]);

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div className="space-y-2">
            <label className="block text-sm font-semibold text-ink">رفع الفواتير (صور / PDF / CSV / TXT)</label>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.csv,.xlsx,image/*,application/pdf,text/plain,text/csv"
              onChange={(e) => onFilesPicked(e.target.files)}
              className="block w-full text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-brand-soft file:px-3 file:py-2 file:font-semibold file:text-brand"
            />
            <p className="text-[11px] text-muted">يقبل الصور وملفات PDF وصيغ نصية (CSV/TXT). PDF النصي يُقرأ عبر pdfjs؛ والصور تُقرأ بـ OCR (عربي/إنجليزي). إذا كان PDF ممسوحاً ضوئياً ولم يُستخرج نصه، ارفعه كصورة واضحة. راجع البيانات قبل الاعتماد (الاعتماد لا يضيف كميات للمخزون).</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={handleParse} disabled={isPending || files.length === 0}>
              {isPending ? <Loader2 className="ml-2 size-4 animate-spin" /> : <FileUp className="ml-2 size-4" />}
              استخراج البيانات
            </Button>
            <Button type="button" variant="secondary" onClick={clearSelectedFiles} disabled={isPending && files.length === 0}>
              <RotateCcw className="ml-2 size-4" />
              إعادة تعيين/رفع جديد
            </Button>
          </div>
        </div>
        {files.length > 0 && <p className="mt-2 text-xs text-muted">الملفات المختارة: {files.length}</p>}

        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-[11px] text-amber-900">
          <p className="font-semibold">إذا ظهر تشويه في PDF (رموز مثل Ã/Ø/ß):</p>
          <p className="mt-1">هذا يعني أن ملف PDF لا يحتوي نصاً قابلاً للقراءة بشكل صحيح (خطوط مضمّنة بدون ToUnicode أو فاتورة ممسوحة). الحل الأدق: صدّر الفاتورة كـ PDF نصي من المصدر، أو ارفعها كصورة/صور واضحة (JPG/PNG) ليتم استخراجها بـ OCR ثم راجعها قبل الاعتماد.</p>
        </div>
      </Card>

      {previews.length > 0 && (
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-ink">مراجعة البيانات المستخرجة قبل الاعتماد</h2>
            <span className="text-[11px] text-muted">{previews.length} ملف · {totalPreviewRows} سطر</span>
          </div>
          <div className="space-y-4">
            {previews.map((preview, pIndex) => (
              <div key={`${preview.file_hash}-${pIndex}`} className="rounded-xl border border-line p-3">
                <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-ink">{preview.file_name}</p>
                    <p className="text-[11px] text-muted">{preview.extraction_method ?? "—"} · {formatNumber(preview.file_size / 1024)} KB</p>
                    <p className={`mt-1 text-[11px] ${preview.status === "parsed" ? "text-green-700" : preview.status === "duplicate" ? "text-amber-700" : "text-red-700"}`}>
                      {preview.status === "duplicate" ? <AlertTriangle className="ml-1 inline size-3.5" /> : null}
                      {preview.message}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Input value={preview.invoice_number} onChange={(e) => updatePreview(pIndex, (p) => ({ ...p, invoice_number: e.target.value }))} placeholder="رقم الفاتورة (اختياري)" className="h-9 w-44" />
                    {canCommit && preview.status !== "duplicate" && (
                      <Button size="sm" onClick={() => handleCommit(preview)} disabled={isPending || !preview.file_hash}>
                        {isPending ? <Loader2 className="ml-1 size-4 animate-spin" /> : <CheckCircle2 className="ml-1 size-4" />}
                        اعتماد
                      </Button>
                    )}
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="min-w-full text-xs">
                    <thead>
                      <tr className="border-b border-line text-right text-muted">
                        <th className="px-2 py-2">المادة</th>
                        <th className="px-2 py-2">الباج</th>
                        <th className="px-2 py-2">الكمية</th>
                        <th className="px-2 py-2">الحزمة</th>
                        <th className="px-2 py-2">البورنص</th>
                        <th className="px-2 py-2">رقم فاتورة السطر</th>
                        <th className="px-2 py-2">ملاحظة</th>
                        <th className="px-2 py-2"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.rows.map((row, rIndex) => (
                        <tr key={rIndex} className="border-b border-line/60">
                          <td className="px-1 py-1"><Input value={row.material_name} onChange={(e) => updateRow(pIndex, rIndex, "material_name", e.target.value)} className="h-8 min-w-[180px]" /></td>
                          <td className="px-1 py-1"><Input value={row.batch_code} onChange={(e) => updateRow(pIndex, rIndex, "batch_code", e.target.value)} className="h-8 min-w-[120px] font-mono" dir="ltr" /></td>
                          <td className="px-1 py-1"><Input value={row.quantity} onChange={(e) => updateRow(pIndex, rIndex, "quantity", e.target.value)} className="h-8 w-24" inputMode="decimal" dir="ltr" /></td>
                          <td className="px-1 py-1"><Input value={row.package_size ?? ""} onChange={(e) => updateRow(pIndex, rIndex, "package_size", e.target.value)} className="h-8 min-w-[110px]" placeholder="مثال: كرتون/12" /></td>
                          <td className="px-1 py-1"><Input value={row.bonus_quantity ?? ""} onChange={(e) => updateRow(pIndex, rIndex, "bonus_quantity", e.target.value)} className="h-8 w-24" inputMode="decimal" dir="ltr" /></td>
                          <td className="px-1 py-1"><Input value={row.source_invoice_number ?? ""} onChange={(e) => updateRow(pIndex, rIndex, "source_invoice_number", e.target.value)} className="h-8 min-w-[120px]" /></td>
                          <td className="px-1 py-1"><Input value={row.note ?? ""} onChange={(e) => updateRow(pIndex, rIndex, "note", e.target.value)} className="h-8 min-w-[160px]" /></td>
                          <td className="px-1 py-1"><button type="button" onClick={() => removeRow(pIndex, rIndex)} className="rounded p-1 text-muted hover:bg-red-50 hover:text-red-600" aria-label="حذف السطر"><Trash2 className="size-4" /></button></td>
                        </tr>
                      ))}
                      {preview.rows.length === 0 && <tr><td colSpan={8} className="px-2 py-4 text-center text-muted">لا توجد أسطر مستخرجة. أضف سطراً يدوياً.</td></tr>}
                    </tbody>
                  </table>
                </div>
                <div className="mt-2">
                  <Button type="button" variant="secondary" size="sm" onClick={() => addRow(pIndex)}><Plus className="ml-1 size-4" /> إضافة سطر</Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <h2 className="mb-3 text-sm font-bold text-ink">بحث سريع برقم الباج</h2>
          <form onSubmit={handleBatchSearch} className="mb-3 flex gap-2">
            <Input value={batchQuery} onChange={(e) => setBatchQuery(e.target.value)} placeholder="مثال: 10455" className="font-mono" dir="ltr" />
            <Button type="submit" disabled={batchLoading}>{batchLoading ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}</Button>
          </form>
          {batchError && <p className="text-xs text-red-700">{batchError}</p>}
          {batchResult && (
            <div className="space-y-3">
              <p className="text-xs text-muted">نتائج الباج: <span className="font-mono font-semibold text-ink">{batchResult.batch}</span></p>
              <div>
                <p className="mb-1 text-xs font-semibold text-ink">من الفواتير المعتمدة (مجمّع)</p>
                {batchResult.grouped.length === 0 ? <p className="text-xs text-muted">لا يوجد في الفواتير المعتمدة.</p> : (
                  <div className="space-y-1">
                    {batchResult.grouped.map((g) => (
                      <div key={g.key} className="rounded-lg bg-elevated/40 px-3 py-2 text-xs">
                        <span className="font-semibold">{g.material_name}</span> | <span className="font-mono">{g.batch_code}</span> | <span className="font-bold text-brand">{formatNumber(g.invoice_quantity)}</span>
                        <span className="text-muted"> (من {g.row_count} سطر)</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <p className="mb-1 text-xs font-semibold text-ink">المخزون الفعلي (باليتات)</p>
                {batchResult.inventory.length === 0 ? <p className="text-xs text-muted">لا يوجد هذا الباج في المخزون الحالي.</p> : (
                  <div className="space-y-2">
                    {batchResult.inventory.map((g) => (
                      <div key={`${g.material_name}-${g.batch_code}`} className="rounded-lg border border-line px-3 py-2 text-xs">
                        <div className="font-semibold text-ink">{g.material_name} | <span className="font-mono">{g.batch_code}</span> | {formatNumber(g.inventory_quantity)} قطعة</div>
                        <div className="mt-1 text-muted">أماكن التخزين:</div>
                        <ul className="mt-1 space-y-0.5">
                          {g.locations.map((l, i) => (
                            <li key={`${l.pallet_id}-${i}`} className="flex items-center justify-between gap-2">
                              <span className="font-mono">{l.location_code}</span>
                              <span>{formatNumber(l.quantity ?? 0)} ({l.status})</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </Card>

        <Card className="p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-ink">النتائج المجمعة (الفواتير المعتمدة)</h2>
              <p className="mt-1 text-[11px] text-muted">التجميع حسب المادة + الباج. هذا سجل مراجعة فقط ولا يغيّر المخزون الفعلي.</p>
            </div>
            <Button type="button" variant="secondary" size="sm" onClick={exportExcel} disabled={initialGrouped.length === 0}>
              <Download className="ml-1 size-4" />
              تصدير Excel
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-xs">
              <thead><tr className="border-b border-line text-right text-muted"><th className="px-2 py-2">اسم المادة</th><th className="px-2 py-2">الباج</th><th className="px-2 py-2">الكمية الكلية</th><th className="px-2 py-2">مكان التخزين</th></tr></thead>
              <tbody>
                {initialGrouped.length === 0 ? <tr><td colSpan={4} className="px-2 py-6 text-center text-muted">لا توجد فواتير معتمدة بعد.</td></tr> : initialGrouped.map((row) => (
                  <tr key={row.key} className="border-b border-line/60">
                    <td className="px-2 py-2 font-medium text-ink">{row.material_name}</td>
                    <td className="px-2 py-2 font-mono" dir="ltr">{row.batch_code}</td>
                    <td className="px-2 py-2 font-bold text-brand">{formatNumber(row.invoice_quantity)}</td>
                    <td className="px-2 py-2 text-muted">{(row.storage_locations ?? []).length > 0 ? (row.storage_locations ?? []).join("، ") : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <Card className="p-4">
        <h2 className="mb-3 text-sm font-bold text-ink">سجل الفواتير المرفوعة</h2>
        <div className="overflow-x-auto">
          <table className="min-w-full text-xs">
            <thead><tr className="border-b border-line text-right text-muted"><th className="px-2 py-2">الملف</th><th className="px-2 py-2">رقم الفاتورة</th><th className="px-2 py-2">الحالة</th><th className="px-2 py-2">الأسطر</th><th className="px-2 py-2">رفع بواسطة</th><th className="px-2 py-2">التاريخ</th><th className="px-2 py-2">إجراء</th></tr></thead>
            <tbody>
              {initialImports.length === 0 ? <tr><td colSpan={7} className="px-2 py-6 text-center text-muted">لا يوجد سجل بعد.</td></tr> : initialImports.map((imp) => (
                <tr key={imp.id} className="border-b border-line/60">
                  <td className="px-2 py-2 text-ink">{imp.file_name}</td>
                  <td className="px-2 py-2 font-mono" dir="ltr">{imp.invoice_number ?? "—"}</td>
                  <td className="px-2 py-2">{statusLabel(imp.status)}</td>
                  <td className="px-2 py-2">{formatNumber(imp.row_count)}</td>
                  <td className="px-2 py-2">{imp.uploaded_by_name}</td>
                  <td className="px-2 py-2 text-muted">{formatDateTime(imp.created_at)}</td>
                  <td className="px-2 py-2">
                    {canCommit ? (
                      <button type="button" onClick={() => handleDeleteImport(imp.id)} className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50">
                        <Trash2 className="size-3.5" />
                        حذف/إعادة رفع
                      </button>
                    ) : <span className="text-muted">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
