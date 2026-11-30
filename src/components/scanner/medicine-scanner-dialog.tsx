"use client";

import {
  AlertTriangle,
  Building2,
  Camera,
  Check,
  ImageUp,
  Loader2,
  MapPin,
  RefreshCw,
  ScanLine,
  Sparkles,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { analyzeMedicineImageAction } from "@/app/actions/scanner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { ScannerField, ScannerResult } from "@/types/scanner";

type Phase =
  | "starting"
  | "ready"
  | "analyzing"
  | "found"
  | "notfound"
  | "error";

const SOURCE_LABELS: Record<string, string> = {
  barcode: "الباركود",
  gs1_ai_10: "باركود GS1",
  gs1_ai_17: "باركود GS1",
  catalog_gtin: "قاعدة البيانات",
  ocr_match: "مطابقة ذكية",
  ocr_name: "نص مقروء",
  ocr_batch_label: "نص مقروء",
  ocr_expiry_label: "نص مقروء",
  not_found: "غير معروف",
};

function confidenceLabel(value: number) {
  return `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%`;
}

function hasAnyValue(result: ScannerResult | null) {
  if (!result) return false;
  return [result.medicine_name, result.batch_code, result.expiry_date, result.gtin].some(
    (field) => Boolean(field.value),
  );
}

function cameraErrorMessage(error: unknown) {
  if (typeof window !== "undefined" && !window.isSecureContext) {
    return "الكاميرا تحتاج اتصالاً آمناً (HTTPS) أو تشغيل الموقع على localhost. يمكنك اختيار صورة من الجهاز.";
  }
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "تم رفض إذن الكاميرا. اسمح بالوصول من إعدادات المتصفح أو اختر صورة من الجهاز.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "لم يتم العثور على كاميرا مناسبة. يمكنك اختيار صورة من الجهاز.";
  }
  if (name === "NotReadableError") {
    return "الكاميرا مستخدمة من تطبيق آخر. أغلق التطبيق الآخر ثم أعد المحاولة.";
  }
  return "تعذر تشغيل الكاميرا. يمكنك اختيار صورة من الجهاز.";
}

