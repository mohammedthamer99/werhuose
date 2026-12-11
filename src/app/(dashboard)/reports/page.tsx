import {
  Boxes,
  Building2,
  CalendarClock,
  History,
  Package,
} from "lucide-react";
import type { Metadata } from "next";
import { GoogleSheetsButton } from "@/components/reports/google-sheets-button";
import { ReportCard } from "@/components/reports/report-card";
import { PageHeader } from "@/components/ui/page-header";
import { requireAdmin } from "@/lib/auth";

export const metadata: Metadata = { title: "التقارير" };

export default async function ReportsPage() {
  await requireAdmin();

  return (
    <div>
      <PageHeader
        title="التقارير"
        description="ملفات CSV جاهزة للفتح في Excel، وتُصدَّر من البيانات الحالية مباشرة."
        actions={<GoogleSheetsButton />}
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <ReportCard
          kind="inventory"
          title="تقرير المخزون"
          description="كل الباليتات مع المواقع والشركات والكميات والحالات وتواريخ الانتهاء."
          icon={Boxes}
        />
        <ReportCard
          kind="pieces"
          title="تقرير القطع"
          description="مواد قسم القطع مع أماكن التخزين والكميات والباتشات."
          icon={Package}
        />
        <ReportCard
          kind="activity"
          title="سجل العمليات"
          description="كامل الحركات المسجلة مع المستخدم والموقع والكمية المتبقية."
          icon={History}
        />
        <ReportCard
          kind="companies"
          title="تقرير الشركات"
          description="استخدام كل شركة من حيث عدد الباليتات والقطع وإجمالي الكميات."
          icon={Building2}
        />
        <ReportCard
          kind="expiring"
          title="المواد قريبة الانتهاء"
          description="الباليتات والقطع التي تنتهي خلال 30 يوماً أو انتهت فعلاً."
          icon={CalendarClock}
        />
      </div>

      <div className="mt-4 rounded-2xl border border-line bg-elevated/60 p-4 text-xs leading-6 text-muted">
        نصيحة: قبل أي عملية ترحيل كبيرة، صدّر نسخة احتياطية JSON من صفحة
        الإعدادات، ثم صدّر التقارير للمراجعة.
      </div>
    </div>
  );
}
