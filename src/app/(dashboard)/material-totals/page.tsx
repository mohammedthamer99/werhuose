import type { Metadata } from "next";
import { Boxes, Layers, Package, Sigma } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { requirePermission } from "@/lib/auth";
import { formatNumber } from "@/lib/utils";
import { getMaterialTotals } from "@/services/material-totals.service";
import { MaterialTotalsFilters } from "@/components/material-totals/material-totals-filters";

export const metadata: Metadata = { title: "مجموع المواد" };

function Stat({ label, value, icon: Icon }: { label: string; value: string; icon: typeof Boxes }) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold text-muted">{label}</p>
          <p className="mt-1 text-2xl font-bold text-ink">{value}</p>
        </div>
        <div className="flex size-10 items-center justify-center rounded-xl bg-brand-soft text-brand">
          <Icon className="size-5" />
        </div>
      </div>
    </Card>
  );
}

export default async function MaterialTotalsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; company?: string }>;
}) {
  await requirePermission("inventory.view");
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q : "";
  const company = typeof params.company === "string" ? params.company : "all";
  const { rows, totals, companies } = await getMaterialTotals({ q, companyId: company });

  return (
    <div>
      <PageHeader
        title="مجموع المواد"
        description="إجمالي كميات كل مادة مجمّعة حسب المادة والباج من جميع الباليتات والقطع."
      />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="عدد المواد/الباج" value={formatNumber(totals.materials)} icon={Boxes} />
        <Stat label="كمية الباليتات" value={formatNumber(totals.pallet_quantity)} icon={Layers} />
        <Stat label="كمية القطع" value={formatNumber(totals.piece_quantity)} icon={Package} />
        <Stat label="الكمية الكلية" value={formatNumber(totals.total_quantity)} icon={Sigma} />
      </div>

      <MaterialTotalsFilters companies={companies} />

      <Card>
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          <p className="text-xs font-semibold text-muted">
            {formatNumber(rows.length)} نتيجة
          </p>
          <p className="text-[11px] text-muted">
            التجميع حسب: اسم المادة + رقم الباج.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-line bg-elevated/40 text-right text-[11px] font-semibold text-muted">
                <th className="px-4 py-3">المادة</th>
                <th className="px-4 py-3">الباج</th>
                <th className="px-4 py-3">كمية الباليتات</th>
                <th className="px-4 py-3">كمية القطع</th>
                <th className="px-4 py-3">الكمية الكلية</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-sm text-muted">
                    لا توجد نتائج مطابقة.
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.key} className="border-b border-line last:border-b-0 hover:bg-elevated/30">
                    <td className="px-4 py-3 font-semibold text-ink">{row.item_name}</td>
                    <td className="px-4 py-3 font-mono text-ink" dir="ltr">{row.batch_code || "—"}</td>
                    <td className="px-4 py-3 text-ink">{formatNumber(row.pallet_quantity)}</td>
                    <td className="px-4 py-3 text-ink">{formatNumber(row.piece_quantity)}</td>
                    <td className="px-4 py-3 font-bold text-brand">{formatNumber(row.total_quantity)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
