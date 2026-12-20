"use client";

import { ChevronLeft, PackageSearch } from "lucide-react";
import { useState } from "react";
import { ExpiryBadge } from "@/components/ui/expiry-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PalletDetailsDrawer } from "@/components/pallets/pallet-details-drawer";
import { StatusBadge } from "@/components/pallets/status-badge";
import { StickerBadge } from "@/components/pallets/sticker-badge";
import { formatQuantity } from "@/lib/utils";
import type { Company, Pallet } from "@/types/domain";

export function InventoryTable({
  rows,
  companies,
  canEdit = false,
  canDelete = false,
}: {
  rows: Pallet[];
  companies: Company[];
  canEdit?: boolean;
  canDelete?: boolean;
}) {
  const [selected, setSelected] = useState<Pallet | null>(null);
  const companyNames = companies.map((company) => company.name);

  if (rows.length === 0) {
    return (
      <EmptyState
        icon={PackageSearch}
        title="لا توجد باليتات مطابقة"
        description="جرّب تغيير كلمات البحث أو الفلاتر، أو أضف باليتاً جديداً."
      />
    );
  }

  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[860px] border-collapse text-right">
          <thead>
            <tr className="border-b border-line bg-elevated/60 text-[11px] font-bold text-muted">
              <th className="px-4 py-2.5 font-semibold">الموقع</th>
              <th className="px-4 py-2.5 font-semibold">الشركة</th>
              <th className="px-4 py-2.5 font-semibold">المادة</th>
              <th className="px-4 py-2.5 font-semibold">الباتش</th>
              <th className="px-4 py-2.5 font-semibold">الكمية</th>
              <th className="px-4 py-2.5 font-semibold">الحالة</th>
              <th className="px-4 py-2.5 font-semibold">الانتهاء</th>
              <th className="w-20 px-4 py-2.5" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((pallet) => (
              <tr
                key={pallet.id}
                className="group cursor-pointer transition hover:bg-elevated/50"
                onClick={() => setSelected(pallet)}
              >
                <td className="px-4 py-2.5">
                  <span
                    className="rounded-md bg-elevated px-2 py-1 font-mono text-[11px] font-bold text-brand"
                    dir="ltr"
                  >
                    {pallet.location_code}
                  </span>
                </td>
                <td className="max-w-40 truncate px-4 py-2.5 text-xs text-muted">
                  {pallet.company_name ?? "—"}
                </td>
                <td className="max-w-52 truncate px-4 py-2.5 text-xs font-semibold text-ink">
                  {pallet.item_name}
                </td>
                <td className="px-4 py-2.5 font-mono text-[11px] text-muted" dir="ltr">
                  {pallet.batch_code ?? "—"}
                </td>
                <td className="px-4 py-2.5 text-xs font-bold text-ink">
                  {formatQuantity(pallet.quantity)}
                </td>
                <td className="px-4 py-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge status={pallet.status} />
                    {pallet.has_sticker ? <StickerBadge /> : null}
                  </div>
                </td>
                <td className="px-4 py-2.5">
                  <ExpiryBadge expiry={pallet.expiry_date} />
                </td>
                <td className="px-4 py-2.5">
                  <span className="flex items-center justify-end gap-1 text-[11px] font-semibold text-brand opacity-0 transition group-hover:opacity-100">
                    تفاصيل
                    <ChevronLeft className="size-3.5" />
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="divide-y divide-line md:hidden">
        {rows.map((pallet) => (
          <button
            key={pallet.id}
            type="button"
            onClick={() => setSelected(pallet)}
            className="flex w-full items-start gap-3 px-4 py-3 text-right transition active:bg-elevated"
          >
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft font-mono text-[10px] font-bold text-brand" dir="ltr">
              {pallet.position_number}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-sm font-bold text-ink">{pallet.item_name}</p>
                <span className="shrink-0 font-mono text-[10px] text-muted" dir="ltr">
                  {pallet.location_code}
                </span>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-muted">
                {pallet.company_name ?? "—"}
                {pallet.batch_code ? ` · ${pallet.batch_code}` : ""}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <StatusBadge status={pallet.status} />
                {pallet.has_sticker ? <StickerBadge /> : null}
                <ExpiryBadge expiry={pallet.expiry_date} />
                <span className="text-[11px] font-bold text-ink">
                  {formatQuantity(pallet.quantity)}
                </span>
              </div>
            </div>
            <ChevronLeft className="mt-1 size-4 shrink-0 text-muted" />
          </button>
        ))}
      </div>

      <PalletDetailsDrawer
        pallet={selected}
        companies={companyNames}
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        canEdit={canEdit}
        canDelete={canDelete}
      />
    </>
  );
}
