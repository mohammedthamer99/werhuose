import { Badge, type BadgeTone } from "@/components/ui/badge";
import { STATUS_LABELS } from "@/types/domain";
import type { PalletStatus } from "@/types/database.types";

const tones: Record<PalletStatus, BadgeTone> = {
  normal: "success",
  hold: "warn",
  ret: "purple",
};

export function StatusBadge({ status }: { status: PalletStatus }) {
  return <Badge tone={tones[status] ?? "neutral"}>{STATUS_LABELS[status]}</Badge>;
}
