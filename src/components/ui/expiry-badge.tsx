import { Badge, type BadgeTone } from "@/components/ui/badge";
import { getExpiryState } from "@/lib/utils";

const toneMap: Record<string, BadgeTone> = {
  none: "neutral",
  ok: "success",
  soon: "warn",
  warning: "warn",
  danger: "danger",
  expired: "danger",
};

export function ExpiryBadge({ expiry }: { expiry: string | null }) {
  if (!expiry) {
    return <span className="text-xs text-muted">—</span>;
  }
  const state = getExpiryState(expiry);
  return <Badge tone={toneMap[state.tone] ?? "neutral"}>{state.label}</Badge>;
}
