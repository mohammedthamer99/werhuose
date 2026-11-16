import { EmptyState } from "@/components/ui/empty-state";
import { History } from "lucide-react";
import {
  ACTION_LABELS,
  type ActivityLog,
} from "@/types/domain";
import { formatDateTime, formatQuantity } from "@/lib/utils";

export function ActivityTable({ rows }: { rows: ActivityLog[] }) {
  if (rows.length === 0) {
    return (
      <EmptyState
        icon={History}
        title="لا توجد حركات"
        description="لم يتم تسجيل أي عملية مطابقة للفلاتر الحالية."
      />
    );
  }

  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-right text-xs">
          <thead>
            <tr className="border-b border-line bg-elevated/60 text-[11px] text-muted">
              <th className="px-4 py-2.5 font-semibold">التاريخ</th>
              <th className="px-3 py-2.5 font-semibold">العملية</th>
              <th className="px-3 py-2.5 font-semibold">المادة</th>
              <th className="px-3 py-2.5 font-semibold">الشركة</th>
              <th className="px-3 py-2.5 font-semibold">الموقع</th>
              <th className="px-3 py-2.5 font-semibold">الكمية</th>
              <th className="px-3 py-2.5 font-semibold">المستخدم</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((log) => (
              <tr key={log.id} className="transition hover:bg-elevated/40">
                <td className="whitespace-nowrap px-4 py-2.5 text-muted">
                  {formatDateTime(log.created_at)}
                </td>
                <td className="px-3 py-2.5">
                  <span className="rounded-md bg-elevated px-1.5 py-0.5 text-[10px] font-bold text-ink">
                    {ACTION_LABELS[log.action_type] ?? log.action_type}
                  </span>
                </td>
                <td className="max-w-48 px-3 py-2.5">
                  <p className="truncate font-semibold text-ink">{log.item_name ?? "—"}</p>
                  {log.batch_code ? (
                    <p className="truncate font-mono text-[10px] text-muted">{log.batch_code}</p>
                  ) : null}
                </td>
                <td className="max-w-36 px-3 py-2.5 truncate text-muted">
                  {log.company_name ?? "—"}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-muted" dir="ltr">
                  {log.destination_location
                    ? `${log.source_location ?? "—"} → ${log.destination_location}`
                    : log.source_location ?? "—"}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-muted">
                  {log.quantity === null ? "—" : formatQuantity(log.quantity)}
                  {log.remaining_quantity !== null ? (
                    <span className="text-[10px]"> (متبقي {formatQuantity(log.remaining_quantity)})</span>
                  ) : null}
                </td>
                <td className="px-3 py-2.5 text-muted">
                  {log.user_name ?? "نظام/ترحيل"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="divide-y divide-line md:hidden">
        {rows.map((log) => (
          <li key={log.id} className="p-4">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-bold text-ink">
                {ACTION_LABELS[log.action_type] ?? log.action_type}
              </p>
              <span className="text-[10px] text-muted">{formatDateTime(log.created_at)}</span>
            </div>
            <p className="mt-1 truncate text-[11px] text-muted">
              {log.item_name ?? "—"} · {log.company_name ?? "—"}
            </p>
            <p className="mt-0.5 font-mono text-[10px] text-muted" dir="ltr">
              {log.destination_location
                ? `${log.source_location ?? "—"} → ${log.destination_location}`
                : log.source_location ?? "—"}
            </p>
            <p className="mt-1 text-[10px] text-muted">
              الكمية: {log.quantity === null ? "—" : formatQuantity(log.quantity)}
              {log.remaining_quantity !== null
                ? ` · متبقي ${formatQuantity(log.remaining_quantity)}`
                : ""}
              {" · "}
              {log.user_name ?? "نظام/ترحيل"}
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}
