"use client";

import {
  Boxes,
  Building2,
  CircleAlert,
  ExternalLink,
  Layers,
  Loader2,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  createCompanyAction,
  deleteCompanyAction,
  updateCompanyAction,
} from "@/app/actions/companies";
import { StatCard } from "@/components/dashboard/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { formatNumber } from "@/lib/utils";
import type {
  CompaniesTotals,
  CompanyUsage,
} from "@/services/companies.service";

export function CompaniesManager({
  rows,
  totals,
  canCreate = false,
  canEdit = false,
  canDelete = false,
  canViewInventory = false,
  canViewPieces = false,
}: {
  rows: CompanyUsage[];
  totals: CompaniesTotals;
  canCreate?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  canViewInventory?: boolean;
  canViewPieces?: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<CompanyUsage | null>(null);
  const [editName, setEditName] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<CompanyUsage | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [filter, setFilter] = useState("");

  const visible = useMemo(() => {
    const term = filter.trim().toLowerCase();
    return rows.filter((row) => row.name.toLowerCase().includes(term));
  }, [rows, filter]);
  const visiblePallets = useMemo(
    () => visible.reduce((sum, row) => sum + row.pallets_count, 0),
    [visible],
  );
  const unassignedTotal = totals.unassigned_pallets + totals.unassigned_pieces;

  const handleAdd = async () => {
    setAddError(null);
    setAdding(true);
    const result = await createCompanyAction({ name });
    setAdding(false);
    if (!result.ok) {
      setAddError(result.message);
      return;
    }
    toast({ title: result.message ?? "تمت الإضافة", variant: "success" });
    setName("");
    router.refresh();
  };

  const openEdit = (company: CompanyUsage) => {
    setEditing(company);
    setEditName(company.name);
    setEditError(null);
  };

  const handleEdit = async () => {
    if (!editing) return;
    setEditError(null);
    setSaving(true);
    const result = await updateCompanyAction({ id: editing.id, name: editName });
    setSaving(false);
    if (!result.ok) {
      setEditError(result.message);
      return;
    }
    toast({ title: result.message ?? "تم التعديل", variant: "success" });
    setEditing(null);
    router.refresh();
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setDeleteLoading(true);
    const result = await deleteCompanyAction(deleting.id);
    setDeleteLoading(false);
    if (!result.ok) {
      toast({
        title: "تعذر الحذف",
        description: result.message,
        variant: "error",
      });
      return;
    }
    toast({ title: result.message ?? "تم الحذف", variant: "success" });
    setDeleting(null);
    router.refresh();
  };

  const shareOf = (count: number) =>
    totals.pallets > 0 ? Math.round((count / totals.pallets) * 100) : 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="الشركات والوكالات"
          value={formatNumber(totals.companies)}
          hint="كل الشركات المسجلة"
          icon={Building2}
          tone="brand"
        />
        <StatCard
          label="الباليتات المسجلة"
          value={formatNumber(totals.pallets)}
          hint={
            totals.unassigned_pallets > 0
              ? `${formatNumber(totals.unassigned_pallets)} بدون شركة`
              : "موزعة على الشركات"
          }
          icon={Layers}
          tone="success"
        />
        <StatCard
          label="سجلات القطع"
          value={formatNumber(totals.pieces)}
          hint={
            totals.unassigned_pieces > 0
              ? `${formatNumber(totals.unassigned_pieces)} بدون شركة`
              : "موزعة على الشركات"
          }
          icon={Package}
          tone="purple"
        />
        <StatCard
          label="إجمالي الكميات"
          value={formatNumber(totals.total_quantity)}
          hint="باليتات وقطع"
          icon={Boxes}
          tone="warn"
        />
      </div>

      {unassignedTotal > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-warn/25 bg-warn-soft/50 px-4 py-3 text-xs leading-6 text-warn">
          <CircleAlert className="size-4 shrink-0" />
          <span>
            يوجد {formatNumber(totals.unassigned_pallets)} باليت و{" "}
            {formatNumber(totals.unassigned_pieces)} قطعة بدون شركة. يمكن ربطها
            باختيار الشركة من نافذة التعديل.
          </span>
        </div>
      ) : null}

      <Card>
        <CardHeader
          title="قائمة الشركات والوكالات"
          description={`${formatNumber(rows.length)} شركة · ${formatNumber(visiblePallets)} باليت في القائمة الحالية`}
        />

        {canCreate ? (
          <div className="border-b border-line bg-elevated/30 p-4">
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Building2 className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-brand" />
                <Input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="اسم شركة / وكالة جديدة"
                  className="h-11 rounded-xl bg-card pr-10"
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void handleAdd();
                    }
                  }}
                />
              </div>
              <Button
                className="h-11"
                onClick={handleAdd}
                disabled={adding || !name.trim()}
              >
                {adding ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Plus className="size-4" />
                )}
                إضافة شركة
              </Button>
            </div>
            {addError ? (
              <p className="mt-2 text-[11px] font-semibold text-danger">
                {addError}
              </p>
            ) : (
              <p className="mt-2 text-[11px] text-muted">
                الشركة المضافة تظهر مباشرة في قائمة اختيار الشركة عند إضافة
                باليت.
              </p>
            )}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <p className="text-xs font-semibold text-muted">
            عرض {formatNumber(visible.length)} من {formatNumber(rows.length)}{" "}
            شركة
          </p>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute right-3 top-1/2 size-3.5 -translate-y-1/2 text-muted" />
            <input
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="ابحث باسم الشركة…"
              className="h-9 w-full rounded-xl border border-line bg-page/50 pr-9 pl-3 text-xs text-ink placeholder:text-muted/70 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15"
            />
          </div>
        </div>

        {visible.length === 0 ? (
          <EmptyState
            icon={Building2}
            title={rows.length === 0 ? "لا توجد شركات" : "لا توجد نتائج"}
            description={
              rows.length === 0
                ? "أضف أول شركة من الحقل أعلاه لربط الباليتات والقطع بها."
                : "جرّب اسماً آخر في البحث."
            }
          />
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-line bg-elevated/60 text-[11px] text-muted">
                    <th className="px-4 py-3 font-semibold">الشركة / الوكالة</th>
                    <th className="px-3 py-3 font-semibold">الباليتات المسجلة</th>
                    <th className="px-3 py-3 font-semibold">القطع</th>
                    <th className="px-3 py-3 font-semibold">إجمالي الكمية</th>
                    <th className="px-3 py-3 font-semibold">روابط سريعة</th>
                    <th className="px-3 py-3 font-semibold" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {visible.map((company) => (
                    <tr
                      key={company.id}
                      className="group transition hover:bg-elevated/40"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-sm font-extrabold text-brand">
                            {company.name.trim().charAt(0).toUpperCase() || "؟"}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate font-bold text-ink">
                              {company.name}
                            </p>
                            <p className="mt-0.5 text-[10px] text-muted">
                              شركة / وكالة
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <Badge tone="brand" className="min-w-12 justify-center">
                            <Layers className="size-3" />
                            {formatNumber(company.pallets_count)}
                          </Badge>
                          <div className="hidden xl:block">
                            <div className="h-1.5 w-20 overflow-hidden rounded-full bg-elevated">
                              <div
                                className="h-full rounded-full bg-brand"
                                style={{
                                  width: `${Math.min(100, shareOf(company.pallets_count))}%`,
                                }}
                              />
                            </div>
                            <p className="mt-0.5 text-[10px] text-muted">
                              {shareOf(company.pallets_count)}%
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <Badge tone="purple" className="min-w-12 justify-center">
                          <Package className="size-3" />
                          {formatNumber(company.pieces_count)}
                        </Badge>
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={
                            company.total_quantity > 0
                              ? "font-bold text-ink"
                              : "text-muted"
                          }
                        >
                          {formatNumber(company.total_quantity)}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {canViewInventory ? (
                            <Link
                              href={`/inventory?company=${company.id}`}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-[11px] font-semibold text-brand transition hover:border-brand/40 hover:bg-brand-soft/40"
                            >
                              المخزون
                              <ExternalLink className="size-3" />
                            </Link>
                          ) : null}
                          {canViewPieces ? (
                            <Link
                              href={`/pieces?company=${company.id}`}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-[11px] font-semibold text-purple transition hover:border-purple/40 hover:bg-purple-soft/40"
                            >
                              القطع
                              <ExternalLink className="size-3" />
                            </Link>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        {canEdit || canDelete ? (
                          <div className="flex items-center justify-end gap-1">
                            {canEdit ? (
                              <Button
                                variant="ghost"
                                size="icon"
                                className="size-8"
                                onClick={() => openEdit(company)}
                                aria-label={`تعديل ${company.name}`}
                              >
                                <Pencil className="size-3.5" />
                              </Button>
                            ) : null}
                            {canDelete ? (
                              <Button
                                variant="ghost"
                                size="icon"
                                className="size-8 text-danger hover:bg-danger-soft"
                                onClick={() => setDeleting(company)}
                                aria-label={`حذف ${company.name}`}
                              >
                                <Trash2 className="size-3.5" />
                              </Button>
                            ) : null}
                          </div>
                        ) : (
                          <span className="block text-left text-[10px] text-muted">
                            —
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-line md:hidden">
              {visible.map((company) => (
                <li key={company.id} className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-sm font-extrabold text-brand">
                        {company.name.trim().charAt(0).toUpperCase() || "؟"}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-ink">
                          {company.name}
                        </p>
                        <p className="mt-0.5 text-[10px] text-muted">
                          شركة / وكالة
                        </p>
                      </div>
                    </div>
                    {canEdit || canDelete ? (
                      <div className="flex shrink-0 gap-1">
                        {canEdit ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-8"
                            onClick={() => openEdit(company)}
                            aria-label={`تعديل ${company.name}`}
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                        ) : null}
                        {canDelete ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-8 text-danger hover:bg-danger-soft"
                            onClick={() => setDeleting(company)}
                            aria-label={`حذف ${company.name}`}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2">
                    <div className="rounded-xl border border-line bg-elevated/50 px-2.5 py-2">
                      <p className="text-[10px] text-muted">الباليتات</p>
                      <p className="mt-0.5 text-sm font-extrabold text-brand">
                        {formatNumber(company.pallets_count)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-line bg-elevated/50 px-2.5 py-2">
                      <p className="text-[10px] text-muted">القطع</p>
                      <p className="mt-0.5 text-sm font-extrabold text-purple">
                        {formatNumber(company.pieces_count)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-line bg-elevated/50 px-2.5 py-2">
                      <p className="text-[10px] text-muted">الكمية</p>
                      <p className="mt-0.5 text-sm font-extrabold text-ink">
                        {formatNumber(company.total_quantity)}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    {canViewInventory ? (
                      <Link
                        href={`/inventory?company=${company.id}`}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-[11px] font-semibold text-brand"
                      >
                        عرض المخزون
                        <ExternalLink className="size-3" />
                      </Link>
                    ) : null}
                    {canViewPieces ? (
                      <Link
                        href={`/pieces?company=${company.id}`}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-[11px] font-semibold text-purple"
                      >
                        عرض القطع
                        <ExternalLink className="size-3" />
                      </Link>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      {canEdit ? (
        <Dialog
          open={Boolean(editing)}
          onClose={() => setEditing(null)}
          title="تعديل اسم الشركة"
          size="sm"
          footer={
            <>
              <Button
                variant="outline"
                onClick={() => setEditing(null)}
                disabled={saving}
              >
                إلغاء
              </Button>
              <Button onClick={handleEdit} disabled={saving || !editName.trim()}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : null}
                حفظ
              </Button>
            </>
          }
        >
          <Field label="اسم الشركة" error={editError ?? undefined}>
            <Input
              value={editName}
              onChange={(event) => setEditName(event.target.value)}
              autoFocus
            />
          </Field>
        </Dialog>
      ) : null}

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={handleDelete}
        title="حذف الشركة"
        description={
          deleting
            ? `سيتم حذف «${deleting.name}». لا يمكن الحذف إذا كانت مرتبطة بسجلات.`
            : undefined
        }
        confirmLabel="حذف"
        loading={deleteLoading}
      />
    </div>
  );
}
