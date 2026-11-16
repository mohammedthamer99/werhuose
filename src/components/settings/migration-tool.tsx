"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileJson,
  Loader2,
  UploadCloud,
  XCircle,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import {
  exportBackupAction,
  importMigrationAction,
  previewMigrationAction,
} from "@/app/actions/migration";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { downloadJson } from "@/lib/download";
import { formatNumber } from "@/lib/utils";
import type {
  MigrationImportReport,
  ImportSectionReport,
} from "@/services/migration.service";
import type { MigrationPreview } from "@/lib/migration/legacy";

const MAX_SIZE = 15 * 1024 * 1024;

function SectionReport({
  label,
  section,
}: {
  label: string;
  section: ImportSectionReport;
}) {
  return (
    <div className="rounded-xl border border-line p-3">
      <p className="text-xs font-bold text-ink">{label}</p>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
        <span className="text-success">أُضيف: {section.inserted}</span>
        <span className="text-muted">تم تجاوزه: {section.skipped}</span>
        <span className={section.failed > 0 ? "text-danger" : "text-muted"}>
          فشل: {section.failed}
        </span>
      </div>
      {section.errors.length > 0 ? (
        <ul className="mt-1.5 list-disc space-y-0.5 pe-4 text-[10px] text-danger">
          {section.errors.map((error, index) => (
            <li key={index}>{error}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function MigrationTool() {
  const router = useRouter();
  const { toast } = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [filename, setFilename] = useState<string | null>(null);
  const [preview, setPreview] = useState<MigrationPreview | null>(null);
  const [report, setReport] = useState<MigrationImportReport | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFile = async (file: File | null) => {
    setError(null);
    setPreview(null);
    setReport(null);
    if (!file) return;
    if (file.size > MAX_SIZE) {
      setError("حجم الملف أكبر من 15MB. قسّم النسخة أو استخدم ملفاً أصغر.");
      return;
    }
    try {
      const content = await file.text();
      setText(content);
      setFilename(file.name);
    } catch {
      setError("تعذر قراءة الملف. تأكد أنه ملف نصي صالح.");
    }
  };

  const handlePreview = async () => {
    setError(null);
    setPreviewing(true);
    const result = await previewMigrationAction(text);
    setPreviewing(false);
    if (!result.ok || !result.data) {
      setError(result.ok ? "تعذر تحليل الملف" : result.message);
      return;
    }
    setPreview(result.data);
    setReport(null);
  };

  const handleImport = async () => {
    setConfirmOpen(false);
    setImporting(true);
    const result = await importMigrationAction(text);
    setImporting(false);
    if (!result.ok || !result.data) {
      setError(result.ok ? "تعذر تنفيذ الاستيراد" : result.message);
      return;
    }
    setReport(result.data);
    toast({ title: "تم الاستيراد", description: "راجع تقرير الترحيل أدناه.", variant: "success" });
    router.refresh();
  };

  const handleExportBackup = async () => {
    setExporting(true);
    const result = await exportBackupAction();
    setExporting(false);
    if (!result.ok || !result.data) {
      toast({
        title: "تعذر التصدير",
        description: result.ok ? "لم يتم إنشاء نسخة" : result.message,
        variant: "error",
      });
      return;
    }
    downloadJson(result.data.filename, result.data.backup);
    toast({ title: "تم تنزيل النسخة الاحتياطية", variant: "success" });
  };

  const canImport = Boolean(preview) && text.trim().length > 0 && !importing;

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-brand-soft/60 p-3 text-[11px] leading-6 text-brand">
        الاستيراد آمن وقابل للتكرار: يضيف السجلات الناقصة فقط، يتجاوز الموجود
        بنفس المفتاح، ولا يحذف أو يستبدل أي بيانات حالية. راجع المعاينة قبل
        التنفيذ.
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(event) => void handleFile(event.target.files?.[0] ?? null)}
        />
        <Button variant="outline" onClick={() => fileInput.current?.click()}>
          <FileJson className="size-4" />
          اختيار ملف النسخة الاحتياطية
        </Button>
        {filename ? (
          <span className="max-w-52 truncate text-[11px] text-muted">{filename}</span>
        ) : (
          <span className="text-[11px] text-muted">أو الصق محتوى JSON أدناه</span>
        )}
      </div>

      <Textarea
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setPreview(null);
          setReport(null);
          setError(null);
          if (!event.target.value) setFilename(null);
        }}
        placeholder='{"items": {...}, "pcs": {...}, "cos": [...], "log": [...]}'
        className="min-h-32 text-xs"
        dir="ltr"
      />

      {error ? (
        <p className="flex items-start gap-1.5 rounded-lg bg-danger-soft px-3 py-2 text-xs font-semibold text-danger">
          <XCircle className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          onClick={handlePreview}
          disabled={previewing || !text.trim()}
        >
          {previewing ? <Loader2 className="size-4 animate-spin" /> : null}
          معاينة الاستيراد
        </Button>
        <Button onClick={() => setConfirmOpen(true)} disabled={!canImport}>
          {importing ? <Loader2 className="size-4 animate-spin" /> : <UploadCloud className="size-4" />}
          تنفيذ الاستيراد
        </Button>
      </div>

      {preview ? (
        <div className="rounded-xl border border-line p-3">
          <p className="flex items-center gap-1.5 text-xs font-bold text-ink">
            <CheckCircle2 className="size-4 text-success" />
            معاينة الملف
          </p>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {[
              ["باليتات", preview.counts.pallets],
              ["قطع", preview.counts.pieces],
              ["شركات", preview.counts.companies],
              ["حركات", preview.counts.activity],
              ["غير صالح", preview.counts.invalid],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-lg bg-elevated px-2.5 py-2">
                <p className="text-[10px] text-muted">{label}</p>
                <p className="text-sm font-bold text-ink">{formatNumber(value as number)}</p>
              </div>
            ))}
          </div>

          {preview.company_names.length > 0 ? (
            <p className="mt-2 text-[11px] leading-5 text-muted">
              الشركات: {preview.company_names.slice(0, 12).join("، ")}
              {preview.company_names.length > 12 ? "…" : ""}
            </p>
          ) : null}

          {preview.errors.length > 0 ? (
            <details className="mt-2">
              <summary className="cursor-pointer text-[11px] font-semibold text-danger">
                {preview.errors.length} سجل غير صالح لن يُستورد
              </summary>
              <ul className="mt-1 list-disc space-y-0.5 pe-4 text-[10px] text-muted">
                {preview.errors.slice(0, 30).map((item, index) => (
                  <li key={index}>{item.message}</li>
                ))}
              </ul>
            </details>
          ) : null}

          {preview.warnings.length > 0 ? (
            <details className="mt-2">
              <summary className="flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-warn">
                <AlertTriangle className="size-3.5" />
                {preview.warnings.length} تنبيه
              </summary>
              <ul className="mt-1 list-disc space-y-0.5 pe-4 text-[10px] text-muted">
                {preview.warnings.slice(0, 30).map((warning, index) => (
                  <li key={index}>{warning}</li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      ) : null}

      {report ? (
        <div className="space-y-2 rounded-xl border border-success/30 bg-success-soft/40 p-3">
          <p className="flex items-center gap-1.5 text-xs font-bold text-success">
            <CheckCircle2 className="size-4" />
            تقرير الترحيل
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <SectionReport label="الشركات" section={report.companies} />
            <SectionReport label="الباليتات" section={report.pallets} />
            <SectionReport label="القطع" section={report.pieces} />
            <SectionReport label="سجل العمليات" section={report.activity} />
          </div>
        </div>
      ) : null}

      <div className="border-t border-line pt-3">
        <p className="text-xs font-bold text-ink">نسخة احتياطية من قاعدة البيانات الحالية</p>
        <p className="mt-0.5 text-[11px] leading-5 text-muted">
          يصدّر الشركات والباليتات والقطع والسجل والمستخدمين بصيغة JSON v2.
        </p>
        <Button
          variant="outline"
          size="sm"
          className="mt-2"
          onClick={handleExportBackup}
          disabled={exporting}
        >
          {exporting ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
          تنزيل نسخة JSON
        </Button>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={handleImport}
        title="تنفيذ استيراد البيانات"
        description="سيتم إضافة السجلات الناقصة فقط. لا يتم حذف أو استبدال أي بيانات موجودة."
        confirmLabel="نعم، استورد"
        destructive={false}
        loading={importing}
      />
    </div>
  );
}
