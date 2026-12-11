"use client";

import { FileSpreadsheet, Loader2 } from "lucide-react";
import { useState } from "react";
import { pushInventoryToSheetAction } from "@/app/actions/reports";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

export function GoogleSheetsButton({
  label = "سحب الكشف إلى Google Sheets",
  variant = "outline",
  size = "sm",
}: {
  label?: string;
  variant?: "primary" | "secondary" | "outline" | "ghost" | "danger";
  size?: "sm" | "md" | "icon";
}) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);

  const handleClick = async () => {
    setLoading(true);
    const result = await pushInventoryToSheetAction();
    setLoading(false);

    if (!result.ok) {
      toast({
        title: "تعذر السحب إلى Google Sheets",
        description: result.message,
        variant: "error",
      });
      return;
    }

    toast({
      title: result.message ?? "تم سحب الكشف إلى Google Sheets",
      description: result.data ? `عدد الصفوف: ${result.data.rows}` : undefined,
      variant: "success",
    });
  };

  return (
    <Button variant={variant} size={size} onClick={handleClick} disabled={loading}>
      {loading ? (
        <Loader2 className="size-3.5 animate-spin" />
      ) : (
        <FileSpreadsheet className="size-3.5" />
      )}
      {label}
    </Button>
  );
}
