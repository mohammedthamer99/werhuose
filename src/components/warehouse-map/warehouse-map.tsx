"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { PalletDetailsDrawer } from "@/components/pallets/pallet-details-drawer";
import {
  PalletFormDialog,
  type PalletLocationDefault,
} from "@/components/pallets/pallet-form-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  buildLocation,
  maxLevelForRow,
  POSITIONS_PER_ROW,
  WAREHOUSE_ROWS,
} from "@/lib/locations";
import { cn, formatNumber } from "@/lib/utils";
import { palletItemsTitle } from "@/lib/pallet-items";
import type { Company, Pallet } from "@/types/domain";

const cellTone: Record<string, string> = {
  normal: "border-success/25 bg-success-soft text-success",
  hold: "border-warn/25 bg-warn-soft text-warn",
  ret: "border-purple/25 bg-purple-soft text-purple",
};

export function WarehouseMap({
  pallets,
  companies,
  canCreate = false,
  canEdit = false,
  canDelete = false,
}: {
  pallets: Pallet[];
  companies: Company[];
  canCreate?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
}) {
  const router = useRouter();
  const [row, setRow] = useState("A");
  const [level, setLevel] = useState(1);
  const [selected, setSelected] = useState<Pallet | null>(null);
  const [addLocation, setAddLocation] = useState<PalletLocationDefault | null>(
    null,
  );

  const byLocation = useMemo(() => {
    const map = new Map<string, Pallet>();
    for (const pallet of pallets) map.set(pallet.location_code, pallet);
    return map;
  }, [pallets]);

  const rowCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const pallet of pallets) {
      counts.set(pallet.row_code, (counts.get(pallet.row_code) ?? 0) + 1);
    }
    return counts;
  }, [pallets]);

  const maxLevel = maxLevelForRow(row);
  const activeLevel = Math.min(level, maxLevel);

  const levelOccupied = useMemo(() => {
    let count = 0;
    for (let position = 1; position <= POSITIONS_PER_ROW; position += 1) {
      if (byLocation.has(buildLocation(row, position, activeLevel))) count += 1;
    }
    return count;
  }, [byLocation, row, activeLevel]);

  const titlesByLocation = useMemo(() => {
    const titles = new Map<string, string>();
    for (const pallet of pallets) {
      titles.set(pallet.location_code, palletItemsTitle(pallet));
    }
    return titles;
  }, [pallets]);

  const companyNames = useMemo(
    () => companies.map((company) => company.name),
    [companies],
  );
  const occupancy = Math.round((levelOccupied / POSITIONS_PER_ROW) * 100);

  return (
    <div className="space-y-4">
      <Card>
        <div className="border-b border-line p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs text-muted">الصف</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {WAREHOUSE_ROWS.map((rowCode) => {
                  const active = rowCode === row;
                  return (
                    <button
                      key={rowCode}
                      type="button"
                      onClick={() => {
                        setRow(rowCode);
                        setLevel((current) =>
                          Math.min(current, maxLevelForRow(rowCode)),
                        );
                      }}
                      className={cn(
                        "flex h-9 min-w-10 items-center justify-center gap-1 rounded-xl border px-2.5 text-sm font-bold transition",
                        active
                          ? "border-brand bg-brand text-white"
                          : "border-line bg-card text-muted hover:border-brand/30 hover:text-ink",
                      )}
                    >
                      {rowCode}
                      <span
                        className={cn(
                          "text-[9px] font-semibold",
                          active ? "text-white/70" : "text-muted/70",
                        )}
                      >
                        {rowCounts.get(rowCode) ?? 0}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            {canCreate ? (
              <Button
                onClick={() =>
                  setAddLocation({ row, position: 1, level: activeLevel })
                }
              >
                <Plus className="size-4" />
                إضافة باليت
              </Button>
            ) : null}
          </div>
        </div>

        <div className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs text-muted">الدور</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {Array.from({ length: maxLevel }, (_, index) => index + 1).map(
                  (value) => {
                    const active = value === activeLevel;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setLevel(value)}
                        className={cn(
                          "flex h-9 min-w-14 items-center justify-center rounded-xl border px-3 text-sm font-bold transition",
                          active
                            ? "border-brand bg-brand text-white"
                            : "border-line bg-card text-muted hover:border-brand/30 hover:text-ink",
                        )}
                      >
                        الدور {value}
                      </button>
                    );
                  },
                )}
              </div>
            </div>

            <div className="rounded-xl bg-elevated px-3 py-2 text-xs font-semibold text-ink">
              المواقع المشغولة: {formatNumber(levelOccupied)} من{" "}
              {POSITIONS_PER_ROW}
            </div>
          </div>

          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-elevated">
            <div
              className="h-full rounded-full bg-brand"
              style={{ width: `${occupancy}%` }}
            />
          </div>

          <div className="mt-4 grid grid-cols-6 gap-1.5 sm:grid-cols-9">
            {Array.from({ length: POSITIONS_PER_ROW }, (_, index) => index + 1).map(
              (position) => {
                const code = buildLocation(row, position, activeLevel);
                const pallet = byLocation.get(code);
                const title = pallet ? titlesByLocation.get(code) ?? "" : "";
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => {
                      if (pallet) setSelected(pallet);
                      else if (canCreate) {
                        setAddLocation({ row, position, level: activeLevel });
                      }
                    }}
                    title={
                      pallet
                        ? `${code} — ${title}${pallet.company_name ? ` — ${pallet.company_name}` : ""}${pallet.has_sticker ? " — مع ستيكر" : ""}`
                        : `${code} — فارغ`
                    }
                    className={cn(
                      "relative flex aspect-square min-h-10 flex-col items-center justify-center rounded-lg border text-[11px] font-bold transition hover:brightness-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40",
                      pallet
                        ? cellTone[pallet.status] ?? cellTone.normal
                        : "border-line bg-card text-muted/70 hover:border-brand/40 hover:text-brand",
                    )}
                  >
                    {position}
                    {pallet?.has_sticker ? (
                      <span className="absolute left-0.5 top-0.5 rounded bg-purple px-1 text-[7px] font-bold leading-3 text-white">
                        ستيكر
                      </span>
                    ) : null}
                    {pallet ? (
                      <span className="absolute bottom-1 max-w-[85%] truncate text-[7px] font-medium opacity-80">
                        {title}
                      </span>
                    ) : null}
                  </button>
                );
              },
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3 text-[10px] text-muted">
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm border border-line bg-card" />
              فارغ
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm bg-success" />
              عادي
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm bg-warn" />
              محجوز
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm bg-purple" />
              مسترجع
            </span>
          </div>
        </div>
      </Card>

      <PalletDetailsDrawer
        pallet={selected}
        companies={companyNames}
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        canEdit={canEdit}
        canDelete={canDelete}
      />

      {canCreate ? (
      <PalletFormDialog
        key={
          addLocation
            ? `${addLocation.row}-${addLocation.position}-${addLocation.level}`
            : "closed"
        }
        open={Boolean(addLocation)}
        onClose={() => setAddLocation(null)}
        companies={companyNames}
        defaultLocation={addLocation ?? undefined}
          onSaved={() => {
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}