export function MedicineScannerDialog({
  open,
  onClose,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  onApply: (result: ScannerResult) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const aliveRef = useRef(false);
  const inFlightRef = useRef(false);

  const [phase, setPhase] = useState<Phase>("starting");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ScannerResult | null>(null);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const startCamera = useCallback(async () => {
    stopCamera();
    setError(null);
    setPhase("starting");

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setPhase("error");
      setError(
        "المتصفح لا يدعم تشغيل الكاميرا. يمكنك اختيار صورة من الجهاز.",
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
      });
      if (!aliveRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => undefined);
      }
      setPhase("ready");
    } catch (cause) {
      if (!aliveRef.current) return;
      setPhase("error");
      setError(cameraErrorMessage(cause));
    }
  }, [stopCamera]);

  const captureBlob = useCallback(async (): Promise<Blob | null> => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.videoWidth === 0) return null;

    const scale = Math.min(1, 1600 / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);

    return new Promise((resolve) => {
      canvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.9);
    });
  }, []);

  const analyzeFrame = useCallback(
    async (source?: Blob) => {
      if (inFlightRef.current || !aliveRef.current) return;
      inFlightRef.current = true;
      setPhase("analyzing");
      setError(null);

      try {
        const blob = source ?? (await captureBlob());
        if (!blob) {
          setPhase("ready");
          return;
        }

        const body = new FormData();
        body.set("image", blob, "scan.jpg");
        const response = await analyzeMedicineImageAction(body);
        if (!aliveRef.current) return;

        if (!response.ok || !response.data) {
          setPhase("notfound");
          setError(response.ok ? "تعذر قراءة نتيجة التحليل." : response.message);
          return;
        }

        setResult(response.data);
        if (hasAnyValue(response.data)) {
          setPhase("found");
        } else {
          setPhase("notfound");
          setError(
            "لم نتعرف على بيانات واضحة. قرّب الكاميرا من اسم الدواء أو الباركود ثم أعد المحاولة.",
          );
        }
      } catch {
        if (!aliveRef.current) return;
        setPhase("notfound");
        setError("تعذر تحليل الصورة. أعد المحاولة أو اختر صورة أخرى.");
      } finally {
        inFlightRef.current = false;
      }
    },
    [captureBlob],
  );

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      stopCamera();
    };
  }, [stopCamera]);

  useEffect(() => {
    if (!open) {
      stopCamera();
      return;
    }
    aliveRef.current = true;
    const timer = window.setTimeout(() => {
      void startCamera();
    }, 0);
    return () => {
      window.clearTimeout(timer);
      aliveRef.current = false;
      stopCamera();
    };
  }, [open, startCamera, stopCamera]);

  useEffect(() => {
    if (!open) return;
    if (phase !== "ready" && phase !== "notfound") return;
    const timer = window.setInterval(() => {
      void analyzeFrame();
    }, 1700);
    return () => window.clearInterval(timer);
  }, [open, phase, analyzeFrame]);

  const rescan = () => {
    setResult(null);
    setError(null);
    if (streamRef.current) {
      setPhase("ready");
    } else {
      void startCamera();
    }
  };

  const statusText = {
    starting: "جاري تشغيل الكاميرا...",
    ready: "وجّه الكاميرا نحو الباركود أو بيانات العلبة",
    analyzing: "جاري تحليل الصورة...",
    found: "تم التعرف على البيانات",
    notfound: "لم يتم التعرف — نعيد المحاولة",
    error: "الكاميرا غير متاحة",
  }[phase];

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="مسح دواء بالكاميرا"
      description="صوّر الباركود أو الجزء الذي يظهر فيه اسم المادة والباتش وتاريخ الانتهاء."
      size="lg"
      footer={
        result ? (
          <>
            <Button variant="outline" onClick={onClose}>
              إغلاق
            </Button>
            <Button variant="secondary" onClick={rescan}>
              <RefreshCw className="size-4" />
              مسح دواء آخر
            </Button>
            <Button
              onClick={() => {
                onApply(result);
                onClose();
              }}
              disabled={!hasAnyValue(result)}
            >
              <Check className="size-4" />
              استخدام البيانات
            </Button>
          </>
        ) : (
          <Button variant="outline" onClick={onClose}>
            إلغاء
          </Button>
        )
      }
    >
      <div className="space-y-3">
        <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-slate-950">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className="h-full w-full object-cover"
          />
          <canvas ref={canvasRef} className="hidden" />

          <div className="pointer-events-none absolute inset-x-8 bottom-1/4 top-1/4 rounded-2xl border-2 border-white/70 shadow-[0_0_0_9999px_rgba(2,6,23,0.35)]" />

          {phase === "starting" || phase === "analyzing" ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/55 text-white">
              <Loader2 className="size-7 animate-spin" />
              <p className="text-sm font-semibold">{statusText}</p>
            </div>
          ) : null}

          {phase === "error" ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/80 px-6 text-center text-white">
              <AlertTriangle className="size-7 text-amber-300" />
              <p className="text-sm font-semibold">تعذر تشغيل الكاميرا</p>
              <p className="text-xs leading-5 text-white/75">{error}</p>
            </div>
          ) : null}

          <div className="absolute inset-x-3 top-3 flex items-center justify-between gap-2">
            <span
              className={cn(
                "rounded-full px-2.5 py-1 text-[11px] font-semibold backdrop-blur",
                phase === "found"
                  ? "bg-emerald-500/90 text-white"
                  : phase === "error"
                    ? "bg-rose-500/90 text-white"
                    : "bg-slate-950/60 text-white",
              )}
            >
              {statusText}
            </span>
            {result?.barcodes.length ? (
              <span className="rounded-full bg-slate-950/60 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur">
                {result.barcodes[0].format}
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void analyzeFrame()}
            disabled={phase === "analyzing" || phase === "starting"}
          >
            {phase === "analyzing" ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Camera className="size-4" />
            )}
            التقاط الآن
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
            disabled={phase === "analyzing"}
          >
            <ImageUp className="size-4" />
            اختيار صورة
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void startCamera()}
            disabled={phase === "starting" || phase === "analyzing"}
          >
            <RefreshCw className="size-4" />
            إعادة تشغيل الكاميرا
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void analyzeFrame(file);
            }}
          />
        </div>

        {phase === "notfound" && error ? (
          <p className="flex items-start gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-xs leading-5 text-amber-700 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            {error}
          </p>
        ) : null}

        {result ? <ScannerReview result={result} /> : null}
      </div>
    </Dialog>
  );
}

