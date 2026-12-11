"use client";

import { Loader2, MapPin, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import {
  listOccupiedLocationsAction,
  savePalletAction,
  savePalletsAction,
} from "@/app/actions/pallets";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import {
  buildLocation,
  parseLocation,
  POSITIONS_PER_ROW,
  WAREHOUSE_ROWS,
} from "@/lib/locations";
import { cn } from "@/lib/utils";
import { palletSchema } from "@/lib/validations/pallet";
import type { Pallet } from "@/types/domain";
import type { PalletStatus } from "@/types/database.types";

export type PalletFormValues = {
  row_code: string;
  position_number: string;
  level_number: string;
  company_name: string;
  item_name: string;
  batch_code: string;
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
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  companies: string[];
  initial?: Pallet | null;
  defaultLocation?: PalletLocationDefault;
  onSaved?: (warning?: string | null) => void;
}) {
  const { toast } = useToast();
  const [selectedLocations, setSelectedLocations] = useState<string[]>(() =>
    !initial && defaultLocation
      ? [
          buildLocation(
            defaultLocation.row,
            defaultLocation.position,
            defaultLocation.level,
          ),
        ]
      : [],
  );
  const [occupied, setOccupied] = useState<Set<string>>(new Set());
  const [loadingOccupied, setLoadingOccupied] = useState(false);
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
      quantity: "",
      status: "normal",
      expiry_date: "",
    },
  });

  const row = useWatch({ control, name: "row_code" }) || "A";
  const position = Number(useWatch({ control, name: "position_number" })) || 1;
  const level = Number(useWatch({ control, name: "level_number" })) || 1;
  const maxLevel = 5;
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
      quantity:
        initial?.quantity === null || initial?.quantity === undefined
          ? ""
          : String(initial.quantity),
      status: initial?.status ?? "normal",
      expiry_date: initial?.expiry_date ?? "",
    });
  }, [open, initial, defaultLocation, reset, clearErrors]);

  useEffect(() => {
    if (!open || isEdit) return;
    let cancelled = false;
    const load = async () => {
      setLoadingOccupied(true);
      const result = await listOccupiedLocationsAction();
      if (cancelled) return;
      setLoadingOccupied(false);
      if (result.ok) {
        setOccupied(new Set(result.data?.locations ?? []));
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [open, isEdit]);

  useEffect(() => {
    const values = getValues();
    if (Number(values.level_number) > maxLevel) {
      reset(
        { ...values, level_number: String(maxLevel) },
        { keepValues: true },
      );
    }
  }, [maxLevel, reset, getValues]);

  const toggleLocation = (code: string) => {
    setSelectedLocations((current) =>
      current.includes(code)
        ? current.filter((item) => item !== code)
        : [...current, code],
    );
  };

  const onSubmit = handleSubmit(async (values) => {
    if (isEdit) {
      const parsed = palletSchema.safeParse(values);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          const field = issue.path[0];
          if (typeof field === "string") {
            setError(field as keyof PalletFormValues, {
              message: issue.message,
            });
          }
        }
        return;
      }

      const result = await savePalletAction(values, initial?.id);
      if (!result.ok) {
        toast({
          title: "تعذر الحفظ",
          description: result.message,
          variant: "error",
        });
        if (result.fieldErrors) {
          for (const [field, messages] of Object.entries(result.fieldErrors)) {
            if (messages?.[0]) {
              setError(field as keyof PalletFormValues, {
                message: messages[0],
              });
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
      return;
    }

    if (selectedLocations.length === 0) {
      toast({ title: "اختر موقعاً واحداً على الأقل", variant: "error" });
      return;
    }

    const firstLocation = parseLocation(selectedLocations[0]);
    if (!firstLocation) {
      toast({ title: "أحد المواقع المحددة غير صحيح", variant: "error" });
      return;
    }

    const parsed = palletSchema.safeParse({
      ...values,
      row_code: firstLocation.row,
      position_number: firstLocation.position,
      level_number: firstLocation.level,
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (typeof field === "string") {
          setError(field as keyof PalletFormValues, { message: issue.message });
        }
      }
      return;
    }

    const result = await savePalletsAction(values, selectedLocations);
    if (!result.ok) {
      toast({
        title: "تعذر الحفظ",
        description: result.message,
        variant: "error",
      });
      if (result.fieldErrors) {
        for (const [field, messages] of Object.entries(result.fieldErrors)) {
          if (messages?.[0]) {
            setError(field as keyof PalletFormValues, {
              message: messages[0],
            });
          }
        }
      }
      return;
    }

    const skipped = result.data?.skipped ?? [];
    toast({
      title: result.message ?? "تم الحفظ",
      description:
        skipped.length > 0
          ? `تم تجاهل المواقع المشغولة: ${skipped.join("، ")}`
          : result.data?.warning ?? undefined,
      variant: skipped.length > 0 ? "info" : "success",
    });
    onSaved?.(result.data?.warning ?? null);
    setSelectedLocations([]);
    onClose();
  });

  const pendingLocation = buildLocation(
    row,
    Math.min(54, Math.max(1, position)),
    Math.min(maxLevel, Math.max(1, level)),
  );

  const saveLabel = isEdit
    ? "حفظ التعديلات"
    : selectedLocations.length > 1
      ? `حفظ ${selectedLocations.length} باليتات`
      : "حفظ الباليت";

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={isEdit ? "تعديل الباليت" : "إضافة باليت"}
      description={
        isEdit
          ? "عدّل بيانات المادة. لتغيير الموقع استخدم إجراء النقل."
          : "سجّل مادة في موقع واحد أو عدة مواقع دفعة واحدة."
      }
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={isSubmitting}>
            إلغاء
          </Button>
          <Button onClick={onSubmit} disabled={isSubmitting}>
            {isSubmitting ? <Loader2 className="size-4 animate-spin" /> : null}
            {saveLabel}
          </Button>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {isEdit ? (
          <>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-elevated/60 px-3 py-2.5">
              <div className="flex items-center gap-2 text-xs text-muted">
                <MapPin className="size-4 text-brand" />
                موقع التخزين
              </div>
              <span
                className="rounded-lg bg-card px-2.5 py-1 font-mono text-sm font-bold text-brand"
                dir="ltr"
              >
                {pendingLocation}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label="الصف" error={errors.row_code?.message}>
                <Select
                  {...register("row_code")}
                  disabled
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
                  disabled
                  {...register("position_number")}
                />
              </Field>
              <Field label="الدور" error={errors.level_number?.message}>
                <Select
                  {...register("level_number")}
                  disabled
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
            </div>
          </>
        ) : (
          <div className="space-y-3 rounded-xl border border-line bg-elevated/40 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-muted">
                <MapPin className="size-4 text-brand" />
                المواقع المحددة
              </div>
              <span className="rounded-lg bg-card px-2.5 py-1 text-[11px] font-bold text-brand">
                {selectedLocations.length} موقع
              </span>
            </div>

            <div>
              <p className="mb-1.5 text-[11px] text-muted">الصف</p>
              <div className="flex flex-wrap gap-1">
                {WAREHOUSE_ROWS.map((rowCode) => (
                  <button
                    key={rowCode}
                    type="button"
                    onClick={() => setValue("row_code", rowCode)}
                    className={cn(
                      "flex h-8 min-w-8 items-center justify-center rounded-lg border px-2 text-xs font-bold transition",
                      row === rowCode
                        ? "border-brand bg-brand text-white"
                        : "border-line bg-card text-muted hover:border-brand/30 hover:text-ink",
                    )}
                  >
                    {rowCode}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-[11px] text-muted">الدور</p>
              <div className="flex flex-wrap gap-1">
                {Array.from(
                  { length: maxLevel },
                  (_, index) => index + 1,
                ).map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setValue("level_number", String(value))}
                    className={cn(
                      "flex h-8 min-w-11 items-center justify-center rounded-lg border px-2 text-xs font-bold transition",
                      level === value
                        ? "border-brand bg-brand text-white"
                        : "border-line bg-card text-muted hover:border-brand/30 hover:text-ink",
                    )}
                  >
                    {value}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <p className="text-[11px] text-muted">اضغط المواقع للتبديل</p>
                {loadingOccupied ? (
                  <span className="text-[10px] text-muted">جارٍ التحميل…</span>
                ) : (
                  <span className="text-[10px] text-muted">
                    المشغول معطّل تلقائياً
                  </span>
                )}
              </div>
              <div className="grid grid-cols-9 gap-1">
                {Array.from(
                  { length: POSITIONS_PER_ROW },
                  (_, index) => index + 1,
                ).map((positionNumber) => {
                  const code = buildLocation(
                    row,
                    positionNumber,
                    level,
                  );
                  const selected = selectedLocations.includes(code);
                  const isOccupied = occupied.has(code);
                  return (
                    <button
                      key={code}
                      type="button"
                      disabled={isOccupied}
                      onClick={() => toggleLocation(code)}
                      title={isOccupied ? `${code} — مشغول` : code}
                      className={cn(
                        "flex aspect-square items-center justify-center rounded-md border text-[10px] font-bold transition",
                        isOccupied
                          ? "cursor-not-allowed border-line bg-elevated text-muted/40 line-through"
                          : selected
                            ? "border-brand bg-brand text-white"
                            : "border-line bg-card text-muted hover:border-brand/40 hover:text-brand",
                      )}
                    >
                      {positionNumber}
                    </button>
                  );
                })}
              </div>
            </div>

            {selectedLocations.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {selectedLocations.map((code) => (
                  <span
                    key={code}
                    className="inline-flex items-center gap-1 rounded-lg bg-brand-soft px-2 py-1 font-mono text-[10px] font-bold text-brand"
                    dir="ltr"
                  >
                    {code}
                    <button
                      type="button"
                      onClick={() => toggleLocation(code)}
                      aria-label={`إزالة ${code}`}
                      className="text-brand/70 transition hover:text-brand"
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-muted">
                لم يتم تحديد أي موقع بعد.
              </p>
            )}
          </div>
        )}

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
          <Field label="الحالة" error={errors.status?.message}>
            <Select {...register("status")} aria-label="حالة المادة">
              <option value="normal">عادي</option>
              <option value="hold">محجوز (حجر)</option>
              <option value="ret">مسترجع</option>
            </Select>
          </Field>
          <Field label="تاريخ الانتهاء" error={errors.expiry_date?.message}>
            <Input type="date" {...register("expiry_date")} />
          </Field>
        </div>

        {initial ? (
          <p className="rounded-xl bg-elevated px-3 py-2 text-[11px] leading-5 text-muted">
            لتغيير موقع هذا الباليت استخدم زر «نقل» من تفاصيل الباليت لضمان تسجيل الحركة وعدم تعارض المواقع.
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}
