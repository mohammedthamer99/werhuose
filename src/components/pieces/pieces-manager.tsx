"use client";

import { Box, Pencil, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { deletePieceAction } from "@/app/actions/pieces";
import {
  PieceFormDialog,
  type PalletWarningSource,
} from "@/components/pieces/piece-form-dialog";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { ExpiryBadge } from "@/components/ui/expiry-badge";
import { useToast } from "@/components/ui/toast";
import { formatNumber } from "@/lib/utils";
import type { Company, Piece } from "@/types/domain";

export function PiecesManager({
  rows,
  companies,
  palletIndex,
  canCreate = false,
  canEdit = false,
  canDelete = false,
}: {
  rows: Piece[];
  companies: Company[];
  palletIndex: PalletWarningSource[];
  canCreate?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Piece | null>(null);
  const [deleting, setDeleting] = useState<Piece | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const openAdd = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (piece: Piece) => {
    setEditing(piece);
    setFormOpen(true);
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setDeleteLoading(true);
    const result = await deletePieceAction(deleting.id);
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
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
        <p className="text-xs font-semibold text-muted">
          {formatNumber(rows.length)} قطعة في هذه الصفحة
        </p>
        {canCreate ? (
          <Button size="sm" onClick={openAdd}>
            <Plus className="size-4" />
            إضافة قطعة
          </Button>
        ) : null}
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={Box}
          title="لا توجد قطع"
          description="ابدأ بإضافة قطعة جديدة أو عدّل كلمة البحث."
          action={
            canCreate ? (
              <Button size="sm" onClick={openAdd}>
                <Plus className="size-4" />
                إضافة قطعة
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-line bg-elevated/60 text-[11px] text-muted">
                  <th className="px-4 py-2.5 font-semibold">المادة</th>
                  <th className="px-3 py-2.5 font-semibold">الشركة</th>
                  <th className="px-3 py-2.5 font-semibold">الباتش</th>
                  <th className="px-3 py-2.5 font-semibold">الكمية</th>
                  <th className="px-3 py-2.5 font-semibold">مكان التخزين</th>
                  <th className="px-3 py-2.5 font-semibold">الانتهاء</th>
                  <th className="px-3 py-2.5 font-semibold" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((piece) => (
                  <tr key={piece.id} className="transition hover:bg-elevated/40">
                    <td className="max-w-56 px-4 py-2.5">
                      <p className="truncate font-bold text-ink">{piece.item_name}</p>
                    </td>
                    <td className="max-w-40 px-3 py-2.5">
                      <p className="truncate text-muted">{piece.company_name ?? "—"}</p>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-muted">
                      {piece.batch_code || "—"}
                    </td>
                    <td className="px-3 py-2.5 font-bold text-ink">
                      {piece.quantity === null ? "—" : formatNumber(piece.quantity)}
                    </td>
                    <td className="max-w-40 px-3 py-2.5">
                      <p className="truncate text-muted">{piece.storage_location || "—"}</p>
                    </td>
                    <td className="px-3 py-2.5">
                      {piece.expiry_date ? (
                        <ExpiryBadge expiry={piece.expiry_date} />
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center justify-end gap-1">
                        {canEdit ? (
                          <Button variant="ghost" size="icon" onClick={() => openEdit(piece)} aria-label="تعديل">
                            <Pencil className="size-3.5" />
                          </Button>
                        ) : null}
                        {canDelete ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setDeleting(piece)}
                            className="text-danger hover:bg-danger-soft"
                            aria-label="حذف"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="divide-y divide-line md:hidden">
            {rows.map((piece) => (
              <li key={piece.id} className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-ink">{piece.item_name}</p>
                    <p className="mt-0.5 truncate text-[11px] text-muted">
                      {piece.company_name ?? "بدون شركة"}
                      {piece.storage_location ? ` · ${piece.storage_location}` : ""}
                    </p>
                  </div>
                  {piece.expiry_date ? <ExpiryBadge expiry={piece.expiry_date} /> : null}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
                  <span>الكمية: <b className="text-ink">{piece.quantity ?? "—"}</b></span>
                  {piece.batch_code ? (
                    <span className="font-mono" dir="ltr">{piece.batch_code}</span>
                  ) : null}
                </div>
                {canEdit || canDelete ? (
                  <div className="mt-2 flex gap-2">
                    {canEdit ? (
                      <Button variant="outline" size="sm" onClick={() => openEdit(piece)}>
                        <Pencil className="size-3.5" />
                        تعديل
                      </Button>
                    ) : null}
                    {canDelete ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-danger hover:bg-danger-soft"
                        onClick={() => setDeleting(piece)}
                      >
                        <Trash2 className="size-3.5" />
                        حذف
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}

      {canCreate || canEdit ? (
      <PieceFormDialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        companies={companies}
        initial={editing}
        palletIndex={palletIndex}
          onSaved={() => router.refresh()}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={handleDelete}
        title="حذف القطعة"
        description={deleting ? `سيتم حذف «${deleting.item_name}» نهائياً.` : undefined}
        confirmLabel="حذف"
        loading={deleteLoading}
      />
    </>
  );
}
