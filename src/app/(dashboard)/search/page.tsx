import {
  ArrowLeft,
  Building2,
  Layers,
  Package,
  Search,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/pallets/status-badge";
import { requireUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { getPalletItems, palletItemsTitle } from "@/lib/pallet-items";
import { firstParam, type RawSearchParams } from "@/lib/search-params";
import { formatNumber, formatQuantity } from "@/lib/utils";
import { globalSearch } from "@/services/search.service";

export const metadata: Metadata = { title: "البحث" };

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  const q = firstParam(params, "q") ?? "";
  const results = await globalSearch(q, user);
  const palletRows = results.pallets?.rows ?? [];
  const pieceRows = results.pieces?.rows ?? [];
  const palletsTotal = results.pallets?.total ?? 0;
  const piecesTotal = results.pieces?.total ?? 0;
  const hasAnyResult = palletsTotal > 0 || piecesTotal > 0;
  const canInventory = hasPermission(user, "inventory.view");
  const canPieces = hasPermission(user, "materials.view");
  const hasSections = canInventory || canPieces;

  return (
    <div>
      <PageHeader
        title="نتائج البحث"
        description={
          results.q
            ? `البحث عن «${results.q}» في المخزون والقطع.`
            : "ابحث في المخزون والقطع معاً من شريط البحث بالأعلى."
        }
      />

      {!results.q ? (
        <Card>
          <EmptyState
            icon={Search}
            title="اكتب كلمة للبحث"
            description="يشمل البحث أسماء المواد، الشركات، أكواد الباتش، والمواقع في المخزون والقطع."
          />
        </Card>
      ) : !hasSections ? (
        <Card>
          <EmptyState
            icon={Search}
            title="لا تملك صلاحية البحث"
            description="تحتاج صلاحية عرض المخزون أو المواد لعرض النتائج."
          />
        </Card>
      ) : !hasAnyResult ? (
        <Card>
          <EmptyState
            icon={Search}
            title="لا توجد نتائج"
            description={`لم يتم العثور على نتائج لـ «${results.q}» في المخزون ولا في القطع.`}
          />
        </Card>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            {canInventory ? (
              <Link
                href={`/inventory?q=${encodeURIComponent(results.q)}`}
                className="flex items-center gap-3 rounded-2xl border border-line bg-card p-4 shadow-xs transition hover:border-brand/40 hover:bg-brand-soft/30"
              >
                <div className="flex size-10 items-center justify-center rounded-xl bg-brand-soft text-brand">
                  <Layers className="size-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-muted">
                    في المخزون (الباليتات)
                  </p>
                  <p className="mt-0.5 text-xl font-extrabold text-ink">
                    {formatNumber(palletsTotal)}
                  </p>
                </div>
              </Link>
            ) : null}
            {canPieces ? (
              <Link
                href={`/pieces?q=${encodeURIComponent(results.q)}`}
                className="flex items-center gap-3 rounded-2xl border border-line bg-card p-4 shadow-xs transition hover:border-purple/40 hover:bg-purple-soft/30"
              >
                <div className="flex size-10 items-center justify-center rounded-xl bg-purple-soft text-purple">
                  <Package className="size-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-muted">
                    في قسم القطع
                  </p>
                  <p className="mt-0.5 text-xl font-extrabold text-ink">
                    {formatNumber(piecesTotal)}
                  </p>
                </div>
              </Link>
            ) : null}
          </div>

          {canInventory ? (
            <Card>
              <CardHeader
                title="نتائج المخزون (الباليتات)"
                description={`${formatNumber(palletsTotal)} نتيجة مطابقة`}
                action={
                  palletsTotal > 0 ? (
                    <Link
                      href={`/inventory?q=${encodeURIComponent(results.q)}`}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand hover:underline"
                    >
                      عرض كل النتائج
                      <ArrowLeft className="size-3.5" />
                    </Link>
                  ) : null
                }
              />
              {palletRows.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-muted">
                  لا توجد باليتات مطابقة في المخزون.
                </div>
              ) : (
                <ul className="divide-y divide-line">
                  {palletRows.map((pallet) => (
                    <li key={pallet.id}>
                      <Link
                        href={`/inventory?q=${encodeURIComponent(pallet.location_code)}`}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition hover:bg-elevated/40"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className="rounded-lg bg-brand-soft px-2 py-0.5 font-mono text-[11px] font-bold text-brand"
                              dir="ltr"
                            >
                              {pallet.location_code}
                            </span>
                            <p className="truncate text-xs font-bold text-ink">
                              {palletItemsTitle(pallet)}
                            </p>
                            <StatusBadge status={pallet.status} />
                          </div>
                          <p className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                            {pallet.company_name ? (
                              <span className="inline-flex items-center gap-1">
                                <Building2 className="size-3" />
                                {pallet.company_name}
                              </span>
                            ) : null}
                            {getPalletItems(pallet).length > 1 ? (
                              <span>
                                المواد:{" "}
                                {getPalletItems(pallet)
                                  .map((item) => item.item_name)
                                  .join(" + ")}
                              </span>
                            ) : pallet.batch_code ? (
                              <span dir="ltr">باتش: {pallet.batch_code}</span>
                            ) : null}
                          </p>
                        </div>
                        <div className="text-left">
                          <p className="text-[10px] text-muted">الكمية</p>
                          <p className="text-xs font-bold text-ink">
                            {pallet.quantity === null
                              ? "—"
                              : formatQuantity(pallet.quantity)}
                          </p>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ) : null}

          {canPieces ? (
            <Card>
              <CardHeader
                title="نتائج قسم القطع"
                description={`${formatNumber(piecesTotal)} نتيجة مطابقة`}
                action={
                  piecesTotal > 0 ? (
                    <Link
                      href={`/pieces?q=${encodeURIComponent(results.q)}`}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-purple hover:underline"
                    >
                      عرض كل النتائج
                      <ArrowLeft className="size-3.5" />
                    </Link>
                  ) : null
                }
              />
              {pieceRows.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-muted">
                  لا توجد قطع مطابقة.
                </div>
              ) : (
                <ul className="divide-y divide-line">
                  {pieceRows.map((piece) => (
                    <li key={piece.id}>
                      <Link
                        href={`/pieces?q=${encodeURIComponent(piece.item_name)}`}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition hover:bg-elevated/40"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate text-xs font-bold text-ink">
                              {piece.item_name}
                            </p>
                            {piece.storage_location ? (
                              <Badge tone="purple" className="font-mono" >
                                <span dir="ltr">{piece.storage_location}</span>
                              </Badge>
                            ) : null}
                          </div>
                          <p className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                            {piece.company_name ? (
                              <span className="inline-flex items-center gap-1">
                                <Building2 className="size-3" />
                                {piece.company_name}
                              </span>
                            ) : null}
                            {piece.batch_code ? (
                              <span dir="ltr">باتش: {piece.batch_code}</span>
                            ) : null}
                          </p>
                        </div>
                        <div className="text-left">
                          <p className="text-[10px] text-muted">الكمية</p>
                          <p className="text-xs font-bold text-ink">
                            {piece.quantity === null
                              ? "—"
                              : formatQuantity(piece.quantity)}
                          </p>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ) : null}
        </div>
      )}
    </div>
  );
}
