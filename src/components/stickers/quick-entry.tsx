"use client";

import { Loader2, Save, UserRound, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { createStickerProductionRecordAction } from "@/app/actions/stickers";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import type { StickerEmployee } from "@/services/stickers.service";

const MATERIAL_LIST_ID = "sticker-material-options";

function EmployeeEntryRow({
  employee,
  date,
  materialSuggestions,
}: {
  employee: StickerEmployee;
  date: string;
  materialSuggestions: string[];
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [material, setMaterial] = useState("");
  const [batch, setBatch] = useState("");
  const [quantity, setQuantity] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    if (!material.trim()) {
      setError("اسم المادة مطلوب");
      return;
    }
    if (!batch.trim()) {
      setError("رقم الباج مطلوب");
      return;
    }
    const quantityNumber = Number(quantity);
    if (!quantity.trim() || !Number.isFinite(quantityNumber) || quantityNumber <= 0) {
      setError("أدخل كمية منجزة أكبر من صفر");
      return;
    }

    setSaving(true);
    const result = await createStickerProductionRecordAction({
      employee_id: employee.id,
      material_name: material,
      batch_code: batch,
      quantity: quantityNumber,
      production_date: date,
    });
    setSaving(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    toast({
      title: result.message ?? "تم حفظ سجل الإنتاج",
      description: `${employee.full_name} — ${material.trim()}`,
      variant: "success",
    });
    setMaterial("");
    setBatch("");
    setQuantity("");
    router.refresh();
  };

  return (
    <Card className="p-3.5">
      <div className="mb-3 flex items-center gap-2">
        <span className="flex size-8 items-center justify-center rounded-xl bg-brand-soft text-brand">
          <UserRound className="size-4" />
        </span>
        <p className="truncate text-sm font-bold text-ink">{employee.full_name}</p>
      </div>
      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-2.5">
        <Field label="اسم المادة">
          <Input
            value={material}
            onChange={(event) => setMaterial(event.target.value)}
            placeholder="اكتب أو اختر المادة"
            list={materialSuggestions.length > 0 ? MATERIAL_LIST_ID : undefined}
            autoComplete="off"
          />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="رقم الباج">
            <Input
              value={batch}
              onChange={(event) => setBatch(event.target.value)}
              placeholder="الباج"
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
              placeholder="0"
            />
          </Field>
        </div>
        {error ? (
          <p className="text-[11px] font-semibold text-danger">{error}</p>
        ) : null}
        <Button type="submit" className="w-full" disabled={saving}>
          {saving ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Save className="size-4" />
          )}
          حفظ للسجل
        </Button>
      </form>
    </Card>
  );
}

export function QuickEntry({
  date,
  employees,
  materialSuggestions,
}: {
  date: string;
  employees: StickerEmployee[];
  materialSuggestions: string[];
}) {
  if (employees.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={Users}
          title="لا يوجد موظفون نشطون"
          description="أضف أسماء الموظفين من زر «إدارة الموظفين» أعلاه، ثم ستظهر هنا تلقائياً لإدخال الكميات اليومية."
        />
      </Card>
    );
  }

  return (
    <div>
      {materialSuggestions.length > 0 ? (
        <datalist id={MATERIAL_LIST_ID}>
          {materialSuggestions.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {employees.map((employee) => (
          <EmployeeEntryRow
            key={employee.id}
            employee={employee}
            date={date}
            materialSuggestions={materialSuggestions}
          />
        ))}
      </div>
    </div>
  );
}
