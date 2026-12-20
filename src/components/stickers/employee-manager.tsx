"use client";

import {
  Check,
  Loader2,
  Pencil,
  Plus,
  UserCheck,
  UserX,
  Users,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  createStickerEmployeeAction,
  updateStickerEmployeeAction,
} from "@/app/actions/stickers";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import type { StickerEmployee } from "@/services/stickers.service";

export function EmployeeManager({
  employees,
}: {
  employees: StickerEmployee[];
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const handleAdd = async () => {
    if (!newName.trim()) {
      setAddError("اسم الموظف مطلوب");
      return;
    }
    setAdding(true);
    setAddError(null);
    const result = await createStickerEmployeeAction({ full_name: newName });
    setAdding(false);
    if (!result.ok) {
      setAddError(result.message);
      return;
    }
    toast({ title: result.message ?? "تمت إضافة الموظف", variant: "success" });
    setNewName("");
    router.refresh();
  };

  const startEdit = (employee: StickerEmployee) => {
    setEditingId(employee.id);
    setEditName(employee.full_name);
    setEditError(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditName("");
    setEditError(null);
  };

  const handleEdit = async () => {
    if (!editingId) return;
    const employee = employees.find((item) => item.id === editingId);
    if (!employee) return;
    if (!editName.trim()) {
      setEditError("اسم الموظف مطلوب");
      return;
    }
    setSaving(true);
    setEditError(null);
    const result = await updateStickerEmployeeAction({
      id: employee.id,
      full_name: editName,
      is_active: employee.is_active,
    });
    setSaving(false);
    if (!result.ok) {
      setEditError(result.message);
      return;
    }
    toast({ title: result.message ?? "تم التعديل", variant: "success" });
    cancelEdit();
    router.refresh();
  };

  const handleToggle = async (employee: StickerEmployee) => {
    if (togglingId) return;
    setTogglingId(employee.id);
    const result = await updateStickerEmployeeAction({
      id: employee.id,
      full_name: employee.full_name,
      is_active: !employee.is_active,
    });
    setTogglingId(null);
    if (!result.ok) {
      toast({ title: "تعذر تحديث الموظف", description: result.message, variant: "error" });
      return;
    }
    toast({ title: result.message ?? "تم التحديث", variant: "success" });
    router.refresh();
  };

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Users className="size-4" />
        إدارة الموظفين
      </Button>

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="إدارة الموظفين"
        description="أضف أسماء الموظفين وعدّل الاسم أو عطّل الموظف. تظهر الأسماء النشطة تلقائياً في إدخال الإنتاج اليومي."
        size="md"
      >
        <div className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              placeholder="اسم موظف جديد"
              aria-label="اسم موظف جديد"
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void handleAdd();
                }
              }}
            />
            <Button
              onClick={() => void handleAdd()}
              disabled={adding || !newName.trim()}
              className="shrink-0"
            >
              {adding ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Plus className="size-4" />
              )}
              إضافة موظف
            </Button>
          </div>
          {addError ? (
            <p className="text-xs font-semibold text-danger">{addError}</p>
          ) : null}

          {employees.length === 0 ? (
            <EmptyState
              icon={Users}
              title="لا يوجد موظفون بعد"
              description="أضف أول اسم موظف من الحقل أعلاه ليظهر في سجل الإنتاج اليومي."
            />
          ) : (
            <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
              {employees.map((employee) => {
                const isEditing = editingId === employee.id;
                return (
                  <li key={employee.id} className="bg-card px-3 py-2.5">
                    {isEditing ? (
                      <div>
                        <div className="flex items-center gap-2">
                          <Input
                            value={editName}
                            onChange={(event) => setEditName(event.target.value)}
                            className="h-9"
                            aria-label={`تعديل اسم ${employee.full_name}`}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.preventDefault();
                                void handleEdit();
                              }
                            }}
                          />
                          <Button
                            size="icon"
                            className="size-9 shrink-0"
                            onClick={() => void handleEdit()}
                            disabled={saving}
                            aria-label="حفظ الاسم"
                          >
                            {saving ? (
                              <Loader2 className="size-4 animate-spin" />
                            ) : (
                              <Check className="size-4" />
                            )}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-9 shrink-0"
                            onClick={cancelEdit}
                            aria-label="إلغاء التعديل"
                          >
                            <X className="size-4" />
                          </Button>
                        </div>
                        {editError ? (
                          <p className="mt-1.5 text-[11px] font-semibold text-danger">
                            {editError}
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="truncate text-sm font-bold text-ink">
                            {employee.full_name}
                          </span>
                          <Badge tone={employee.is_active ? "success" : "neutral"}>
                            {employee.is_active ? "نشط" : "معطل"}
                          </Badge>
                        </div>
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => startEdit(employee)}
                            aria-label={`تعديل ${employee.full_name}`}
                            title="تعديل الاسم"
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => void handleToggle(employee)}
                            disabled={togglingId === employee.id}
                            aria-label={
                              employee.is_active
                                ? `تعطيل ${employee.full_name}`
                                : `تفعيل ${employee.full_name}`
                            }
                            title={employee.is_active ? "تعطيل الموظف" : "تفعيل الموظف"}
                            className={
                              employee.is_active
                                ? "text-danger hover:bg-danger-soft"
                                : "text-success hover:bg-success-soft"
                            }
                          >
                            {togglingId === employee.id ? (
                              <Loader2 className="size-3.5 animate-spin" />
                            ) : employee.is_active ? (
                              <UserX className="size-3.5" />
                            ) : (
                              <UserCheck className="size-3.5" />
                            )}
                          </Button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Dialog>
    </>
  );
}
