"use client";

import {
  Building2,
  ExternalLink,
  Loader2,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  createCompanyAction,
  deleteCompanyAction,
  updateCompanyAction,
} from "@/app/actions/companies";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { formatNumber } from "@/lib/utils";
import type { CompanyUsage } from "@/services/companies.service";

export function CompaniesManager({
  rows,
  canCreate = false,
  canEdit = false,
  canDelete = false,
  canViewInventory = false,
  canViewPieces = false,
}: {
  rows: CompanyUsage[];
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

  const visible = rows.filter((row) =>
    row.name.toLowerCase().includes(filter.trim().toLowerCase()),
  );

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
      toast({ title: "تعذر الحذف", description: result.message, variant: "error" });
      return;
    }
    toast({ title: result.message ?? "تم الحذف", variant: "success" });
    setDeleting(null);
    router.refresh();
  };

  return (
    <>
      {canCreate ? (
      <div className="border-b border-line p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Building2 className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="اسم شركة / وكالة جديدة"
              className="pr-9"
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void handleAdd();
                }
              }}
            />
          </div>
          <Button onClick={handleAdd} disabled={adding || !name.trim()}>
            {adding ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
            إضافة شركة
          </Button>
        </div>
        {addError ? (
          <p className="mt-1.5 text-[11px] font-semibold text-danger">{addError}</p>
        ) : null}
      </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <p className="text-xs font-semibold text-muted">
          {formatNumber(rows.length)} شركة مسجلة
        </p>
        <input
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="تصفية بالاسم…"
          className="h-8 w-40 rounded-lg border border-line bg-page/50 px-2.5 text-xs text-ink placeholder:text-muted/70 focus:border-brand focus:outline-none"
        />
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={Building2}
          title={rows.length === 0 ? "لا توجد شركات" : "لا توجد نتائج"}
          description={
            rows.length === 0
              ? "أضف أول شركة من الحقل أعلاه لربط الباليتات والقطع بها."
              : "جرّب اسماً آخر في التصفية."
          }
        />
      ) : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-line bg-elevated/60 text-[11px] text-muted">
                  <th className="px-4 py-2.5 font-semibold">الشركة</th>
                  <th className="px-3 py-2.5 font-semibold">باليتات</th>
                  <th className="px-3 py-2.5 font-semibold">قطع</th>
                  <th className="px-3 py-2.5 font-semibold">إجمالي الكمية</th>
                  <th className="px-3 py-2.5 font-semibold">روابط</th>
                  <th className="px-3 py-2.5 font-semibold" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {visible.map((company) => (
                  <tr key={company.id} className="transition hover:bg-elevated/40">
                    <td className="px-4 py-2.5 font-bold text-ink">{company.name}</td>
                    <td className="px-3 py-2.5 text-muted">{formatNumber(company.pallets_count)}</td>
                    <td className="px-3 py-2.5 text-muted">{formatNumber(company.pieces_count)}</td>
                    <td className="px-3 py-2.5 font-semibold text-ink">
                      {formatNumber(company.total_quantity)}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        {canViewInventory ? (
                          <Link
                            href={`/inventory?company=${company.id}`}
                            className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-brand hover:underline"
                          >
                            المخزون
                            <ExternalLink className="size-3" />
                          </Link>
                        ) : null}
                        {canViewPieces ? (
                          <Link
                            href={`/pieces?company=${company.id}`}
                            className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-purple hover:underline"
                          >
                            القطع
                            <ExternalLink className="size-3" />
                          </Link>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      {canEdit || canDelete ? (
                        <div className="flex items-center justify-end gap-1">
                          {canEdit ? (
                            <Button variant="ghost" size="icon" onClick={() => openEdit(company)} aria-label="تعديل">
                              <Pencil className="size-3.5" />
                            </Button>
                          ) : null}
                          {canDelete ? (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="text-danger hover:bg-danger-soft"
                              onClick={() => setDeleting(company)}
                              aria-label="حذف"
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          ) : null}
                        </div>
                      ) : (
                        <span className="text-[10px] text-muted">—</span>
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
                  <div>
                    <p className="text-sm font-bold text-ink">{company.name}</p>
                    <p className="mt-1 text-[11px] text-muted">
                      {formatNumber(company.pallets_count)} باليت ·{" "}
                      {formatNumber(company.pieces_count)} قطعة · كمية{" "}
                      {formatNumber(company.total_quantity)}
                    </p>
                  </div>
                  {canEdit || canDelete ? (
                    <div className="flex gap-1">
                      {canEdit ? (
                        <Button variant="ghost" size="icon" onClick={() => openEdit(company)} aria-label="تعديل">
                          <Pencil className="size-3.5" />
                        </Button>
                      ) : null}
                      {canDelete ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-danger hover:bg-danger-soft"
                          onClick={() => setDeleting(company)}
                          aria-label="حذف"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                <div className="mt-2 flex gap-3 text-[11px] font-semibold">
                  {canViewInventory ? (
                    <Link href={`/inventory?company=${company.id}`} className="text-brand">
                      عرض المخزون
                    </Link>
                  ) : null}
                  {canViewPieces ? (
                    <Link href={`/pieces?company=${company.id}`} className="text-purple">
                      عرض القطع
                    </Link>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {canEdit ? (
      <Dialog
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="تعديل اسم الشركة"
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setEditing(null)} disabled={saving}>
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
    </>
  );
}
