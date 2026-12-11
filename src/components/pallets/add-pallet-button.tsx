"use client";

import { Plus } from "lucide-react";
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

  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)}>
        <Plus className="size-4" />
        {label}
      </Button>
      <PalletFormDialog
        key={open ? "open" : "closed"}
        open={open}
        onClose={() => setOpen(false)}
        companies={companies}
        defaultLocation={defaultLocation}
        onSaved={() => router.refresh()}
      />
    </>
  );
}
