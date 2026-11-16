import { Warehouse } from "lucide-react";
import { cn } from "@/lib/utils";
import { APP_NAME } from "@/lib/constants";

export function Logo({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand text-white shadow-xs">
        <Warehouse className="size-5" />
      </div>
      {!compact ? (
        <div className="leading-tight">
          <p className="text-sm font-extrabold text-ink">{APP_NAME}</p>
          <p className="text-[10px] font-medium text-muted">إدارة المستودع</p>
        </div>
      ) : null}
    </div>
  );
}
