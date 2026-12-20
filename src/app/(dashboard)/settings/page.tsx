import { Database, Info, Settings2 } from "lucide-react";
import type { Metadata } from "next";
import { MigrationTool } from "@/components/settings/migration-tool";
import { Card, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/lib/auth";
import { TOTAL_LOCATIONS } from "@/lib/locations";
import { hasPermission } from "@/lib/permissions";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export const metadata: Metadata = { title: "الإعدادات" };

export default async function SettingsPage() {
  const user = await requirePermission("settings.view");
  const canEdit = hasPermission(user, "settings.edit");
  const configured = isSupabaseConfigured();

  return (
    <div>
      <PageHeader
        title="الإعدادات"
        description="معلومات النظام، ترحيل نسخة المستودع القديمة، والنسخ الاحتياطي."
      />

      <div className="space-y-4">
        {canEdit ? (
          <Card>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <Database className="size-4 text-brand" />
                  ترحيل النسخة القديمة والنسخ الاحتياطي
                </span>
              }
              description="استورد ملف النسخة الاحتياطية من التطبيق القديم دون فقدان أي سجل."
            />
            <div className="p-4 sm:p-5">
              <MigrationTool />
            </div>
          </Card>
        ) : (
          <Card>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <Settings2 className="size-4 text-muted" />
                  الترحيل والنسخ الاحتياطي
                </span>
              }
              description="هذه العمليات تتطلب صلاحية تعديل الإعدادات."
            />
            <p className="px-4 py-5 text-xs text-muted sm:px-5">
              حسابك يملك صلاحية عرض الإعدادات فقط. تواصل مع مدير النظام إذا كنت
              تحتاج إلى تنفيذ الترحيل أو إنشاء نسخة احتياطية.
            </p>
          </Card>
        )}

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
              <dt className="text-muted">قاعدة البيانات</dt>
              <dd className="mt-1 font-bold text-ink">
                {configured ? "Supabase متصل الإعدادات" : "غير مهيأة بعد"}
              </dd>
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
