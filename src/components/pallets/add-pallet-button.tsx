"use client";

import { Plus, ScanLine } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { PalletLocationDefault } from "./pallet-form-dialog";
import { PalletFormDialog } from "./pallet-form-dialog";

export function AddPalletButton({
  companies,
  defaultLocation,
  label = "إضافة باليت",
  variant = "primary",
}: {
  companies: string[];
  defaultLocation?: PalletLocationDefault;
  label?: string;
  variant?: "primary" | "secondary" | "outline";
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [startWithScanner, setStartWithScanner] = useState(false);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant={variant}
          onClick={() => {
            setStartWithScanner(false);
            setOpen(true);
          }}
        >
          <Plus className="size-4" />
          {label}
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            setStartWithScanner(true);
            setOpen(true);
          }}
        >
          <ScanLine className="size-4" />
          مسح دواء
        </Button>
      </div>
      <PalletFormDialog
        open={open}
        onClose={() => {
          setOpen(false);
          setStartWithScanner(false);
        }}
        key={startWithScanner ? "scanner" : "manual"}
        companies={companies}
        defaultLocation={defaultLocation}
        startWithScanner={startWithScanner}
        onSaved={() => router.refresh()}
      />
    </>
  );
}