function ScannerReview({ result }: { result: ScannerResult }) {
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <ResultField
          label="اسم المادة"
          field={result.medicine_name}
          highlight
        />
        <ResultField label="رقم الباتش" field={result.batch_code} ltr />
        <ResultField label="تاريخ الانتهاء" field={result.expiry_date} ltr />
        <ResultField label="الباركود GTIN" field={result.gtin} ltr />
      </div>

      {result.catalog ? (
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            <Sparkles className="size-4" />
            مطابق لسجل موجود في المخزون
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-emerald-800 dark:text-emerald-200">
            {result.catalog.company_name ? (
              <span className="inline-flex items-center gap-1">
                <Building2 className="size-3.5" />
                {result.catalog.company_name}
              </span>
            ) : null}
            {result.catalog.location_code ? (
              <span className="inline-flex items-center gap-1">
                <MapPin className="size-3.5" />
                <span dir="ltr">{result.catalog.location_code}</span>
              </span>
            ) : null}
          </div>
        </div>
      ) : null}

      {!result.catalog &&
      result.candidates.filter((candidate) => candidate.score >= 0.55).length >
        0 ? (
        <div className="rounded-xl border border-line bg-elevated/60 px-3 py-2.5">
          <p className="text-[11px] font-semibold text-muted">
            أسماء مشابهة موجودة في المخزون
          </p>
          <ul className="mt-1 space-y-1">
            {result.candidates.slice(0, 3).map((candidate) => (
              <li
                key={candidate.item_name}
                className="flex items-center justify-between gap-2 text-xs text-ink"
              >
                <span className="truncate">{candidate.item_name}</span>
                <span className="shrink-0 text-[10px] text-muted">
                  {confidenceLabel(candidate.score)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {result.warnings.length > 0 ? (
        <ul className="space-y-1 rounded-xl bg-amber-500/10 px-3 py-2 text-[11px] leading-5 text-amber-700 dark:text-amber-300">
          {result.warnings.map((warning) => (
            <li key={warning} className="flex items-start gap-1.5">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              {warning}
            </li>
          ))}
        </ul>
      ) : null}

      <p className="flex items-center gap-1.5 text-[10px] text-muted">
        <ScanLine className="size-3.5" />
        زمن التحليل {Math.round(result.elapsed_ms)} مللي ثانية · راجع البيانات
        قبل الحفظ.
      </p>
    </div>
  );
}

function ResultField({
  label,
  field,
  ltr,
  highlight,
}: {
  label: string;
  field: ScannerField;
  ltr?: boolean;
  highlight?: boolean;
}) {
  const source = SOURCE_LABELS[field.source] ?? field.source;
  return (
    <div
      className={cn(
        "rounded-xl border px-3 py-2",
        field.value
          ? "border-line bg-card"
          : "border-dashed border-line bg-elevated/40",
        highlight && field.value ? "border-brand/40 bg-brand-soft/40" : null,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold text-muted">{label}</span>
        {field.value ? (
          <span className="rounded-full bg-elevated px-1.5 py-0.5 text-[10px] font-semibold text-muted">
            {confidenceLabel(field.confidence)}
          </span>
        ) : null}
      </div>
      <p
        className={cn(
          "mt-0.5 truncate text-sm font-bold",
          field.value ? "text-ink" : "text-muted",
          highlight ? "text-base" : null,
        )}
        dir={ltr ? "ltr" : undefined}
        title={field.value ?? undefined}
      >
        {field.value ?? "غير معروف"}
      </p>
      <p className="text-[10px] text-muted">{source}</p>
    </div>
  );
}
