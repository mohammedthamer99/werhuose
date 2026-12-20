"use client";

import {
  Boxes,
  Building2,
  CalendarClock,
  Download,
  History,
  Loader2,
  Package,
} from "lucide-react";
import { useState } from "react";
import { exportReportAction } from "@/app/actions/reports";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { downloadCsv } from "@/lib/download";

type ReportKind = "inventory" | "pieces" | "activity" | "companies" | "expiring";

const REPORT_ICONS = {
  inventory: Boxes,
  pieces: Package,
  activity: History,
  companies: Building2,
  expiring: CalendarClock,
} as const;

export function ReportCard({
  kind,
  title,
  description,
  canExport = false,
}: {
  kind: ReportKind;
  title: string;
  description: string;
  canExport?: boolean;
}) {
  const Icon = REPORT_ICONS[kind];
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);

  const handleExport = async () => {
    setLoading(true);
    const result = await exportReportAction(kind);
    setLoading(false);
    if (!result.ok || !result.data) {
      toast({
        title: "تعذر إنشاء التقرير",
        description: result.ok ? "لم يتم إنشاء ملف" : result.message,
        variant: "error",
      });
      return;
    }
    downloadCsv(result.data.filename, result.data.csv);
    toast({ title: "تم تنزيل التقرير", variant: "success" });
  };

  return (
    <div className="flex flex-col rounded-2xl border border-line bg-card p-4 shadow-xs">
      <div className="flex size-10 items-center justify-center rounded-xl bg-brand-soft text-brand">
        <Icon className="size-5" />
      </div>
      <h3 className="mt-3 text-sm font-bold text-ink">{title}</h3>
      <p className="mt-1 flex-1 text-xs leading-6 text-muted">{description}</p>
      {canExport ? (
        <Button
          variant="outline"
          size="sm"
          className="mt-3 self-start"
          onClick={handleExport}
          disabled={loading}
        >
          {loading ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
          تنزيل CSV
        </Button>
      ) : (
        <p className="mt-3 text-[10px] text-muted">
          تصدير التقارير يتطلب صلاحية تصدير التقارير.
        </p>
      )}
    </div>
  );
}
