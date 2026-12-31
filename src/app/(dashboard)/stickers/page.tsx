import {
  CalendarDays,
  ClipboardList,
  Factory,
  Layers,
  Package,
  Tag,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmployeeManager } from "@/components/stickers/employee-manager";
import { QuickEntry } from "@/components/stickers/quick-entry";
import { RecordsTable } from "@/components/stickers/records-table";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { firstParam, type RawSearchParams } from "@/lib/search-params";
import { isValidISODate, summarizeProductionRecords } from "@/lib/stickers";
import { formatDate, formatNumber, todayISO } from "@/lib/utils";
import {
  listStickerEmployees,
  listStickerMaterialSuggestions,
  listStickerProductionRecords,
} from "@/services/stickers.service";

export const metadata: Metadata = { title: "الستيكر" };

const inputClass =
  "h-10 w-full rounded-xl border border-line bg-card px-3 text-sm text-ink placeholder:text-muted/70 transition focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20";
const primaryButtonClass =
  "inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-white shadow-xs transition hover:bg-brand/90";

function StatCard({
  label,
  value,
  icon: Icon,
  tone = "brand",
}: {
  label: string;
  value: number;
  icon: LucideIcon;
  tone?: "brand" | "success" | "warn" | "purple";
}) {
  const tones: Record<string, string> = {
    brand: "bg-brand-soft text-brand",
    success: "bg-success-soft text-success",
    warn: "bg-warn-soft text-warn",
    purple: "bg-purple-soft text-purple",
  };
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold text-muted">{label}</p>
        <span className={`flex size-8 items-center justify-center rounded-xl ${tones[tone]}`}>
          <Icon className="size-4" />
        </span>
      </div>
      <p className="mt-2 text-xl font-bold tabular-nums text-ink sm:text-2xl">
        {formatNumber(value)}
      </p>
    </Card>
  );
}

function SummaryList({
  rows,
  emptyText,
}: {
  rows: { key: string; label: string; quantity: number; count: number }[];
  emptyText: string;
}) {
  if (rows.length === 0) {
    return <p className="text-xs text-muted">{emptyText}</p>;
  }
  return (
    <ul className="divide-y divide-line/70">
      {rows.map((row) => (
        <li
          key={row.key}
          className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
        >
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-ink">{row.label}</p>
            <p className="text-[10px] text-muted">{formatNumber(row.count)} سجل</p>
          </div>
          <span className="shrink-0 text-sm font-bold tabular-nums text-ink">
            {formatNumber(row.quantity)}
          </span>
        </li>
      ))}
    </ul>
  );
}

