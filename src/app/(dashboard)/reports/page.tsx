import type { Metadata } from "next";
import { ExcelExportButton } from "@/components/reports/excel-export-button";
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
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-elevated/60 p-4">
        <div>
          <h2 className="text-sm font-bold text-ink">
            ملف Excel للمخزون الكامل
          </h2>
          <p className="mt-1 text-xs leading-6 text-muted">
            يُنزّل ملف Excel جاهزاً لكل الباليتات: الموقع، اسم المادة، الباج،
            الكمية، وتاريخ الانتهاء.
          </p>
        </div>
        <ExcelExportButton />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <ReportCard
          kind="inventory"
          title="تقرير المخزون"
          description="كل الباليتات مع المواقع والشركات والكميات والحالات وتواريخ الانتهاء."
        />
        <ReportCard
          kind="pieces"
          title="تقرير القطع"
          description="مواد قسم القطع مع أماكن التخزين والكميات والباتشات."
        />
        <ReportCard
          kind="activity"
          title="سجل العمليات"
          description="كامل الحركات المسجلة مع المستخدم والموقع والكمية المتبقية."
        />
        <ReportCard
          kind="companies"
          title="تقرير الشركات"
          description="استخدام كل شركة من حيث عدد الباليتات والقطع وإجمالي الكميات."
        />
        <ReportCard
          kind="expiring"
          title="المواد قريبة الانتهاء"
          description="الباليتات والقطع التي تنتهي خلال 30 يوماً أو انتهت فعلاً."
        />
      </div>

      <div className="mt-4 rounded-2xl border border-line bg-elevated/60 p-4 text-xs leading-6 text-muted">
        نصيحة: قبل أي عملية ترحيل كبيرة، صدّر نسخة احتياطية JSON من صفحة
        الإعدادات، ثم صدّر التقارير للمراجعة.
      </div>
    </div>
  );
}
