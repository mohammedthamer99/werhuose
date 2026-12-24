import type { Metadata } from "next";
import { CompaniesManager } from "@/components/companies/companies-manager";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { getCompaniesOverview } from "@/services/companies.service";

export const metadata: Metadata = { title: "الشركات" };

export default async function CompaniesPage() {
  const user = await requirePermission("materials.view");
  const canCreate = hasPermission(user, "materials.create");
  const canEdit = hasPermission(user, "materials.edit");
  const canDelete = hasPermission(user, "materials.delete");
  const canViewInventory = hasPermission(user, "inventory.view");
  const canViewPieces = hasPermission(user, "materials.view");
  const overview = await getCompaniesOverview();

  return (
    <div>
      <PageHeader
        title="الشركات والوكالات"
        description="كل الشركات المسجلة مع عدد الباليتات والقطع المرتبطة بها وكمياتها."
      />
      <CompaniesManager
        rows={overview.rows}
        totals={overview.totals}
        canCreate={canCreate}
        canEdit={canEdit}
        canDelete={canDelete}
        canViewInventory={canViewInventory}
        canViewPieces={canViewPieces}
      />
    </div>
  );
}
