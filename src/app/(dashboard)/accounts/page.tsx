import { ShieldCheck, UsersRound } from "lucide-react";
import type { Metadata } from "next";
import { AccountsManager } from "@/components/accounts/accounts-manager";
import { Card, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requireAccountsAccess } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { listProfiles } from "@/services/profiles.service";

export const metadata: Metadata = { title: "إدارة الحسابات" };

export default async function AccountsPage() {
  const user = await requireAccountsAccess();
  const accounts = await listProfiles();

  return (
    <div>
      <PageHeader
        title="إدارة الحسابات"
        description="أنشئ الحسابات، وحدّد لكل حساب صلاحياته الدقيقة، وعطّل الحسابات غير المستخدمة دون حذف بياناتها."
      />

      <Card>
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <UsersRound className="size-4 text-brand" />
              الحسابات والصلاحيات
            </span>
          }
          description="تسجيل الدخول باسم المستخدم وكلمة المرور. صلاحيات كل حساب تُطبَّق على الواجهة والعمليات وقاعدة البيانات."
          action={
            <span className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2.5 py-1 text-[10px] font-bold text-brand">
              <ShieldCheck className="size-3" />
              صلاحيات دقيقة
            </span>
          }
        />
        <AccountsManager
          accounts={accounts}
          actor={user}
          canCreate={hasPermission(user, "accounts.create")}
          canEdit={hasPermission(user, "accounts.edit")}
          canPermissions={hasPermission(user, "accounts.permissions")}
          canDisable={hasPermission(user, "accounts.disable")}
          canResetPassword={hasPermission(user, "accounts.reset_password")}
        />
      </Card>
    </div>
  );
}