export default async function StickersPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const user = await requirePermission("stickers.view");
  const canHistory = hasPermission(user, "stickers.history");
  const canCreate = hasPermission(user, "stickers.create");
  const canEdit = hasPermission(user, "stickers.edit");
  const canDelete = hasPermission(user, "stickers.delete");
  const canManageEmployees = hasPermission(user, "stickers.employees");
  const params = await searchParams;
  const today = todayISO();

  const rawDate = firstParam(params, "date");
  const date = canHistory && rawDate && isValidISODate(rawDate) ? rawDate : today;

  const rawFrom = canHistory ? firstParam(params, "from") ?? "" : "";
  const rawTo = canHistory ? firstParam(params, "to") ?? "" : "";
  const from = isValidISODate(rawFrom) ? rawFrom : "";
  const to = isValidISODate(rawTo) ? rawTo : "";
  const rawEmployee = canHistory ? firstParam(params, "employee") ?? "all" : "all";
  const materialFilter = canHistory
    ? (firstParam(params, "material") ?? "").trim()
    : "";
  const batchFilter = canHistory
    ? (firstParam(params, "batch") ?? "").trim()
    : "";

  const employeesPromise = listStickerEmployees(true);
  const materialSuggestionsPromise = listStickerMaterialSuggestions();
  const dayRecordsPromise = employeesPromise.then((employees) =>
    listStickerProductionRecords({ date, limit: 1000 }, employees),
  );
  const historyRecordsPromise = employeesPromise.then((employees) => {
    if (!canHistory) return [];
    const historyEmployeeId =
      rawEmployee !== "all" &&
      employees.some((employee) => employee.id === rawEmployee)
        ? rawEmployee
        : undefined;
    return listStickerProductionRecords(
      {
        dateFrom: from || undefined,
        dateTo: to || undefined,
        employeeId: historyEmployeeId,
        material: materialFilter || undefined,
        batch: batchFilter || undefined,
        limit: 200,
      },
      employees,
    );
  });
  const [employeesAll, materialSuggestions, dayRecords, historyRecords] =
    await Promise.all([
      employeesPromise,
      materialSuggestionsPromise,
      dayRecordsPromise,
      historyRecordsPromise,
    ]);
  const activeEmployees = employeesAll.filter((employee) => employee.is_active);
  const employeeId =
    rawEmployee !== "all" &&
    employeesAll.some((employee) => employee.id === rawEmployee)
      ? rawEmployee
      : undefined;

  const summary = summarizeProductionRecords(dayRecords);
  const hasHistoryFilters = Boolean(from || to || employeeId || materialFilter || batchFilter);
  const dayLabel = date === today ? "اليوم" : formatDate(date);

  return (
    <div>
      <PageHeader
        title="الستيكر"
        description="تسجيل الكمية اليومية المنجزة لكل موظف، مع ملخص الإنتاج والرجوع إلى السجلات السابقة."
        actions={canManageEmployees ? <EmployeeManager employees={employeesAll} /> : undefined}
      />

      <div className="space-y-4">
        {canHistory ? (
        <Card>
          <CardBody className="p-3 sm:p-4">
            <form method="get" className="flex flex-wrap items-end gap-2">
              {from ? <input type="hidden" name="from" value={from} /> : null}
              {to ? <input type="hidden" name="to" value={to} /> : null}
              {employeeId ? <input type="hidden" name="employee" value={employeeId} /> : null}
              {materialFilter ? (
                <input type="hidden" name="material" value={materialFilter} />
              ) : null}
              {batchFilter ? <input type="hidden" name="batch" value={batchFilter} /> : null}
              <Field label="تاريخ الإنتاج" className="w-full sm:w-48">
                <Input type="date" name="date" defaultValue={date} />
              </Field>
              <Link href="/stickers" className={primaryButtonClass}>
                <CalendarDays className="size-4" />
                عرض اليوم
              </Link>
              <button
                type="submit"
                className="inline-flex h-10 items-center justify-center rounded-xl border border-line bg-card px-4 text-sm font-semibold text-ink transition hover:bg-elevated"
              >
                عرض التاريخ المحدد
              </button>
            </form>
          </CardBody>
        </Card>
        ) : null}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            label={`إجمالي إنتاج ${dayLabel}`}
            value={summary.totalQuantity}
            icon={Factory}
            tone="brand"
          />
          <StatCard
            label="عدد السجلات"
            value={summary.recordsCount}
            icon={ClipboardList}
            tone="purple"
          />
          <StatCard
            label="موظفون لديهم إنتاج"
            value={summary.byEmployee.length}
            icon={Users}
            tone="success"
          />
          <StatCard
            label="موظفون نشطون"
            value={activeEmployees.length}
            icon={Package}
            tone="warn"
          />
        </div>

        <section>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-ink">إدخال الإنتاج اليومي</h2>
              <p className="mt-0.5 text-xs text-muted">
                اختر المادة وأدخل رقم الباج والكمية لكل موظف — يمكن تسجيل أكثر من مادة
                للموظف نفسه في اليوم ذاته.
              </p>
            </div>
            <Badge tone={date === today ? "brand" : "warn"}>
              {date === today ? "اليوم" : formatDate(date)}
            </Badge>
          </div>
          {canCreate && (date === today || canHistory) ? (
            <QuickEntry
              date={date}
              employees={activeEmployees}
              materialSuggestions={materialSuggestions}
            />
          ) : (
            <Card>
              <CardBody className="p-4 text-xs leading-6 text-muted">
                {canCreate
                  ? "إدخال الإنتاج متاح لتاريخ اليوم فقط. صلاحية عرض السجلات السابقة مطلوبة لتسجيل تاريخ آخر."
                  : "لا تملك صلاحية إدخال سجلات الإنتاج. يمكنك استعراض السجلات فقط."}
              </CardBody>
            </Card>
          )}
        </section>

        <section>
          <div className="mb-3">
            <h2 className="text-sm font-bold text-ink">ملخص الإنتاج</h2>
            <p className="mt-0.5 text-xs text-muted">
              ملخص إنتاج {dayLabel} حسب الموظف والمادة ورقم الباج.
            </p>
          </div>
          <div className="grid gap-3 lg:grid-cols-3">
            <Card>
              <CardHeader title="إنتاج كل موظف" />
              <CardBody>
                <SummaryList
                  emptyText="لا يوجد إنتاج مسجل في هذا اليوم."
                  rows={summary.byEmployee.map((row) => ({
                    key: row.employee_id,
                    label: row.employee_name,
                    quantity: row.quantity,
                    count: row.records_count,
                  }))}
                />
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="إجمالي إنتاج كل مادة" />
              <CardBody>
                <SummaryList
                  emptyText="لا توجد مواد مسجلة في هذا اليوم."
                  rows={summary.byMaterial.map((row) => ({
                    key: row.material_name,
                    label: row.material_name,
                    quantity: row.quantity,
                    count: row.records_count,
                  }))}
                />
              </CardBody>
            </Card>
            <Card>
              <CardHeader
                title="الإنتاج حسب الباج"
                action={<Layers className="size-4 text-muted" />}
              />
              <CardBody>
                <SummaryList
                  emptyText="لا توجد أرقام باج مسجلة في هذا اليوم."
                  rows={summary.byBatch.map((row) => ({
                    key: row.batch_code,
                    label: row.batch_code,
                    quantity: row.quantity,
                    count: row.records_count,
                  }))}
                />
              </CardBody>
            </Card>
          </div>
        </section>

        <Card>
          <CardHeader
            title="سجل الإنتاج اليومي"
            description={`السجلات المحفوظة ليوم ${dayLabel}`}
            action={<Badge tone="brand">{summary.recordsCount} سجل</Badge>}
          />
          <RecordsTable
            records={dayRecords}
            employees={employeesAll}
            canEdit={canEdit}
            canDelete={canDelete}
            showDate={false}
            emptyTitle="لا توجد سجلات إنتاج في هذا اليوم"
            emptyDescription="أدخل الكميات من بطاقات الموظفين أعلاه ثم احفظ السجل."
            materialSuggestions={materialSuggestions}
            idPrefix="daily"
          />
        </Card>

        {canHistory ? (
        <Card>
          <CardHeader
            title="السجل السابق"
            description="عرض سجلات الأيام السابقة، مع البحث بالتاريخ أو الموظف أو المادة أو رقم الباج."
            action={
              hasHistoryFilters ? (
                <Link
                  href={`/stickers?date=${date}`}
                  className="text-[11px] font-semibold text-brand"
                >
                  مسح البحث
                </Link>
              ) : null
            }
          />
          <CardBody className="border-b border-line">
            <form method="get" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <input type="hidden" name="date" value={date} />
              <Field label="من تاريخ">
                <Input type="date" name="from" defaultValue={from} />
              </Field>
              <Field label="إلى تاريخ">
                <Input type="date" name="to" defaultValue={to} />
              </Field>
              <Field label="الموظف">
                <Select name="employee" defaultValue={employeeId ?? "all"}>
                  <option value="all">الكل</option>
                  {employeesAll.map((employee) => (
                    <option key={employee.id} value={employee.id}>
                      {employee.full_name}
                      {employee.is_active ? "" : " (معطل)"}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="المادة">
                <Input
                  name="material"
                  defaultValue={materialFilter}
                  placeholder="اسم المادة"
                  className={inputClass}
                />
              </Field>
              <Field label="رقم الباج">
                <Input
                  name="batch"
                  defaultValue={batchFilter}
                  placeholder="الباج"
                  className={inputClass}
                />
              </Field>
              <div className="flex items-end">
                <button type="submit" className={`${primaryButtonClass} w-full`}>
                  بحث
                </button>
              </div>
            </form>
          </CardBody>
          <RecordsTable
            records={historyRecords}
            employees={employeesAll}
            canEdit={canEdit}
            canDelete={canDelete}
            showDate
            emptyTitle={hasHistoryFilters ? "لا توجد نتائج مطابقة" : "لا توجد سجلات محفوظة"}
            emptyDescription="جرّب تعديل معايير البحث أو حفظ سجل إنتاج جديد من الأعلى."
            materialSuggestions={materialSuggestions}
            idPrefix="history"
          />
          {historyRecords.length >= 200 ? (
            <p className="px-4 pb-3 pt-2 text-[11px] text-muted">
              يتم عرض أحدث 200 سجل مطابق. استخدم البحث لتضييق النتائج.
            </p>
          ) : null}
        </Card>
        ) : null}
      </div>

      <div className="mt-4 flex items-center gap-2 text-[11px] text-muted">
        <Tag className="size-3.5" />
        لا توجد أسعار أو أوامر إنتاج أو مخزون للستيكرات — القسم لتسجيل الكميات اليومية فقط.
      </div>
    </div>
  );
}
