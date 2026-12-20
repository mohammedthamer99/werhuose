import type { Metadata } from "next";
import { Suspense } from "react";
import { ActivityExportButton } from "@/components/activity-log/activity-export-button";
import { ActivityFilters } from "@/components/activity-log/activity-filters";
import { ActivityTable } from "@/components/activity-log/activity-table";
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
import { listActivityLogs } from "@/services/activity-log.service";
import { listCompanies } from "@/services/companies.service";
import { listProfileOptions } from "@/services/profiles.service";
import { formatNumber } from "@/lib/utils";

export const metadata: Metadata = { title: "سجل العمليات" };

export default async function ActivityLogPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const user = await requirePermission("activity_log.view");
  const canExport = hasPermission(user, "activity_log.export");
  const params = await searchParams;

  const filters = {
    q: firstParam(params, "q") ?? "",
    action: firstParam(params, "action") ?? "all",
    companyId: firstParam(params, "company") ?? "all",
    userId: firstParam(params, "user") ?? "all",
    dateFrom: firstParam(params, "from") ?? undefined,
    dateTo: firstParam(params, "to") ?? undefined,
    page: pageParam(params),
  };

  const [result, companies, users] = await Promise.all([
    listActivityLogs(filters),
    listCompanies(),
    listProfileOptions(),
  ]);

  return (
    <div>
      <PageHeader
        title="سجل العمليات"
        description="كل حركات المستودع: إضافة، تعديل، سحب، نقل، وإخلاء."
        actions={canExport ? <ActivityExportButton /> : undefined}
      />

      <div className="space-y-4">
        <Suspense fallback={<div className="h-24 rounded-2xl border border-line bg-card" />}>
          <ActivityFilters companies={companies} users={users} />
        </Suspense>

        <Card>
          <div className="border-b border-line px-4 py-2.5 text-xs font-semibold text-muted">
            {formatNumber(result.total)} عملية
          </div>
          <ActivityTable rows={result.rows} />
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
