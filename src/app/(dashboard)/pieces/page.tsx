import type { Metadata } from "next";
import { Suspense } from "react";
import { PiecesFilters } from "@/components/pieces/pieces-filters";
import { PiecesManager } from "@/components/pieces/pieces-manager";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import {
  firstParam,
  pageParam,
  type RawSearchParams,
} from "@/lib/search-params";
import { listCompanies } from "@/services/companies.service";
import { listAllPallets } from "@/services/pallets.service";
import { listPieces } from "@/services/pieces.service";

export const metadata: Metadata = { title: "القطع" };

export default async function PiecesPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const params = await searchParams;
  const user = await requirePermission("materials.view");
  const canCreate = hasPermission(user, "materials.create");
  const canEdit = hasPermission(user, "materials.edit");
  const canDelete = hasPermission(user, "materials.delete");
  const q = firstParam(params, "q") ?? "";
  const company = firstParam(params, "company") ?? "all";
  const page = pageParam(params);

  const [result, companies, pallets] = await Promise.all([
    listPieces({ q, companyId: company, page }),
    listCompanies(),
    listAllPallets(),
  ]);

  const palletIndex = pallets.map((pallet) => ({
    location_code: pallet.location_code,
    item_name: pallet.item_name,
    batch_code: pallet.batch_code,
    company_name: pallet.company_name,
    quantity: pallet.quantity,
    status: pallet.status,
  }));

  return (
    <div>
      <PageHeader
        title="القطع"
        description="مواد مسجلة خارج الباليتات، مع تنبيه فوري عند تكرارها داخل الباليتات."
      />

      <div className="space-y-4">
        <Suspense fallback={<div className="h-16 rounded-2xl border border-line bg-card" />}>
          <PiecesFilters companies={companies} />
        </Suspense>

        <Card>
          <PiecesManager
            rows={result.rows}
            companies={companies}
            palletIndex={palletIndex}
            canCreate={canCreate}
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
