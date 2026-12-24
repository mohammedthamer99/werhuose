import { Map } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { InventoryFilters } from "@/components/inventory/inventory-filters";
import { InventoryTable } from "@/components/inventory/inventory-table";
import { AddPalletButton } from "@/components/pallets/add-pallet-button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { Pagination } from "@/components/ui/pagination";
import {
  firstParam,
  pageParam,
  type RawSearchParams,
} from "@/lib/search-params";
import { formatNumber } from "@/lib/utils";
import { listCompanies } from "@/services/companies.service";
import type { ExpiryFilter, PalletSort } from "@/services/pallets.service";
import { listPallets } from "@/services/pallets.service";
import type { PalletStatus } from "@/types/database.types";

export const metadata: Metadata = { title: "الباليتات" };

const STATUSES: (PalletStatus | "all")[] = ["all", "normal", "hold", "ret"];
const EXPIRY: ExpiryFilter[] = ["all", "expired", "soon30", "soon7", "none"];
const SORTS: PalletSort[] = [
  "location_asc",
  "location_desc",
  "expiry_asc",
  "expiry_desc",
  "updated_desc",
  "item_asc",
];

function pick<T extends string>(value: string | undefined, allowed: T[], fallback: T): T {
  return value && (allowed as string[]).includes(value) ? (value as T) : fallback;
}

export default async function PalletsPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const user = await requirePermission("inventory.view");
  const canCreate = hasPermission(user, "inventory.create");
  const canEdit = hasPermission(user, "inventory.edit");
  const canDelete = hasPermission(user, "inventory.delete");
  const params = await searchParams;
  const q = firstParam(params, "q") ?? "";
  const status = pick(firstParam(params, "status"), STATUSES, "all");
  const company = firstParam(params, "company") ?? "all";
  const expiry = pick(firstParam(params, "expiry"), EXPIRY, "all");
  const sort = pick(firstParam(params, "sort"), SORTS, "location_asc");
  const page = pageParam(params);

  const [result, companies] = await Promise.all([
    listPallets({ q, status, companyId: company, expiry, sort, page }),
    listCompanies(),
  ]);

  return (
    <div>
      <PageHeader
        title="إدارة الباليتات"
        description="أضف الباليتات وعدّل بياناتها، أو انتقل إلى الخريطة لإدارة المواقع."
        actions={
          <>
            <Link
              href="/warehouse-map"
              className="hidden h-10 items-center justify-center gap-2 rounded-xl border border-line bg-card px-4 text-sm font-semibold text-ink transition hover:bg-elevated sm:inline-flex"
            >
              <Map className="size-4" />
              خريطة المستودع
            </Link>
            {canCreate ? (
              <AddPalletButton companies={companies.map((item) => item.name)} />
            ) : null}
          </>
        }
      />

      <div className="space-y-4">
        <div className="rounded-2xl border border-brand/20 bg-brand-soft/50 px-4 py-3 text-xs leading-6 text-brand">
          الموقع يتكون من الصف + رقم الموقع (1–54) + الدور. الصفان A وK بأربعة أدوار،
          وبقية الصفوف بخمسة أدوار. لا يمكن تسجيل باليتين في الموقع نفسه.
        </div>

        <Suspense fallback={<div className="h-16 rounded-2xl border border-line bg-card" />}>
          <InventoryFilters companies={companies} />
        </Suspense>

        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <p className="text-xs font-semibold text-muted">
              {formatNumber(result.total)} باليت
            </p>
            <Link href="/warehouse-map" className="flex items-center gap-1 text-[11px] font-semibold text-brand sm:hidden">
              <Map className="size-3.5" />
              خريطة المستودع
            </Link>
          </div>
          <InventoryTable
            rows={result.rows}
            companies={companies}
            canEdit={canEdit}
            canDelete={canDelete}
          />
          <Suspense fallback={null}>
            <Pagination
              page={result.page}
              pageCount={result.pageCount}
              total={result.total}
              pageSize={result.pageSize}
            />
          </Suspense>
        </Card>
      </div>
    </div>
  );
}
