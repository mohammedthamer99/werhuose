"use client";

import { Building2, ListPlus, Loader2, MapPin, Plus, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import {
  listOccupiedLocationsAction,
  savePalletAction,
  savePalletBatchAction,
} from "@/app/actions/pallets";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import {
  buildLocation,
  maxLevelForRow,
  parseLocation,
  POSITIONS_PER_ROW,
  WAREHOUSE_ROWS,
} from "@/lib/locations";
import { getPalletItems } from "@/lib/pallet-items";
import { cn } from "@/lib/utils";
import { palletSchema } from "@/lib/validations/pallet";
import type { Pallet } from "@/types/domain";
import type { PalletStatus } from "@/types/database.types";

export type PalletItemFormValue = {
  item_name: string;
  batch_code: string;
  quantity: string;
  carton_packing: string;
  expiry_date: string;
  has_sticker: string;
};

export type PalletFormValues = {
  row_code: string;
  position_number: string;
  level_number: string;
  company_name: string;
  multi_item: string;
  items: PalletItemFormValue[];
  item_name: string;
  batch_code: string;
  quantity: string;
  carton_packing: string;
  has_sticker: string;
  status: PalletStatus;
  expiry_date: string;
};

function toItemFormValues(
  items: {
    item_name: string;
    batch_code: string | null;
    quantity: number | null;
    carton_packing: number | null;
    expiry_date: string | null;
    has_sticker: boolean;
  }[],
): PalletItemFormValue[] {
  return items.map((item) => ({
    item_name: item.item_name,
    batch_code: item.batch_code ?? "",
    quantity:
      item.quantity === null || item.quantity === undefined
        ? ""
        : String(item.quantity),
    carton_packing:
      item.carton_packing === null || item.carton_packing === undefined
        ? ""
        : String(item.carton_packing),
    expiry_date: item.expiry_date ?? "",
    has_sticker: String(item.has_sticker),
  }));
}

function buildSubmitPayload(values: PalletFormValues): Record<string, unknown> {
  if (values.multi_item !== "true") {
    return { ...values, items: undefined };
  }
  const items = (values.items ?? []).map((item) => ({
    item_name: item.item_name,
    batch_code: item.batch_code,
    quantity: item.quantity,
    carton_packing: item.carton_packing,
    expiry_date: item.expiry_date,
    has_sticker: item.has_sticker,
  }));
  const first = items[0];
  return {
    ...values,
    item_name: first?.item_name ?? "",
    batch_code: first?.batch_code ?? "",
    quantity: first?.quantity ?? "",
    items,
  };
}

function mapIssuePath(
  issuePath: readonly PropertyKey[],
  values: PalletFormValues,
): string {
  const path = issuePath.map(String);
  if (
    values.multi_item === "true" &&
    path.length === 1 &&
    (path[0] === "item_name" ||
      path[0] === "batch_code" ||
      path[0] === "quantity" ||
      path[0] === "carton_packing" ||
      path[0] === "expiry_date" ||
      path[0] === "has_sticker")
  ) {
    return `items.0.${path[0]}`;
  }
  return path.join(".");
}

export type PalletLocationDefault = {
  row: string;
  position: number;
  level: number;
};

type PendingPallet = {
  key: string;
  values: PalletFormValues;
  locations: string[];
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
  const [pendingPallets, setPendingPallets] = useState<PendingPallet[]>([]);
  const [savingBatch, setSavingBatch] = useState(false);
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
      multi_item: "false",
      items: [],
      item_name: "",
      batch_code: "",
      quantity: "",
      carton_packing: "",
      has_sticker: "false",
      status: "normal",
      expiry_date: "",
    },
  });
  const {
    fields: itemFields,
    append: appendItem,
    remove: removeItem,
    replace: replaceItems,
  } = useFieldArray({ control, name: "items" });

  const row = useWatch({ control, name: "row_code" }) || "A";
  const multiMode = useWatch({ control, name: "multi_item" }) === "true";
  const position = Number(useWatch({ control, name: "position_number" })) || 1;
  const level = Number(useWatch({ control, name: "level_number" })) || 1;
  const maxLevel = maxLevelForRow(row);
  const isEdit = Boolean(initial);

  useEffect(() => {
    if (!open) return;
    clearErrors();
    const initialItems = initial ? getPalletItems(initial) : [];
    const initialMulti = initialItems.length > 1;
    reset({
      row_code: initial?.row_code ?? defaultLocation?.row ?? "A",
      position_number: String(
        initial?.position_number ?? defaultLocation?.position ?? 1,
      ),
      level_number: String(initial?.level_number ?? defaultLocation?.level ?? 1),
      company_name: initial?.company_name ?? "",
      multi_item: initialMulti ? "true" : "false",
      items: initialMulti ? toItemFormValues(initialItems) : [],
      item_name: initial?.item_name ?? "",
      batch_code: initial?.batch_code ?? "",
      quantity:
        initial?.quantity === null || initial?.quantity === undefined
          ? ""
          : String(initial.quantity),
      carton_packing:
        initial?.carton_packing === null || initial?.carton_packing === undefined
          ? ""
          : String(initial.carton_packing),
      has_sticker: String(initial?.has_sticker ?? false),
      status: initial?.status ?? "normal",
      expiry_date: initial?.expiry_date ?? "",
    });
  }, [open, initial, defaultLocation, reset, clearErrors]);

  const handleMultiModeChange = (enabled: boolean) => {
    const values = getValues();
    if (enabled) {
      const first: PalletItemFormValue = {
        item_name: values.item_name,
        batch_code: values.batch_code,
        quantity: values.quantity,
        carton_packing: values.carton_packing,
        expiry_date: values.expiry_date,
        has_sticker: values.has_sticker,
      };
      const existing =
        values.items && values.items.length > 1
          ? values.items
          : [
              first,
              {
                item_name: "",
                batch_code: "",
                quantity: "",
                carton_packing: "",
                expiry_date: "",
                has_sticker: "false",
              },
            ];
      setValue("multi_item", "true");
      replaceItems(existing);
    } else {
      const first = values.items?.[0];
      if (first) {
        setValue("item_name", first.item_name);
        setValue("batch_code", first.batch_code);
        setValue("quantity", first.quantity);
        setValue("carton_packing", first.carton_packing);
        setValue("expiry_date", first.expiry_date);
        setValue("has_sticker", first.has_sticker);
      }
      setValue("multi_item", "false");
      replaceItems([]);
    }
    clearErrors();
  };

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
    const payload = buildSubmitPayload(values);
    if (isEdit) {
      const parsed = palletSchema.safeParse(payload);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          setError(mapIssuePath(issue.path, values) as keyof PalletFormValues, {
            message: issue.message,
          });
        }
        return;
      }

      const result = await savePalletAction(payload, initial?.id);
      if (!result.ok) {
        toast({
          title: "تعذر الحفظ",
          description: result.message,
          variant: "error",
        });
        if (result.fieldErrors) {
          for (const [field, messages] of Object.entries(result.fieldErrors)) {
            if (messages?.[0]) {
              const mapped =
                values.multi_item === "true" &&
                (field === "item_name" ||
                  field === "batch_code" ||
                  field === "quantity" ||
                  field === "carton_packing" ||
                  field === "expiry_date" ||
                  field === "has_sticker")
                  ? (`items.0.${field}` as const)
                  : field;
              setError(mapped as keyof PalletFormValues, {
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

    const pendingLocationSet = new Set(
      pendingPallets.flatMap((item) => item.locations),
    );
    if (selectedLocations.some((code) => pendingLocationSet.has(code))) {
      toast({
        title: "يوجد موقع محدد مسبقاً في قائمة الانتظار",
        variant: "error",
      });
      return;
    }

    const parsed = palletSchema.safeParse({
      ...payload,
      row_code: firstLocation.row,
      position_number: firstLocation.position,
      level_number: firstLocation.level,
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        setError(mapIssuePath(issue.path, values) as keyof PalletFormValues, {
          message: issue.message,
        });
      }
      return;
    }

    setPendingPallets((current) => [
      ...current,
      {
        key: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        values,
        locations: [...selectedLocations],
      },
    ]);
    setSelectedLocations([]);
    clearErrors();
    reset({
      row_code: values.row_code,
      position_number: values.position_number,
      level_number: values.level_number,
      company_name: "",
      multi_item: "false",
      items: [],
      item_name: "",
      batch_code: "",
      quantity: "",
      carton_packing: "",
      has_sticker: "false",
      status: "normal",
      expiry_date: "",
    });
    toast({
      title: "تمت إضافة الباليت إلى القائمة",
      description: "أكمل بقية الباليتات ثم اضغط حفظ الكل.",
      variant: "success",
    });
  });

  const handleSaveAll = async () => {
    if (pendingPallets.length === 0) {
      toast({ title: "أضف باليتاً واحداً على الأقل إلى القائمة", variant: "error" });
      return;
    }
    setSavingBatch(true);
    const result = await savePalletBatchAction(
      pendingPallets.map((item) => ({
        values: item.values,
        locations: item.locations,
      })),
    );
    setSavingBatch(false);
    if (!result.ok) {
      toast({
        title: "تعذر الحفظ",
        description: result.message,
        variant: "error",
      });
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
    setPendingPallets([]);
    onClose();
  };

  const removePendingPallet = (key: string) => {
    setPendingPallets((current) =>
      current.filter((item) => item.key !== key),
    );
  };

  const pendingLocationSet = new Set(
    pendingPallets.flatMap((item) => item.locations),
  );

  const pendingLocation = buildLocation(
    row,
    Math.min(54, Math.max(1, position)),
    Math.min(maxLevel, Math.max(1, level)),
  );

  const busy = isSubmitting || savingBatch;

  const handleClose = () => {
    if (savingBatch) return;
    setPendingPallets([]);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      title={isEdit ? "تعديل الباليت" : "إضافة باليت"}
      description={
        isEdit
          ? "عدّل بيانات المادة. لتغيير الموقع استخدم إجراء النقل."
          : "أضف عدة باليتات إلى القائمة، ثم احفظها كلها مرة واحدة."
      }
      size="lg"
      footer={
        isEdit ? (
          <>
            <Button variant="outline" onClick={onClose} disabled={busy}>
              إلغاء
            </Button>
            <Button onClick={onSubmit} disabled={busy}>
              {isSubmitting ? <Loader2 className="size-4 animate-spin" /> : null}
              حفظ التعديلات
            </Button>
          </>
        ) : (
          <>
            <Button variant="outline" onClick={handleClose} disabled={busy}>
              إلغاء
            </Button>
            <Button variant="secondary" onClick={onSubmit} disabled={busy}>
              {isSubmitting ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <ListPlus className="size-4" />
              )}
              إضافة إلى القائمة
            </Button>
            <Button
              onClick={() => void handleSaveAll()}
              disabled={busy || pendingPallets.length === 0}
            >
              {savingBatch ? (
                <Loader2 className="size-4 animate-spin" />
              ) : null}
              حفظ الكل
              {pendingPallets.length > 0 ? ` (${pendingPallets.length})` : ""}
            </Button>
          </>
        )
      }
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {!isEdit && pendingPallets.length > 0 ? (
          <div className="space-y-2 rounded-xl border border-brand/25 bg-brand-soft/40 p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-ink">
                الباليتات في قائمة الانتظار
              </p>
              <span className="rounded-lg bg-card px-2 py-0.5 text-[11px] font-bold text-brand">
                {pendingPallets.reduce(
                  (total, item) => total + item.locations.length,
                  0,
                )}{" "}
                باليت
              </span>
            </div>
            <ul className="space-y-1.5">
              {pendingPallets.map((item) => (
                <li
                  key={item.key}
                  className="flex items-start justify-between gap-2 rounded-lg border border-line bg-card px-2.5 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold text-ink">
                      {item.values.multi_item === "true"
                        ? (() => {
                            const named = item.values.items.filter((entry) =>
                              entry.item_name.trim(),
                            );
                            if (named.length === 0) return "بدون اسم مادة";
                            return named.length > 1
                              ? `${named[0]!.item_name} +${named.length - 1}`
                              : named[0]!.item_name;
                          })()
                        : item.values.item_name}
                    </p>
                    <p className="mt-0.5 truncate text-[10px] text-muted">
                      {[
                        item.values.company_name,
                        item.values.multi_item === "true"
                          ? `المواد: ${
                              item.values.items.filter((entry) =>
                                entry.item_name.trim(),
                              ).length
                            }`
                          : item.values.quantity
                            ? `الكمية: ${item.values.quantity}`
                            : null,
                      ]
                        .filter(Boolean)
                        .join(" · ") || "دون شركة أو كمية"}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {item.locations.map((code) => (
                        <span
                          key={code}
                          className="rounded-md bg-brand-soft px-1.5 py-0.5 font-mono text-[10px] font-bold text-brand"
                          dir="ltr"
                        >
                          {code}
                        </span>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => removePendingPallet(item.key)}
                    aria-label={`إزالة ${item.values.item_name}`}
                    className="flex size-7 shrink-0 items-center justify-center rounded-lg text-danger transition hover:bg-danger-soft"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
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
                  const isPending = pendingLocationSet.has(code);
                  const isDisabled = isOccupied || isPending;
                  return (
                    <button
                      key={code}
                      type="button"
                      disabled={isDisabled}
                      onClick={() => toggleLocation(code)}
                      title={
                        isOccupied
                          ? `${code} — مشغول`
                          : isPending
                            ? `${code} — مضاف إلى القائمة`
                            : code
                      }
                      className={cn(
                        "flex aspect-square items-center justify-center rounded-md border text-[10px] font-bold transition",
                        isOccupied
                          ? "cursor-not-allowed border-line bg-elevated text-muted/40 line-through"
                          : isPending
                            ? "cursor-not-allowed border-brand/30 bg-brand-soft text-brand/50 line-through"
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
          <Field
            label="الشركة / الوكالة"
            hint="لإضافة شركة جديدة اذهب إلى قسم الشركات"
            error={errors.company_name?.message}
          >
            <div className="relative">
              <Building2 className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-brand" />
              <Select
                aria-label="الشركة / الوكالة"
                className="h-11 rounded-xl border-brand/25 bg-brand-soft/30 pr-10 pl-9 font-semibold text-ink shadow-xs hover:border-brand/50 hover:bg-brand-soft/50"
                {...register("company_name")}
              >
                <option value="">بدون شركة</option>
                {initial?.company_name &&
                !companies.includes(initial.company_name) ? (
                  <option value={initial.company_name}>
                    {initial.company_name}
                  </option>
                ) : null}
                {companies.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </Select>
            </div>
          </Field>
          <Field
            label="محتوى الباليت"
            hint="اختر «أكثر من مادة» لإضافة عدة مواد في نفس الباليت والموقع"
          >
            <Select
              aria-label="محتوى الباليت"
              value={multiMode ? "true" : "false"}
              onChange={(event) =>
                handleMultiModeChange(event.target.value === "true")
              }
            >
              <option value="false">مادة واحدة</option>
              <option value="true">أكثر من مادة</option>
            </Select>
          </Field>

          {multiMode ? (
            <div className="space-y-2 rounded-xl border border-brand/25 bg-brand-soft/30 p-3 sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-ink">
                  مواد الباليت ({itemFields.length})
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    appendItem({
                      item_name: "",
                      batch_code: "",
                      quantity: "",
                      carton_packing: "",
                      expiry_date: "",
                      has_sticker: "false",
                    })
                  }
                >
                  <Plus className="size-3.5" />
                  إضافة مادة أخرى
                </Button>
              </div>
              {itemFields.map((field, index) => {
                const rowErrors = errors.items?.[index] as
                  | {
                      item_name?: { message?: string };
                      batch_code?: { message?: string };
                      quantity?: { message?: string };
                      carton_packing?: { message?: string };
                      expiry_date?: { message?: string };
                      has_sticker?: { message?: string };
                    }
                  | undefined;
                return (
                  <div
                    key={field.id}
                    className="rounded-lg border border-line bg-card p-2.5"
                  >
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="rounded-md bg-brand-soft px-2 py-0.5 text-[11px] font-bold text-brand">
                        المادة {index + 1}
                      </span>
                      <button
                        type="button"
                        disabled={itemFields.length <= 1}
                        onClick={() => removeItem(index)}
                        aria-label={`إزالة المادة ${index + 1}`}
                        className="flex size-8 items-center justify-center rounded-lg border border-line text-danger transition hover:border-danger/40 hover:bg-danger-soft disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      <Field
                        label="اسم المادة"
                        error={rowErrors?.item_name?.message}
                      >
                        <Input
                          placeholder="اسم المادة"
                          {...register(`items.${index}.item_name`)}
                        />
                      </Field>
                      <Field
                        label="كود المادة (الباتش)"
                        error={rowErrors?.batch_code?.message}
                      >
                        <Input
                          dir="ltr"
                          placeholder="BATCH-001"
                          {...register(`items.${index}.batch_code`)}
                        />
                      </Field>
                      <Field
                        label="الكمية"
                        error={rowErrors?.quantity?.message}
                      >
                        <Input
                          type="number"
                          min={0}
                          step="any"
                          inputMode="decimal"
                          placeholder="اختياري"
                          {...register(`items.${index}.quantity`)}
                        />
                      </Field>
                      <Field
                        label="تعبئة الكرتون (قطعة)"
                        error={rowErrors?.carton_packing?.message}
                      >
                        <Input
                          type="number"
                          min={0}
                          step="any"
                          inputMode="decimal"
                          placeholder="مثال: 100"
                          {...register(`items.${index}.carton_packing`)}
                        />
                      </Field>
                      <Field
                        label="تاريخ الانتهاء"
                        error={rowErrors?.expiry_date?.message}
                      >
                        <Input
                          type="date"
                          {...register(`items.${index}.expiry_date`)}
                        />
                      </Field>
                      <Field
                        label="الستيكر"
                        error={rowErrors?.has_sticker?.message}
                      >
                        <Select
                          aria-label={`حالة الستيكر للمادة ${index + 1}`}
                          {...register(`items.${index}.has_sticker`)}
                        >
                          <option value="false">بدون ستيكر</option>
                          <option value="true">مع ستيكر</option>
                        </Select>
                      </Field>
                    </div>
                  </div>
                );
              })}
              <p className="text-[11px] leading-5 text-muted">
                نفس الباليت ونفس الموقع، مع أكثر من اسم مادة وباتش وكمية وتعبئة وتاريخ انتهاء وستيكر لكل مادة. تُحسب الكمية الكلية للباليت تلقائياً من مجموع كميات المواد.
              </p>
              {(errors.items as { message?: string } | undefined)?.message ? (
                <p className="text-xs font-semibold text-danger">
                  {(errors.items as { message?: string }).message}
                </p>
              ) : null}
            </div>
          ) : (
            <>
              <Field label="اسم المادة" error={errors.item_name?.message}>
                <Input
                  placeholder="مثال: شامبو أطفال"
                  {...register("item_name")}
                />
              </Field>
              <Field
                label="كود المادة (الباتش)"
                error={errors.batch_code?.message}
              >
                <Input
                  dir="ltr"
                  placeholder="BATCH-001"
                  {...register("batch_code")}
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
            </>
          )}
          {!multiMode ? (
            <>
              <Field
                label="تعبئة الكرتون (قطعة)"
                hint="عدد القطع داخل الكرتون الواحد، مثال: 100"
                error={errors.carton_packing?.message}
              >
                <Input
                  type="number"
                  min={0}
                  step="any"
                  inputMode="decimal"
                  placeholder="مثال: 100"
                  {...register("carton_packing")}
                />
              </Field>
              <Field label="الستيكر" error={errors.has_sticker?.message}>
                <Select {...register("has_sticker")} aria-label="حالة الستيكر">
                  <option value="false">بدون ستيكر</option>
                  <option value="true">مع ستيكر</option>
                </Select>
              </Field>
            </>
          ) : null}
          <Field label="الحالة" error={errors.status?.message}>
            <Select {...register("status")} aria-label="حالة المادة">
              <option value="normal">عادي</option>
              <option value="hold">محجوز (حجر)</option>
              <option value="ret">مسترجع</option>
            </Select>
          </Field>
          {!multiMode ? (
            <Field label="تاريخ الانتهاء" error={errors.expiry_date?.message}>
              <Input type="date" {...register("expiry_date")} />
            </Field>
          ) : null}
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
