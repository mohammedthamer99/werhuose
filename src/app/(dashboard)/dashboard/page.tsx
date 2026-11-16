import {
  Boxes,
  CalendarClock,
  CircleAlert,
  Grid3X3,
  History,
  Layers,
  Map,
  Package,
  ShieldAlert,
  Undo2,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ActivityFeed } from "@/components/dashboard/activity-feed";
import { StatCard } from "@/components/dashboard/stat-card";
import { ExpiryBadge } from "@/components/ui/expiry-badge";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth";
import { TOTAL_LOCATIONS } from "@/lib/locations";
import { formatNumber } from "@/lib/utils";
import { getDashboardStats } from "@/services/dashboard.service";
import { getRecentActivity } from "@/services/activity-log.service";
import { getExpiringPallets } from "@/services/pallets.service";
import { getExpiringPieces } from "@/services/pieces.service";
import type { ActivityLog } from "@/types/domain";

export const metadata: Metadata = { title: "لوحة التحكم" };

export default async function DashboardPage() {
  const user = await requireUser();

  const [stats, expiringPallets, expiringPieces, recent] = await Promise.all([
    getDashboardStats(),
    getExpiringPallets(6),
    getExpiringPieces(4),
    user.role === "admin"
      ? getRecentActivity(7)
      : Promise.resolve<ActivityLog[]>([]),
  ]);

  const occupancy = Math.round(
    (stats.occupied / TOTAL_LOCATIONS) * 100,
  );

  const expiring = [
    ...expiringPallets.map((pallet) => ({
      key: `p-${pallet.id}`,
      type: "باليت" as const,
      location: pallet.location_code,
      item: pallet.item_name,
      company: pallet.company_name,
      batch: pallet.batch_code,
      quantity: pallet.quantity,
      expiry: pallet.expiry_date,
      href: `/inventory?q=${encodeURIComponent(pallet.location_code)}`,
    })),
    ...expiringPieces.map((piece) => ({
      key: `x-${piece.id}`,
      type: "قطعة" as const,
      location: piece.storage_location ?? "—",
      item: piece.item_name,
      company: piece.company_name,
      batch: piece.batch_code,
      quantity: piece.quantity,
      expiry: piece.expiry_date,
      href: `/pieces?q=${encodeURIComponent(piece.item_name)}`,
    })),
  ]
    .sort((a, b) => String(a.expiry).localeCompare(String(b.expiry)))
    .slice(0, 8);

  return (
    <div>
      <PageHeader
        title={`مرحباً، ${user.full_name}`}
        description="ملخص سريع لحالة المستودع اليوم."
        actions={
          <Link
            href="/warehouse-map"
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-white transition hover:bg-brand/90"
          >
            <Map className="size-4" />
            خريطة المستودع
          </Link>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="الباليتات المشغولة"
          value={formatNumber(stats.occupied)}
          hint={`${occupancy}% من ${formatNumber(TOTAL_LOCATIONS)} موقع`}
          icon={Boxes}
          tone="brand"
        />
        <StatCard
          label="المواقع الفارغة"
          value={formatNumber(stats.empty)}
          hint={`${formatNumber(TOTAL_LOCATIONS)} موقع إجمالي`}
          icon={Grid3X3}
          tone="success"
        />
        <StatCard
          label="سجلات المواد"
          value={formatNumber(stats.materials_count)}
          hint={`${formatNumber(stats.pallets_count)} باليت + ${formatNumber(stats.pieces_count)} قطعة`}
          icon={Layers}
          tone="neutral"
        />
        <StatCard
          label="إجمالي الكميات"
          value={formatNumber(stats.total_quantity)}
          hint={`باليتات ${formatNumber(stats.pallets_quantity)} · قطع ${formatNumber(stats.pieces_quantity)}`}
          icon={Package}
          tone="purple"
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="إشغال المستودع"
            description="نسبة المواقع المشغولة من إجمالي المواقع"
          />
          <div className="p-4 sm:p-5">
            <div className="flex items-end justify-between gap-3">
              <p className="text-3xl font-extrabold text-ink">{occupancy}%</p>
              <p className="text-xs text-muted">
                {formatNumber(stats.occupied)} مشغول ·{" "}
                {formatNumber(stats.empty)} فارغ
              </p>
            </div>
            <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-elevated">
              <div
                className="h-full rounded-full bg-brand transition-all"
                style={{ width: `${Math.min(100, Math.max(0, occupancy))}%` }}
              />
            </div>

            <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Link
                href="/inventory?status=hold"
                className="rounded-xl border border-line px-3 py-2.5 transition hover:border-warn/40 hover:bg-warn-soft/40"
              >
                <p className="flex items-center gap-1.5 text-[11px] text-muted">
                  <ShieldAlert className="size-3.5 text-warn" />
                  محجوز
                </p>
                <p className="mt-1 text-lg font-bold text-ink">
                  {formatNumber(stats.hold_count)}
                </p>
              </Link>
              <Link
                href="/inventory?status=ret"
                className="rounded-xl border border-line px-3 py-2.5 transition hover:border-purple/40 hover:bg-purple-soft/40"
              >
                <p className="flex items-center gap-1.5 text-[11px] text-muted">
                  <Undo2 className="size-3.5 text-purple" />
                  مسترجع
                </p>
                <p className="mt-1 text-lg font-bold text-ink">
                  {formatNumber(stats.ret_count)}
                </p>
              </Link>
              <Link
                href="/inventory?expiry=soon30"
                className="rounded-xl border border-line px-3 py-2.5 transition hover:border-warn/40 hover:bg-warn-soft/40"
              >
                <p className="flex items-center gap-1.5 text-[11px] text-muted">
                  <CalendarClock className="size-3.5 text-warn" />
                  قريب الانتهاء
                </p>
                <p className="mt-1 text-lg font-bold text-ink">
                  {formatNumber(stats.expiring_count)}
                </p>
              </Link>
              <Link
                href="/inventory?expiry=expired"
                className="rounded-xl border border-line px-3 py-2.5 transition hover:border-danger/40 hover:bg-danger-soft/40"
              >
                <p className="flex items-center gap-1.5 text-[11px] text-muted">
                  <CircleAlert className="size-3.5 text-danger" />
                  منتهي الصلاحية
                </p>
                <p className="mt-1 text-lg font-bold text-ink">
                  {formatNumber(stats.expired_count)}
                </p>
              </Link>
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader
            title="قريب من انتهاء الصلاحية"
            description="خلال 30 يوماً أو منتهية"
            action={
              <Link href="/inventory?expiry=soon30" className="text-[11px] font-semibold text-brand">
                عرض المخزون
              </Link>
            }
          />
          {expiring.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-muted">
              لا توجد مواد قريبة من الانتهاء.
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {expiring.map((item) => (
                <li key={item.key}>
                  <Link
                    href={item.href}
                    className="flex items-start justify-between gap-2 px-4 py-2.5 transition hover:bg-elevated/50"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-ink">
                        {item.item}
                      </p>
                      <p className="mt-0.5 truncate text-[10px] text-muted">
                        <Badge tone={item.type === "باليت" ? "brand" : "purple"}>
                          {item.type}
                        </Badge>{" "}
                        <span dir="ltr">{item.location}</span> ·{" "}
                        {item.company ?? "—"}
                      </p>
                    </div>
                    <ExpiryBadge expiry={item.expiry} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-4">
        {user.role === "admin" ? (
          <Card>
            <CardHeader
              title="أحدث العمليات"
              description="آخر الحركات المسجلة داخل المستودع"
              action={
                <Link href="/activity-log" className="flex items-center gap-1 text-[11px] font-semibold text-brand">
                  <History className="size-3.5" />
                  السجل الكامل
                </Link>
              }
            />
            <ActivityFeed rows={recent} />
          </Card>
        ) : (
          <Card>
            <CardHeader title="اختصارات سريعة" description="أكثر الصفحات استخداماً" />
            <div className="grid grid-cols-1 gap-2 p-4 sm:grid-cols-3">
              <Link
                href="/inventory"
                className="flex items-center gap-2 rounded-xl border border-line px-3 py-3 text-xs font-semibold text-ink transition hover:border-brand/30 hover:bg-brand-soft/40"
              >
                <Boxes className="size-4 text-brand" />
                تصفح المخزون
              </Link>
              <Link
                href="/pieces"
                className="flex items-center gap-2 rounded-xl border border-line px-3 py-3 text-xs font-semibold text-ink transition hover:border-brand/30 hover:bg-brand-soft/40"
              >
                <Package className="size-4 text-purple" />
                إدارة القطع
              </Link>
              <Link
                href="/warehouse-map"
                className="flex items-center gap-2 rounded-xl border border-line px-3 py-3 text-xs font-semibold text-ink transition hover:border-brand/30 hover:bg-brand-soft/40"
              >
                <Map className="size-4 text-success" />
                خريطة المستودع
              </Link>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
