import { hasPermission } from "@/lib/permissions";
import type {
  Paginated,
  Pallet,
  Piece,
  SessionUser,
} from "@/types/domain";
import { listPallets } from "./pallets.service";
import { listPieces } from "./pieces.service";

export type GlobalSearchResults = {
  q: string;
  pallets: Paginated<Pallet> | null;
  pieces: Paginated<Piece> | null;
};

export async function globalSearch(
  query: string,
  user: SessionUser,
): Promise<GlobalSearchResults> {
  const q = query.trim().slice(0, 100);
  const canInventory = hasPermission(user, "inventory.view");
  const canPieces = hasPermission(user, "materials.view");

  const [pallets, pieces] = await Promise.all([
    q && canInventory
      ? listPallets({ q, pageSize: 8 })
      : Promise.resolve(null),
    q && canPieces ? listPieces({ q, pageSize: 8 }) : Promise.resolve(null),
  ]);

  return { q, pallets, pieces };
}
