import type { Metadata } from "next";
import { CompaniesManager } from "@/components/companies/companies-manager";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth";
import { listCompaniesWithUsage } from "@/services/companies.service";

export const metadata: Metadata = { title: "الشركات" };

export default async function CompaniesPage() {
  const user = await requireUser();
  const companies = await listCompaniesWithUsage();

  return (
    <div>
      <PageHeader
        title="الشركات والوكالات"
        description="إدارة أسماء الشركات وربطها بالباليتات والقطع، مع ملخص الاستخدام."
      />
      <Card>
        <CompaniesManager rows={companies} role={user.role} />
      </Card>
      {user.role !== "admin" ? (
        <p className="mt-3 text-[11px] text-muted">
          يمكنك إضافة الشركات، أما التعديل والحذف فمتاحان للمدير.
        </p>
      ) : null}
    </div>
  );
}
