"use client";

import { AlertTriangle, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import {
  checkPiecePalletWarning,
  savePieceAction,
} from "@/app/actions/pieces";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { pieceSchema } from "@/lib/validations/piece";
import type { Company, Piece } from "@/types/domain";

type PalletMatch = {
  location_code: string;
  company_name: string | null;
  quantity: number | null;
};

type FormValues = {
  company_name: string;
  item_name: string;
  batch_code: string;
  quantity: string;
  storage_location: string;
  expiry_date: string;
};

export function PieceFormDialog({
  open,
  onClose,
  companies,
  initial,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  companies: Company[];
  initial?: Piece | null;
  onSaved?: () => void;
}) {
  const { toast } = useToast();
  const [matchResult, setMatchResult] = useState<{
    key: string;
    matches: PalletMatch[];
    error: string | null;
  }>({ key: "", matches: [], error: null });
  const requestRef = useRef(0);
  const {
    register,
    handleSubmit,
    reset,
    control,
    setError,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    defaultValues: {
      company_name: "",
      item_name: "",
      batch_code: "",
      quantity: "",
      storage_location: "",
      expiry_date: "",
    },
  });

  useEffect(() => {
    if (!open) return;
    clearErrors();
    reset({
      company_name: initial?.company_name ?? "",
      item_name: initial?.item_name ?? "",
      batch_code: initial?.batch_code ?? "",
      quantity:
        initial?.quantity === null || initial?.quantity === undefined
          ? ""
          : String(initial.quantity),
      storage_location: initial?.storage_location ?? "",
      expiry_date: initial?.expiry_date ?? "",
    });
  }, [open, initial, reset, clearErrors]);

  const companyName = useWatch({ control, name: "company_name" });
  const itemName = useWatch({ control, name: "item_name" });
  const batchCode = useWatch({ control, name: "batch_code" });
  const batch = batchCode.trim();
  const item = itemName.trim();
  const company = companyName.trim();
  const queryKey = `${item}\u0000${batch}\u0000${company}`;
  const matchState =
    open && (batch || item) && matchResult.key === queryKey
      ? matchResult
      : null;
  const matches = matchState?.matches ?? [];
  const matchError = matchState?.error ?? null;

  useEffect(() => {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    if (!open || (!batch && !item)) return;

    const timeout = window.setTimeout(() => {
      void checkPiecePalletWarning({
        itemName: item,
        batchCode: batch || undefined,
        companyName: company || undefined,
      })
        .then((result) => {
          if (requestRef.current === requestId) {
            setMatchResult({
              key: queryKey,
              matches: result.matches,
              error: result.error,
            });
          }
        })
        .catch(() => {
          if (requestRef.current === requestId) {
            setMatchResult({
              key: queryKey,
              matches: [],
              error: "تعذر التحقق من وجود المادة في الباليتات. حاول مرة أخرى.",
            });
          }
        });
    }, 300);

    return () => {
      window.clearTimeout(timeout);
      if (requestRef.current === requestId) requestRef.current += 1;
    };
  }, [open, batch, company, item, queryKey]);

  const closeDialog = () => {
    setMatchResult({ key: "", matches: [], error: null });
    onClose();
  };

  const onSubmit = handleSubmit(async (values) => {
    const parsed = pieceSchema.safeParse(values);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (typeof field === "string") {
          setError(field as keyof FormValues, { message: issue.message });
        }
      }
      return;
    }

    const result = await savePieceAction(values, initial?.id);
    if (!result.ok) {
      toast({ title: "تعذر الحفظ", description: result.message, variant: "error" });
      if (result.fieldErrors) {
        for (const [field, messages] of Object.entries(result.fieldErrors)) {
          if (messages?.[0]) {
            setError(field as keyof FormValues, { message: messages[0] });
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
    onSaved?.();
    closeDialog();
  });

  return (
    <Dialog
      open={open}
      onClose={closeDialog}
      title={initial ? "تعديل القطعة" : "إضافة قطعة"}
      description="القطع هي المواد المسجلة خارج الباليتات."
      footer={
        <>
          <Button variant="outline" onClick={closeDialog} disabled={isSubmitting}>
            إلغاء
          </Button>
          <Button onClick={onSubmit} disabled={isSubmitting}>
            {isSubmitting ? <Loader2 className="size-4 animate-spin" /> : null}
            {initial ? "حفظ التعديلات" : "حفظ القطعة"}
          </Button>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="الشركة / الوكالة" error={errors.company_name?.message}>
            <Input
              list="piece-companies"
              placeholder="اكتب أو اختر الشركة"
              {...register("company_name")}
            />
            <datalist id="piece-companies">
              {companies.map((company) => (
                <option key={company.id} value={company.name} />
              ))}
            </datalist>
          </Field>
          <Field label="اسم المادة" error={errors.item_name?.message}>
            <Input placeholder="اسم المادة" {...register("item_name")} />
          </Field>
          <Field label="كود المادة (الباتش)" error={errors.batch_code?.message}>
            <Input dir="ltr" placeholder="BATCH-001" {...register("batch_code")} />
          </Field>
          <Field label="الكمية (قطع)" error={errors.quantity?.message}>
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
            label="مكان التخزين داخل قسم القطع"
            error={errors.storage_location?.message}
          >
            <Input placeholder="رف، دولاب، زاوية…" {...register("storage_location")} />
          </Field>
          <Field label="تاريخ الانتهاء" error={errors.expiry_date?.message}>
            <Input type="date" {...register("expiry_date")} />
          </Field>
        </div>

        {matchError ? (
          <div
            role="status"
            className="rounded-xl border border-danger/30 bg-danger-soft/50 p-3 text-xs font-semibold leading-6 text-danger"
          >
            {matchError}
          </div>
        ) : null}

        {matches.length > 0 ? (
          <div className="rounded-xl border border-warn/30 bg-warn-soft/70 p-3">
            <p className="flex items-center gap-1.5 text-xs font-bold text-warn">
              <AlertTriangle className="size-4" />
              هذه المادة موجودة أيضاً في الباليتات
            </p>
            <ul className="mt-1.5 space-y-1 text-[11px] leading-5 text-ink">
              {matches.map((pallet) => (
                <li key={pallet.location_code}>
                  <span className="font-mono font-bold" dir="ltr">
                    {pallet.location_code}
                  </span>{" "}
                  — الكمية {pallet.quantity ?? 0}
                  {pallet.company_name ? ` · ${pallet.company_name}` : ""}
                </li>
              ))}
            </ul>
            <p className="mt-1.5 text-[10px] text-muted">
              التحذير لا يمنع الحفظ، لكن راجع التكرار قبل المتابعة.
            </p>
          </div>
        ) : null}
      </form>
    </Dialog>
  );
}
