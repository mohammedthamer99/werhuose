"use client";

import { Download, Loader2 } from "lucide-react";
import { useState } from "react";
import { exportReportAction } from "@/app/actions/reports";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { downloadCsv } from "@/lib/download";

export function ActivityExportButton() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);

  const handleExport = async () => {
    setLoading(true);
    const result = await exportReportAction("activity");
    setLoading(false);
    if (!result.ok || !result.data) {
      toast({
        title: "تعذر التصدير",
        description: result.ok ? "لم يتم إنشاء ملف" : result.message,
        variant: "error",
      });
      return;
    }
    downloadCsv(result.data.filename, result.data.csv);
    toast({ title: "تم تصدير السجل", variant: "success" });
  };

  return (
    <Button variant="outline" onClick={handleExport} disabled={loading}>
      {loading ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
      تصدير السجل
    </Button>
  );
}
