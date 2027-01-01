import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { InvoiceImportsClient } from "@/components/invoice-imports/invoice-imports-client";
import { getApprovedGroupedMaterialsWithLocations, listInvoiceImports } from "@/services/invoice-imports.service";

export const metadata: Metadata = { title: "تجميع الفواتير" };

export default async function InvoiceImportsPage() {
  const user = await requirePermission("inventory.view");
  const canCommit = hasPermission(user, "inventory.create") || hasPermission(user, "inventory.edit");
  const [imports, grouped] = await Promise.all([
    listInvoiceImports(30).catch(() => []),
    getApprovedGroupedMaterialsWithLocations().catch(() => []),
  ]);

  return (
    <div>
      <PageHeader
        title="تجميع الفواتير والبحث بالباج"
        description="ارفع فواتير (PDF نصي/CSV/TXT/صور للمراجعة اليدوية)، راجع الأسطر، ثم اعتمد التجميع. اعتماد الفاتورة لا يضيف كميات إلى المخزون."
      />
      <InvoiceImportsClient canCommit={canCommit} initialImports={imports} initialGrouped={grouped} />
    </div>
  );
}
