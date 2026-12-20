import type { Metadata } from "next";
import { WarehouseMap } from "@/components/warehouse-map/warehouse-map";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { listCompanies } from "@/services/companies.service";
import { listAllPallets } from "@/services/pallets.service";

export const metadata: Metadata = { title: "خريطة المستودع" };

export default async function WarehouseMapPage() {
  const user = await requirePermission("inventory.view");
  const canCreate = hasPermission(user, "inventory.create");
  const canEdit = hasPermission(user, "inventory.edit");
  const canDelete = hasPermission(user, "inventory.delete");
  const [pallets, companies] = await Promise.all([
    listAllPallets(),
    listCompanies(),
  ]);

  return (
    <div>
      <PageHeader
        title="خريطة المستودع"
        description="اختر الصف والدور ثم اضغط أي موقع لعرضه أو إضافة مادة."
      />
      <WarehouseMap
        pallets={pallets}
        companies={companies}
        canCreate={canCreate}
        canEdit={canEdit}
        canDelete={canDelete}
      />
    </div>
  );
}
