"use client";

import { ClipboardList, Loader2, Pencil, Save, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  deleteStickerProductionRecordAction,
  updateStickerProductionRecordAction,
} from "@/app/actions/stickers";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import type {
  StickerEmployee,
  StickerProductionRecord,
} from "@/services/stickers.service";
import { formatDate, formatDateTime, formatNumber } from "@/lib/utils";

export function RecordsTable({
  records,
  employees,
  canEdit,
  canDelete = false,
  showDate = true,
  emptyTitle,
  emptyDescription,
  materialSuggestions = [],
  idPrefix,
}: {
  records: StickerProductionRecord[];
  employees: StickerEmployee[];
  canEdit: boolean;
  canDelete?: boolean;
  showDate?: boolean;
  emptyTitle: string;
  emptyDescription?: string;
  materialSuggestions?: string[];
  idPrefix: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [editing, setEditing] = useState<StickerProductionRecord | null>(null);
  const [employeeId, setEmployeeId] = useState("");
  const [materialName, setMaterialName] = useState("");
  const [batchCode, setBatchCode] = useState("");
  const [quantity, setQuantity] = useState("");
  const [productionDate, setProductionDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<StickerProductionRecord | null>(null);
  const [deletingLoading, setDeletingLoading] = useState(false);

  const openEdit = (record: StickerProductionRecord) => {
    setEditing(record);
    setEmployeeId(record.employee_id);
    setMaterialName(record.material_name);
    setBatchCode(record.batch_code);
    setQuantity(String(record.quantity));
    setProductionDate(record.production_date);
    setError(null);
    setSaving(false);
  };

  const closeEdit = () => {
    if (saving) return;
    setEditing(null);
    setError(null);
  };

  const handleSave = async () => {
    if (!editing) return;
    if (!employeeId) {
      setError("اختر موظفاً");
      return;
    }
    if (!materialName.trim()) {
      setError("اسم المادة مطلوب");
      return;
    }
    if (!batchCode.trim()) {
      setError("رقم الباج مطلوب");
      return;
    }
    const quantityNumber = Number(quantity);
    if (!quantity.trim() || !Number.isFinite(quantityNumber) || quantityNumber <= 0) {
      setError("أدخل كمية أكبر من صفر");
      return;
    }
    if (!productionDate) {
      setError("تاريخ الإنتاج مطلوب");
      return;
    }

    setSaving(true);
    setError(null);
    const result = await updateStickerProductionRecordAction({
      id: editing.id,
      employee_id: employeeId,
      material_name: materialName,
      batch_code: batchCode,
      quantity: quantityNumber,
      production_date: productionDate,
    });
    setSaving(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    toast({ title: result.message ?? "تم تعديل السجل", variant: "success" });
    setEditing(null);
    router.refresh();
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setDeletingLoading(true);
    const result = await deleteStickerProductionRecordAction(deleting.id);
    setDeletingLoading(false);
    if (!result.ok) {
      toast({ title: "تعذر حذف السجل", description: result.message, variant: "error" });
      return;
    }
    toast({ title: result.message ?? "تم حذف السجل", variant: "success" });
    setDeleting(null);
    router.refresh();
  };

  if (records.length === 0) {
    return (
      <EmptyState
        icon={ClipboardList}
        title={emptyTitle}
        description={emptyDescription}
      />
    );
  }

  const employeeInList =
    editing && employees.some((employee) => employee.id === editing.employee_id);
  const materialListId = `${idPrefix}-materials`;

  return (
    <>
      {materialSuggestions.length > 0 ? (
        <datalist id={materialListId}>
          {materialSuggestions.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      ) : null}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-right text-xs">
          <thead>
            <tr className="border-b border-line bg-elevated/60 text-[11px] text-muted">
              {showDate ? <th className="px-4 py-2.5 font-semibold">التاريخ</th> : null}
              <th className="px-3 py-2.5 font-semibold">الموظف</th>
              <th className="px-3 py-2.5 font-semibold">المادة</th>
              <th className="px-3 py-2.5 font-semibold">رقم الباج</th>
              <th className="px-3 py-2.5 font-semibold">الكمية المنجزة</th>
              <th className="px-3 py-2.5 font-semibold">أدخل السجل</th>
              <th className="px-3 py-2.5 font-semibold">آخر تعديل</th>
              {canEdit || canDelete ? (
                <th className="px-4 py-2.5 font-semibold">إجراءات</th>
              ) : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-line/70">
            {records.map((record) => {
              const wasEdited = record.updated_at !== record.created_at;
              return (
                <tr key={record.id} className="transition hover:bg-elevated/40">
                  {showDate ? (
                    <td className="whitespace-nowrap px-4 py-2.5 text-muted">
                      {formatDate(record.production_date)}
                    </td>
                  ) : null}
                  <td className="whitespace-nowrap px-3 py-2.5 font-semibold text-ink">
                    {record.employee_name ?? "—"}
                  </td>
                  <td className="px-3 py-2.5 text-ink">{record.material_name}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-muted">
                    <span dir="ltr">{record.batch_code}</span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-bold tabular-nums text-ink">
                    {formatNumber(record.quantity)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <p className="text-[11px] font-semibold text-ink">
                      {record.created_by_name ?? "—"}
                    </p>
                    <p className="text-[10px] text-muted">
                      {formatDateTime(record.created_at)}
                    </p>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    {wasEdited ? (
                      <>
                        <p className="text-[11px] font-semibold text-ink">
                          {record.updated_by_name ?? "—"}
                        </p>
                        <p className="text-[10px] text-muted">
                          {formatDateTime(record.updated_at)}
                        </p>
                      </>
                    ) : (
                      <span className="text-[11px] text-muted">—</span>
                    )}
                  </td>
                  {canEdit || canDelete ? (
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-1">
                        {canEdit ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-8"
                            onClick={() => openEdit(record)}
                            aria-label={`تعديل سجل ${record.employee_name ?? ""}`}
                            title="تعديل السجل"
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                        ) : null}
                        {canDelete ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-8 text-danger hover:bg-danger-soft"
                            onClick={() => setDeleting(record)}
                            aria-label={`حذف سجل ${record.employee_name ?? ""}`}
                            title="حذف السجل"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <Dialog
        open={editing !== null}
        onClose={closeEdit}
        title="تعديل سجل الإنتاج"
        description="عدّل بيانات السجل مع حفظ معلومات آخر تعديل تلقائياً."
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={closeEdit} disabled={saving}>
              إلغاء
            </Button>
            <Button onClick={() => void handleSave()} disabled={saving}>
              {saving ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Save className="size-4" />
              )}
              حفظ التعديل
            </Button>
          </>
        }
      >
        {editing ? (
          <div className="space-y-3">
            <Field label="الموظف">
              <Select
                value={employeeId}
                onChange={(event) => setEmployeeId(event.target.value)}
                aria-label="الموظف"
              >
                {!employeeInList ? (
                  <option value={editing.employee_id}>
                    {editing.employee_name ?? "غير معروف"}
                  </option>
                ) : null}
                {employees.map((employee) => (
                  <option key={employee.id} value={employee.id}>
                    {employee.full_name}
                    {employee.is_active ? "" : " (معطل)"}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="اسم المادة">
              <Input
                value={materialName}
                onChange={(event) => setMaterialName(event.target.value)}
                list={materialSuggestions.length > 0 ? materialListId : undefined}
                autoComplete="off"
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="رقم الباج">
                <Input
                  value={batchCode}
                  onChange={(event) => setBatchCode(event.target.value)}
                  autoComplete="off"
                />
              </Field>
              <Field label="الكمية المنجزة">
                <Input
                  type="number"
                  min={1}
                  step={1}
                  inputMode="numeric"
                  value={quantity}
                  onChange={(event) => setQuantity(event.target.value)}
                />
              </Field>
              <Field label="تاريخ الإنتاج">
                <Input
                  type="date"
                  value={productionDate}
                  onChange={(event) => setProductionDate(event.target.value)}
                />
              </Field>
            </div>
            {error ? (
              <p className="text-xs font-semibold text-danger">{error}</p>
            ) : null}
            <div className="rounded-xl border border-line bg-elevated/60 px-3 py-2 text-[11px] leading-5 text-muted">
              <p>
                أدخل السجل:{" "}
                <span className="font-semibold text-ink">
                  {editing.created_by_name ?? "—"}
                </span>{" "}
                — {formatDateTime(editing.created_at)}
              </p>
              {editing.updated_at !== editing.created_at ? (
                <p>
                  آخر تعديل:{" "}
                  <span className="font-semibold text-ink">
                    {editing.updated_by_name ?? "—"}
                  </span>{" "}
                  — {formatDateTime(editing.updated_at)}
                </p>
              ) : null}
            </div>
          </div>
        ) : null}
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={handleDelete}
        title="حذف سجل الإنتاج"
        description={
          deleting
            ? `سيتم حذف سجل «${deleting.material_name}» للموظف «${deleting.employee_name ?? "—"}» بتاريخ ${formatDate(deleting.production_date)}.`
            : undefined
        }
        confirmLabel="حذف"
        loading={deletingLoading}
      />
    </>
  );
}
