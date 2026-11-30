"use client";

import { FileSpreadsheet, Loader2 } from "lucide-react";
import { useState } from "react";
import { exportInventoryExcelAction } from "@/app/actions/reports";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

export function ExcelExportButton({
  variant = "outline",
  size = "md",
  label = "تصدير Excel",
  className,
}: {
  variant?: "primary" | "secondary" | "outline" | "ghost";
  size?: "sm" | "md";
  label?: string;
  className?: string;
}) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);

  const handleExport = async () => {
    setLoading(true);
    const result = await exportInventoryExcelAction();
    setLoading(false);

    if (!result.ok || !result.data) {
      toast({
        title: "تعذر إنشاء ملف Excel",
        description: result.ok ? "لم يتم إنشاء الملف" : result.message,
        variant: "error",
      });
      return;
    }

    const { base64, filename, contentType } = result.data;
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }

    const buffer = new ArrayBuffer(bytes.length);
    new Uint8Array(buffer).set(bytes);
    const blob = new Blob([buffer], { type: contentType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    toast({
      title: "تم تنزيل ملف Excel",
      description: "يمكنك فتحه مباشرة في Excel أو Google Sheets.",
      variant: "success",
    });
  };

  return (
    <Button
      variant={variant}
      size={size}
      className={className}
      onClick={handleExport}
      disabled={loading}
    >
      {loading ? (
        <Loader2 className="size-4 animate-spin" />
      ) : (
        <FileSpreadsheet className="size-4" />
      )}
      {loading ? "جارٍ الإنشاء..." : label}
    </Button>
  );
}
