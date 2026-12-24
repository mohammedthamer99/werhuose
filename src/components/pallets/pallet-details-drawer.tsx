"use client";

import {
  ArrowLeftRight,
  Loader2,
  MapPin,
  PackageMinus,
  Pencil,
  Trash2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  clearPalletAction,
  movePalletAction,
  withdrawPalletAction,
} from "@/app/actions/pallets";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Drawer } from "@/components/ui/drawer";
import { Field, Input, Select } from "@/components/ui/input";
import { ExpiryBadge } from "@/components/ui/expiry-badge";
import { useToast } from "@/components/ui/toast";
import {
  buildLocation,
  maxLevelForRow,
  WAREHOUSE_ROWS,
} from "@/lib/locations";
import { getPalletItems } from "@/lib/pallet-items";
import { formatDateTime, formatQuantity } from "@/lib/utils";
import type { Pallet } from "@/types/domain";
import { PalletFormDialog } from "./pallet-form-dialog";
import { StatusBadge } from "./status-badge";
import { StickerBadge } from "./sticker-badge";

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-line py-2.5 last:border-0">
      <span className="text-xs text-muted">{label}</span>
      <span className="text-left text-xs font-semibold text-ink">{children}</span>
    </div>
  );
}

export function PalletDetailsDrawer({
  pallet,
  companies,
  open,
  onClose,
  canEdit = true,
  canDelete = true,
}: {
  pallet: Pallet | null;
  companies: string[];
  open: boolean;
  onClose: () => void;
  canEdit?: boolean;
  canDelete?: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [editOpen, setEditOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [replaceTarget, setReplaceTarget] = useState<{
    itemName: string;
    location: string;
  } | null>(null);
  const [clearOpen, setClearOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [withdrawQty, setWithdrawQty] = useState("");
  const [withdrawItemIndex, setWithdrawItemIndex] = useState("0");
  const [moveRow, setMoveRow] = useState("A");
  const [movePos, setMovePos] = useState("1");
  const [moveLevel, setMoveLevel] = useState("1");
  const [moveItemIndex, setMoveItemIndex] = useState("all");

  if (!pallet) return null;

  const quantity = pallet.quantity;
  const items = getPalletItems(pallet);
  const isMulti = items.length > 1;
  const selectedWithdrawItem =
    isMulti
      ? items[Math.min(items.length - 1, Number(withdrawItemIndex) || 0)] ?? null
      : null;
  const withdrawAvailableQuantity = selectedWithdrawItem
    ? selectedWithdrawItem.quantity
    : quantity;
  const cartonPacking =
    selectedWithdrawItem?.carton_packing ?? pallet.carton_packing;
  const hasCartonPacking = cartonPacking !== null && cartonPacking > 0;
  const withdrawValue = Number(withdrawQty);
  const showWithdrawBreakdown =
    hasCartonPacking &&
    Number.isFinite(withdrawValue) &&
    withdrawValue > 0;
  const withdrawCartons = showWithdrawBreakdown
    ? Math.floor(withdrawValue / cartonPacking)
    : 0;
  const withdrawPieces = showWithdrawBreakdown
    ? Math.round((withdrawValue - withdrawCartons * cartonPacking) * 1000) / 1000
    : 0;
  const maxMoveLevel = maxLevelForRow(moveRow);
  const destination = buildLocation(
    moveRow,
    Math.min(54, Math.max(1, Number(movePos) || 1)),
    Math.min(maxMoveLevel, Math.max(1, Number(moveLevel) || 1)),
  );

  const finish = (message: string, variant: "success" | "error" = "success") => {
    toast({ title: message, variant });
    if (variant === "success") {
      router.refresh();
      onClose();
    }
  };

  const handleWithdraw = async () => {
    const value = Number(withdrawQty);
    if (!Number.isFinite(value) || value <= 0) {
      toast({ title: "اكتب كمية صحيحة أكبر من صفر", variant: "error" });
      return;
    }
    if (isMulti && selectedWithdrawItem) {
      if (selectedWithdrawItem.quantity === null) {
        toast({
          title: "لا توجد كمية مسجلة لهذه المادة",
          variant: "error",
        });
        return;
      }
      if (value > selectedWithdrawItem.quantity) {
        toast({
          title: "الكمية المطلوبة أكبر من المتوفر",
          description: `المتوفر من ${selectedWithdrawItem.item_name}: ${formatQuantity(
            selectedWithdrawItem.quantity,
          )}`,
          variant: "error",
        });
        return;
      }
    } else if (quantity !== null && value > quantity) {
      toast({
        title: "الكمية المطلوبة أكبر من المتوفر",
        description: `المتوفر حالياً ${formatQuantity(quantity)}`,
        variant: "error",
      });
      return;
    }
    setLoading(true);
    const result = await withdrawPalletAction({
      location: pallet.location_code,
      quantity: value,
      ...(isMulti
        ? { item_index: Number(withdrawItemIndex) || 0 }
        : {}),
    });
    setLoading(false);
    if (!result.ok) {
      toast({ title: "تعذر السحب", description: result.message, variant: "error" });
      return;
    }
    setWithdrawOpen(false);
    finish(result.message ?? "تم السحب");
  };

  const handleMove = async (replaceOccupied = false) => {
    setLoading(true);
    const result = await movePalletAction(
      {
        source: pallet.location_code,
        row_code: moveRow,
        position_number: movePos,
        level_number: moveLevel,
        ...(isMulti && moveItemIndex !== "all"
          ? { item_index: Number(moveItemIndex) }
          : {}),
      },
      { replaceOccupied },
    );
    setLoading(false);
    if (!result.ok) {
      if (!replaceOccupied && result.occupied) {
        setReplaceTarget({
          itemName: result.occupied.itemName,
          location: result.occupied.location,
        });
        setMoveOpen(false);
        setReplaceOpen(true);
        return;
      }
      toast({ title: "تعذر النقل", description: result.message, variant: "error" });
      return;
    }
    setReplaceOpen(false);
    setReplaceTarget(null);
    setMoveOpen(false);
    finish(result.message ?? "تم النقل");
  };

  const handleClear = async () => {
    setLoading(true);
    const result = await clearPalletAction(pallet.id);
    setLoading(false);
    if (!result.ok) {
      toast({ title: "تعذر الإخلاء", description: result.message, variant: "error" });
      return;
    }
    setClearOpen(false);
    finish(result.message ?? "تم إخلاء الموقع");
  };

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        title={`الباليت ${pallet.location_code}`}
        description={
          isMulti
            ? `${pallet.item_name} +${items.length - 1}`
            : pallet.item_name
        }
        footer={
          <>
            {canEdit ? (
              <Button variant="outline" onClick={() => setEditOpen(true)}>
                <Pencil className="size-4" />
                تعديل
              </Button>
            ) : null}
            {canEdit ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setWithdrawQty("");
                  setWithdrawItemIndex("0");
                  setWithdrawOpen(true);
                }}
              >
                <PackageMinus className="size-4" />
                سحب كمية
              </Button>
            ) : null}
            {canEdit ? (
              <Button
                variant="outline"
                onClick={() => {
                  setMoveRow(pallet.row_code);
                  setMovePos(String(pallet.position_number));
                  setMoveLevel(String(pallet.level_number));
                  setMoveItemIndex("all");
                  setMoveOpen(true);
                }}
              >
                <ArrowLeftRight className="size-4" />
                نقل
              </Button>
            ) : null}
            {canDelete ? (
              <Button variant="danger" onClick={() => setClearOpen(true)}>
                <Trash2 className="size-4" />
                إخلاء
              </Button>
            ) : null}
          </>
        }
      >
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-lg bg-elevated px-2.5 py-1 font-mono text-xs font-bold text-brand" dir="ltr">
            <MapPin className="size-3.5" />
            {pallet.location_code}
          </span>
          <StatusBadge status={pallet.status} />
          {pallet.has_sticker ? <StickerBadge /> : null}
          <ExpiryBadge expiry={pallet.expiry_date} />
        </div>

        <div className="rounded-xl border border-line px-3">
          {isMulti ? (
            <div className="border-b border-line py-2.5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs text-muted">
                  المواد ({items.length})
                </span>
                <span className="text-xs font-semibold text-ink">
                  الإجمالي:{" "}
                  {quantity === null ? "غير مسجل" : formatQuantity(quantity)}
                </span>
              </div>
              <ul className="space-y-1.5">
                {items.map((item, index) => (
                  <li
                    key={`${item.item_name}-${index}`}
                    className="rounded-lg border border-line bg-elevated/50 px-2.5 py-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-bold text-ink">
                        {item.item_name}
                      </span>
                      <span className="shrink-0 text-[11px] font-bold text-brand">
                        {item.quantity === null
                          ? "—"
                          : formatQuantity(item.quantity)}
                      </span>
                    </div>
                    <p
                      className="mt-0.5 font-mono text-[10px] text-muted"
                      dir="ltr"
                    >
                      {item.batch_code ?? "بدون باتش"}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <ExpiryBadge expiry={item.expiry_date} />
                      {item.has_sticker ? <StickerBadge /> : null}
                      {item.carton_packing !== null ? (
                        <span className="text-[10px] text-muted">
                          تعبئة: {formatQuantity(item.carton_packing)} قطعة
                        </span>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <>
              <DetailRow label="اسم المادة">{pallet.item_name}</DetailRow>
              <DetailRow label="كود المادة (الباتش)">
                <span dir="ltr">{pallet.batch_code ?? "—"}</span>
              </DetailRow>
              <DetailRow label="الكمية الحالية">
                {quantity === null ? "غير مسجلة" : formatQuantity(quantity)}
              </DetailRow>
            </>
          )}
          <DetailRow label="الشركة / الوكالة">{pallet.company_name ?? "—"}</DetailRow>
          <DetailRow label="الستيكر">
            {pallet.has_sticker ? "مع ستيكر" : "بدون ستيكر"}
          </DetailRow>
          <DetailRow label="تعبئة الكرتون">
            {pallet.carton_packing === null
              ? "—"
              : `${formatQuantity(pallet.carton_packing)} قطعة`}
          </DetailRow>
          <DetailRow label="تاريخ الانتهاء">
            <ExpiryBadge expiry={pallet.expiry_date} />
          </DetailRow>
          <DetailRow label="آخر تحديث">
            {formatDateTime(pallet.updated_at)}
          </DetailRow>
        </div>

        <p className="mt-4 rounded-xl bg-elevated px-3 py-2 text-[11px] leading-5 text-muted">
          السحب والنقل يحدّثان الرصيد ويسجلان الحركة تلقائياً. إذا كان الموقع الجديد مشغولاً سيُطلب منك تأكيد حذف الباليت القديم.
        </p>
      </Drawer>

      {canEdit ? (
        <PalletFormDialog
          open={editOpen}
        onClose={() => setEditOpen(false)}
        companies={companies}
        initial={pallet}
          onSaved={() => {
            setEditOpen(false);
            router.refresh();
            onClose();
          }}
        />
      ) : null}

      <Dialog
        open={withdrawOpen}
        onClose={() => setWithdrawOpen(false)}
        title="سحب كمية من الباليت"
        description={
          selectedWithdrawItem
            ? `الموقع ${pallet.location_code} · ${selectedWithdrawItem.item_name} · المتوفر ${
                selectedWithdrawItem.quantity === null
                  ? "غير مسجل"
                  : formatQuantity(selectedWithdrawItem.quantity)
              }`
            : `الموقع ${pallet.location_code} · المتوفر ${formatQuantity(quantity)}`
        }
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setWithdrawOpen(false)} disabled={loading}>
              إلغاء
            </Button>
            <Button onClick={handleWithdraw} disabled={loading}>
              {loading ? <Loader2 className="size-4 animate-spin" /> : null}
              تأكيد السحب
            </Button>
          </>
        }
      >
        {isMulti ? (
          <div className="mb-3">
            <Field label="المادة المطلوب السحب منها">
              <Select
                aria-label="المادة"
                value={withdrawItemIndex}
                onChange={(event) => setWithdrawItemIndex(event.target.value)}
              >
                {items.map((item, index) => (
                  <option
                    key={`${item.item_name}-${index}`}
                    value={String(index)}
                    disabled={item.quantity === null}
                  >
                    {item.item_name}
                    {item.batch_code ? ` · ${item.batch_code}` : ""} —{" "}
                    {item.quantity === null
                      ? "غير مسجل"
                      : formatQuantity(item.quantity)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        ) : null}
        <Field
          label="الكمية المطلوب سحبها"
          hint={
            isMulti
              ? "إذا وصلت كمية المادة إلى صفر تُحذف من الباليت. وإذا لم يتبقَّ أي مادة يُخلّى الموقع."
              : "إذا أصبح الرصيد صفراً يتم إخلاء الموقع تلقائياً."
          }
        >
          <Input
            type="number"
            min={1}
            max={withdrawAvailableQuantity ?? undefined}
            step="any"
            inputMode="decimal"
            value={withdrawQty}
            onChange={(event) => setWithdrawQty(event.target.value)}
            placeholder="0"
            autoFocus
          />
        </Field>
        {hasCartonPacking ? (
          <div className="mt-3 space-y-1.5 rounded-xl border border-brand/20 bg-brand-soft/40 px-3 py-2.5">
            <p className="text-[11px] font-semibold text-muted">
              تعبئة الكرتون:{" "}
              <span className="font-bold text-ink">
                {formatQuantity(cartonPacking)} قطعة
              </span>{" "}
              لكل كارتون
            </p>
            {showWithdrawBreakdown ? (
              <p className="text-sm font-bold text-brand">
                المطلوب سحبه:{" "}
                {withdrawCartons > 0
                  ? `${formatQuantity(withdrawCartons)} كارتون`
                  : null}
                {withdrawCartons > 0 && withdrawPieces > 0 ? " + " : null}
                {withdrawPieces > 0
                  ? `${formatQuantity(withdrawPieces)} قطعة`
                  : null}
                {withdrawCartons === 0 && withdrawPieces === 0
                  ? "0 قطعة"
                  : null}
              </p>
            ) : (
              <p className="text-[11px] text-muted">
                أدخل الكمية المطلوبة ليظهر عدد الكراتين والقطع.
              </p>
            )}
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={moveOpen}
        onClose={() => setMoveOpen(false)}
        title={isMulti ? "نقل الباليت أو مادة محددة" : "نقل الباليت"}
        description={`من ${pallet.location_code} إلى الموقع الجديد`}
        footer={
          <>
            <Button variant="outline" onClick={() => setMoveOpen(false)} disabled={loading}>
              إلغاء
            </Button>
            <Button onClick={() => handleMove()} disabled={loading}>
              {loading ? <Loader2 className="size-4 animate-spin" /> : null}
              تأكيد النقل
            </Button>
          </>
        }
      >
        <div className="mb-4 flex items-center justify-between rounded-xl border border-line bg-elevated/60 px-3 py-2.5">
          <span className="text-xs text-muted">الموقع الجديد</span>
          <span className="font-mono text-sm font-bold text-brand" dir="ltr">
            {destination}
          </span>
        </div>
        {isMulti ? (
          <div className="mb-3">
            <Field
              label="نوع النقل"
              hint="يمكنك نقل مادة واحدة فقط أو نقل الباليت بالكامل بكل مواده"
            >
              <Select
                aria-label="نوع النقل"
                value={moveItemIndex}
                onChange={(event) => setMoveItemIndex(event.target.value)}
              >
                <option value="all">
                  نقل الباليت بالكامل ({items.length} مواد)
                </option>
                {items.map((item, index) => (
                  <option
                    key={`${item.item_name}-${index}`}
                    value={String(index)}
                  >
                    نقل المادة: {item.item_name}
                    {item.batch_code ? ` · ${item.batch_code}` : ""} —{" "}
                    {item.quantity === null
                      ? "الكمية غير مسجلة"
                      : formatQuantity(item.quantity)}
                  </option>
                ))}
              </Select>
            </Field>
            <p className="mt-2 rounded-lg bg-elevated px-3 py-2 text-[11px] leading-5 text-muted">
              {moveItemIndex === "all"
                ? "سيتم نقل الباليت بكل مواده إلى الموقع الجديد، ويُفرغ الموقع الحالي."
                : "سيتم نقل المادة المحددة فقط إلى الموقع الجديد، وتبقى بقية المواد في الباليت بالموقع الحالي."}
            </p>
          </div>
        ) : null}
        <div className="grid grid-cols-3 gap-3">
          <Field label="الصف">
            <Select
              value={moveRow}
              onChange={(event) => {
                const nextRow = event.target.value;
                setMoveRow(nextRow);
                const nextMax = maxLevelForRow(nextRow);
                if (Number(moveLevel) > nextMax) {
                  setMoveLevel(String(nextMax));
                }
              }}
            >
              {WAREHOUSE_ROWS.map((row) => (
                <option key={row} value={row}>
                  {row}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="الموقع">
            <Input
              type="number"
              min={1}
              max={54}
              value={movePos}
              onChange={(event) => setMovePos(event.target.value)}
            />
          </Field>
          <Field label="الدور">
            <Select
              value={moveLevel}
              onChange={(event) => setMoveLevel(event.target.value)}
            >
              {Array.from({ length: maxMoveLevel }, (_, index) => index + 1).map(
                (value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ),
              )}
            </Select>
          </Field>
        </div>
        {destination === pallet.location_code ? (
          <p className="mt-3 rounded-lg bg-warn-soft px-3 py-2 text-xs text-warn">
            اختر موقعاً مختلفاً عن الموقع الحالي.
          </p>
        ) : null}
      </Dialog>

      <ConfirmDialog
        open={replaceOpen}
        onClose={() => {
          setReplaceOpen(false);
          setReplaceTarget(null);
        }}
        onConfirm={() => handleMove(true)}
        loading={loading}
        title="الموقع مشغول"
        description={
          replaceTarget
            ? `يوجد باليت «${replaceTarget.itemName}» في الموقع ${replaceTarget.location}. هل تريد نقل الباليت الحالي وحذف الباليت القديم؟`
            : undefined
        }
        confirmLabel="نعم"
        cancelLabel="لا"
      />

      <ConfirmDialog
        open={clearOpen}
        onClose={() => setClearOpen(false)}
        onConfirm={handleClear}
        loading={loading}
        title="إخلاء الموقع؟"
        description={
          isMulti
            ? `سيتم حذف الباليت ${pallet.location_code} (${items.length} مواد) من المخزون.`
            : `سيتم حذف الباليت ${pallet.location_code} (${pallet.item_name}) من المخزون.`
        }
        confirmLabel="إخلاء الموقع"
      />
    </>
  );
}
