import type { Metadata } from "next";
import { CompaniesManager } from "@/components/companies/companies-manager";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { listCompaniesWithUsage } from "@/services/companies.service";

export const metadata: Metadata = { title: "الشركات" };

export default async function CompaniesPage() {
  const user = await requirePermission("materials.view");
  const canCreate = hasPermission(user, "materials.create");
  const canEdit = hasPermission(user, "materials.edit");
  const canDelete = hasPermission(user, "materials.delete");
  const canViewInventory = hasPermission(user, "inventory.view");
  const canViewPieces = hasPermission(user, "materials.view");
  const companies = await listCompaniesWithUsage();

  return (
    <div>
      <PageHeader
        title="الشركات والوكالات"
        description="إدارة أسماء الشركات وربطها بالباليتات والقطع، مع ملخص الاستخدام."
      />
      <Card>
        <CompaniesManager
          rows={companies}
          canCreate={canCreate}
          canEdit={canEdit}
          canDelete={canDelete}
          canViewInventory={canViewInventory}
          canViewPieces={canViewPieces}
        />
      </Card>
    </div>
  );
}
