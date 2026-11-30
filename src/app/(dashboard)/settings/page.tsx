import { Database, Info, LogOut, UsersRound } from "lucide-react";
import type { Metadata } from "next";
import { logoutAllAction } from "@/app/actions/auth";
import { MigrationTool } from "@/components/settings/migration-tool";
import { UsersManager } from "@/components/settings/users-manager";
import { Card, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requireAdmin } from "@/lib/auth";
import { getCsrfToken } from "@/lib/csrf";
import { TOTAL_LOCATIONS } from "@/lib/locations";
import { listProfiles } from "@/services/profiles.service";

export const metadata: Metadata = { title: "الإعدادات" };

export default async function SettingsPage() {
  const user = await requireAdmin();
  const [profiles, csrfToken] = await Promise.all([
    listProfiles(),
    getCsrfToken(),
  ]);

  return (
    <div>
      <PageHeader
        title="الإعدادات"
        description="إدارة المستخدمين، ترحيل نسخة المستودع القديمة، والنسخ الاحتياطي."
      />

      <div className="space-y-4">
        <Card>
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <UsersRound className="size-4 text-brand" />
                المستخدمون والصلاحيات
              </span>
            }
            description="أضف موظفين أو مديرين، وحدّد من يرى السجل والتقارير."
          />
          <UsersManager
            users={profiles}
            currentUserId={user.id}
            csrfToken={csrfToken ?? ""}
          />
        </Card>

        <Card>
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <LogOut className="size-4 text-brand" />
                الجلسات
              </span>
            }
            description="إنهاء جميع الجلسات النشطة لحسابك على كل الأجهزة."
          />
          <form action={logoutAllAction} className="p-4 sm:p-5">
            <button
              type="submit"
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-danger/30 bg-danger-soft px-4 text-sm font-semibold text-danger transition hover:bg-danger/15"
            >
              <LogOut className="size-4" />
              تسجيل الخروج من كل الأجهزة
            </button>
          </form>
        </Card>

        <Card>
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <Database className="size-4 text-brand" />
                ترحيل النسخة القديمة
              </span>
            }
            description="استورد ملف النسخة الاحتياطية من التطبيق القديم دون فقدان أي سجل."
          />
          <div className="p-4 sm:p-5">
            <MigrationTool />
          </div>
        </Card>

        <Card>
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <Info className="size-4 text-brand" />
                معلومات النظام
              </span>
            }
          />
          <dl className="grid gap-3 p-4 text-xs sm:grid-cols-3 sm:p-5">
            <div className="rounded-xl border border-line p-3">
              <dt className="text-muted">المصادقة</dt>
              <dd className="mt-1 font-bold text-ink">Django JWT · BFF</dd>
            </div>
            <div className="rounded-xl border border-line p-3">
              <dt className="text-muted">إجمالي المواقع</dt>
              <dd className="mt-1 font-bold text-ink">{TOTAL_LOCATIONS}</dd>
            </div>
            <div className="rounded-xl border border-line p-3">
              <dt className="text-muted">إصدار التطبيق</dt>
              <dd className="mt-1 font-bold text-ink">2.0 · Next.js</dd>
            </div>
          </dl>
        </Card>
      </div>
    </div>
  );
}
