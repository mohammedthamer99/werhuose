"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div className="w-full max-w-md rounded-2xl border border-line bg-card p-6 text-center shadow-xs">
        <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-danger-soft text-danger">
          <AlertTriangle className="size-6" />
        </div>
        <h2 className="text-base font-bold text-ink">تعذر تحميل البيانات</h2>
        <p className="mt-1.5 text-xs leading-6 text-muted">
          {error.message ||
            "حدث خطأ غير متوقع. تحقق من اتصال قاعدة البيانات ثم أعد المحاولة."}
        </p>
        <Button onClick={reset} className="mt-4">
          <RotateCcw className="size-4" />
          إعادة المحاولة
        </Button>
      </div>
    </div>
  );
}
