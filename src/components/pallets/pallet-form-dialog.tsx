"use client";

import { Loader2, MapPin, ScanLine } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { savePalletAction } from "@/app/actions/pallets";
import { MedicineScannerDialog } from "@/components/scanner/medicine-scanner-dialog";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import {
  buildLocation,
  levelCount,
  WAREHOUSE_ROWS,
} from "@/lib/locations";
import { palletSchema } from "@/lib/validations/pallet";
import type { Pallet } from "@/types/domain";
import type { ScannerResult } from "@/types/scanner";
import type { PalletStatus } from "@/types/database.types";

export type PalletFormValues = {
  row_code: string;
  position_number: string;
  level_number: string;
  company_name: string;
  item_name: string;
  batch_code: string;
  gtin: string;
  quantity: string;
  status: PalletStatus;
  expiry_date: string;
};

export type PalletLocationDefault = {
  row: string;
  position: number;
  level: number;
};

export function PalletFormDialog({
  open,
  onClose,
  companies,
  initial,
  defaultLocation,
  startWithScanner = false,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  companies: string[];
  initial?: Pallet | null;
  defaultLocation?: PalletLocationDefault;
  startWithScanner?: boolean;
  onSaved?: (warning?: string | null) => void;
}) {
  const { toast } = useToast();
  const [scannerOpen, setScannerOpen] = useState(
    startWithScanner && !initial,
  );
  const {
    register,
    handleSubmit,
    reset,
    getValues,
    setValue,
    control,
    setError,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<PalletFormValues>({
    defaultValues: {
      row_code: "A",
      position_number: "1",
      level_number: "1",
      company_name: "",
      item_name: "",
      batch_code: "",
      gtin: "",
      quantity: "",
      status: "normal",
      expiry_date: "",
    },
  });

  const row = useWatch({ control, name: "row_code" }) || "A";
  const position = Number(useWatch({ control, name: "position_number" })) || 1;
  const level = Number(useWatch({ control, name: "level_number" })) || 1;
  const maxLevel = levelCount(row);
  const isEdit = Boolean(initial);

  useEffect(() => {
    if (!open) return;
    clearErrors();
    reset({
      row_code: initial?.row_code ?? defaultLocation?.row ?? "A",
      position_number: String(
        initial?.position_number ?? defaultLocation?.position ?? 1,
      ),
      level_number: String(initial?.level_number ?? defaultLocation?.level ?? 1),
      company_name: initial?.company_name ?? "",
      item_name: initial?.item_name ?? "",
      batch_code: initial?.batch_code ?? "",
      gtin: initial?.gtin ?? "",
      quantity:
        initial?.quantity === null || initial?.quantity === undefined
          ? ""
          : String(initial.quantity),
      status: initial?.status ?? "normal",
      expiry_date: initial?.expiry_date ?? "",
    });
  }, [open, initial, defaultLocation, reset, clearErrors]);


  useEffect(() => {
    const values = getValues();
    if (Number(values.level_number) > maxLevel) {
      reset(
        { ...values, level_number: String(maxLevel) },
        { keepValues: true },
      );
    }
  }, [maxLevel, reset, getValues]);

  const applyScan = (scan: ScannerResult) => {
    const fields: [keyof PalletFormValues, string | null][] = [
      ["item_name", scan.medicine_name.value],
      ["batch_code", scan.batch_code.value],
      ["expiry_date", scan.expiry_date.value],
      ["gtin", scan.gtin.value],
      ["company_name", scan.catalog?.company_name ?? null],
    ];
    let filled = 0;
    for (const [field, value] of fields) {
      if (!value) continue;
      setValue(field, value, { shouldValidate: true, shouldDirty: true });
      filled += 1;
    }
    if (filled > 0) {
      toast({
        title: "تمت تعبئة بيانات الدواء",
        description: "راجع الحقول وعدّل ما يلزم قبل الحفظ.",
        variant: "info",
      });
    }
  };

  const onSubmit = handleSubmit(async (values) => {
    const parsed = palletSchema.safeParse(values);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (typeof field === "string") {
          setError(field as keyof PalletFormValues, { message: issue.message });
        }
      }
      return;
    }

    const result = await savePalletAction(values, initial?.id);
    if (!result.ok) {
      toast({ title: "تعذر الحفظ", description: result.message, variant: "error" });
      if (result.fieldErrors) {
        for (const [field, messages] of Object.entries(result.fieldErrors)) {
          if (messages?.[0]) {
            setError(field as keyof PalletFormValues, { message: messages[0] });
          }
        }
      }
      return;
    }

    toast({
      title: result.message ?? "تم الحفظ",
      description: result.data?.warning ?? undefined,
      variant: result.data?.warning ? "info" : "success",
    });
    onSaved?.(result.data?.warning ?? null);
    onClose();
  });

  const closeDialog = () => {
    setScannerOpen(false);
    onClose();
  };

  const pendingLocation = buildLocation(
    row,
    Math.min(54, Math.max(1, position)),
    Math.min(maxLevel, Math.max(1, level)),
  );

  return (
    <Dialog
      open={open}
      onClose={closeDialog}
      title={isEdit ? "تعديل الباليت" : "إضافة باليت"}
      closeOnEscape={!scannerOpen}
      description={
        isEdit
          ? "عدّل بيانات المادة. لتغيير الموقع استخدم إجراء النقل."
          : "سجّل مادة في موقع تخزين فارغ."
      }
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={closeDialog} disabled={isSubmitting}>
            إلغاء
          </Button>
          <Button onClick={onSubmit} disabled={isSubmitting}>
            {isSubmitting ? <Loader2 className="size-4 animate-spin" /> : null}
            {isEdit ? "حفظ التعديلات" : "حفظ الباليت"}
          </Button>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {!isEdit ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-brand/40 bg-brand-soft/40 px-3 py-2.5">
            <div className="min-w-0">
              <p className="text-xs font-bold text-ink">تعبئة تلقائية من العلبة</p>
              <p className="text-[11px] leading-5 text-muted">
                امسح الباركود أو نص العلبة لاستخراج الاسم والباتش وتاريخ الانتهاء.
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setScannerOpen(true)}
            >
              <ScanLine className="size-4" />
              مسح بالكاميرا
            </Button>
          </div>
        ) : null}

        <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-elevated/60 px-3 py-2.5">
          <div className="flex items-center gap-2 text-xs text-muted">
            <MapPin className="size-4 text-brand" />
            موقع التخزين
          </div>
          <span className="rounded-lg bg-card px-2.5 py-1 font-mono text-sm font-bold text-brand" dir="ltr">
            {pendingLocation}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="الصف" error={errors.row_code?.message}>
            <Select
              {...register("row_code")}
              disabled={isEdit}
              aria-label="الصف"
            >
              {WAREHOUSE_ROWS.map((rowCode) => (
                <option key={rowCode} value={rowCode}>
                  {rowCode}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="رقم الموقع" error={errors.position_number?.message}>
            <Input
              type="number"
              min={1}
              max={54}
              inputMode="numeric"
              disabled={isEdit}
              {...register("position_number")}
            />
          </Field>
          <Field label="الدور" error={errors.level_number?.message}>
            <Select
              {...register("level_number")}
              disabled={isEdit}
              aria-label="الدور"
            >
              {Array.from({ length: maxLevel }, (_, index) => index + 1).map(
                (value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ),
              )}
            </Select>
          </Field>
          <Field label="الحالة" error={errors.status?.message}>
            <Select {...register("status")} aria-label="حالة المادة">
              <option value="normal">عادي</option>
              <option value="hold">محجوز (حجر)</option>
              <option value="ret">مسترجع</option>
            </Select>
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="الشركة / الوكالة" error={errors.company_name?.message}>
            <Input
              list="pallet-companies"
              placeholder="اكتب أو اختر الشركة"
              {...register("company_name")}
            />
            <datalist id="pallet-companies">
              {companies.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </Field>
          <Field label="اسم المادة" error={errors.item_name?.message}>
            <Input
              placeholder="مثال: شامبو أطفال"
              {...register("item_name")}
            />
          </Field>
          <Field label="كود المادة (الباتش)" error={errors.batch_code?.message}>
            <Input dir="ltr" placeholder="BATCH-001" {...register("batch_code")} />
          </Field>
          <Field
            label="الباركود (GTIN)"
            hint="اختياري، يُملأ تلقائياً عند المسح"
            error={errors.gtin?.message}
          >
            <Input
              dir="ltr"
              inputMode="numeric"
              placeholder="8 إلى 14 رقماً"
              {...register("gtin")}
            />
          </Field>
          <Field
            label="الكمية"
            hint="اختيارية، لكن لا يمكن أن تكون سالبة"
            error={errors.quantity?.message}
          >
            <Input
              type="number"
              min={0}
              step="any"
              inputMode="decimal"
              placeholder="اختياري"
              {...register("quantity")}
            />
          </Field>
          <Field
            label="تاريخ الانتهاء"
            error={errors.expiry_date?.message}
            className="sm:col-span-2"
          >
            <Input type="date" {...register("expiry_date")} />
          </Field>
        </div>

        {initial ? (
          <p className="rounded-xl bg-elevated px-3 py-2 text-[11px] leading-5 text-muted">
            لتغيير موقع هذا الباليت استخدم زر «نقل» من تفاصيل الباليت لضمان تسجيل الحركة وعدم تعارض المواقع.
          </p>
        ) : null}
      </form>

      <MedicineScannerDialog
        key={scannerOpen ? "scanner-open" : "scanner-closed"}
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onApply={applyScan}
      />
    </Dialog>
  );
}
