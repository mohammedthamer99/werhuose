import {
  ArrowLeftRight,
  Building2,
  Package,
  PackageMinus,
  PackagePlus,
  Pencil,
  Trash2,
} from "lucide-react";
import { ACTION_LABELS, type ActivityLog } from "@/types/domain";
import { formatDateTime, formatQuantity } from "@/lib/utils";

function iconFor(action: string) {
  switch (action) {
    case "pallet_in":
      return PackagePlus;
    case "pallet_out":
      return PackageMinus;
    case "withdraw":
      return PackageMinus;
    case "move":
      return ArrowLeftRight;
    case "pallet_edit":
    case "piece_edit":
      return Pencil;
    case "piece_in":
      return PackagePlus;
    case "piece_delete":
    case "company_delete":
      return Trash2;
    case "company_in":
    case "company_edit":
      return Building2;
    default:
      return Package;
  }
}

export function ActivityFeed({ rows }: { rows: ActivityLog[] }) {
  if (rows.length === 0) {
    return (
      <div className="px-4 py-8 text-center text-xs text-muted">
        لا توجد حركات بعد.
      </div>
    );
  }

  return (
    <ul className="divide-y divide-line">
      {rows.map((log) => {
        const Icon = iconFor(log.action_type);
        const location = log.destination_location
          ? `${log.source_location ?? "—"} ← ${log.destination_location}`
          : log.source_location;
        return (
          <li key={log.id} className="flex items-start gap-3 px-4 py-3">
            <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-elevated text-muted">
              <Icon className="size-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-ink">
                {ACTION_LABELS[log.action_type] ?? log.action_type}
                {log.item_name ? (
                  <span className="font-medium text-muted"> · {log.item_name}</span>
                ) : null}
              </p>
              <p className="mt-0.5 truncate text-[11px] text-muted">
                {log.company_name ?? "—"}
                {log.batch_code ? ` · ${log.batch_code}` : ""}
                {location ? (
                  <span className="font-mono" dir="ltr"> · {location}</span>
                ) : null}
                {log.quantity !== null
                  ? ` · كمية ${formatQuantity(log.quantity)}`
                  : ""}
              </p>
              <p className="mt-0.5 text-[10px] text-muted/80">
                {formatDateTime(log.created_at)} ·{" "}
                {log.user_name ?? "نظام/ترحيل"}
              </p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
