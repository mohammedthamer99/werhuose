import { Tag } from "lucide-react";
import { Badge } from "@/components/ui/badge";

export function StickerBadge() {
  return (
    <Badge tone="purple">
      <Tag className="size-3" />
      ستيكر
    </Badge>
  );
}
