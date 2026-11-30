import { buildQuery, warehouseData } from "@/lib/api/warehouse";
import { PAGE_SIZE } from "@/lib/constants";
import type { Paginated, PalletStatus, Piece } from "@/types/domain";

export type PieceFilters = {
  q?: string;
  companyId?: string | "all";
  page?: number;
  pageSize?: number;
};

export async function listPieces(
  filters: PieceFilters = {},
): Promise<Paginated<Piece>> {
  const query = buildQuery({
    q: filters.q?.trim() || undefined,
    company:
      filters.companyId && filters.companyId !== "all"
        ? filters.companyId
        : undefined,
    page: filters.page ?? 1,
    page_size: filters.pageSize ?? PAGE_SIZE,
  });

  return warehouseData<Paginated<Piece>>(`/api/pieces/${query}`);
}

export async function listAllPieces(): Promise<Piece[]> {
  return warehouseData<Piece[]>("/api/pieces/all/");
}

export async function getExpiringPieces(limit = 5): Promise<Piece[]> {
  return warehouseData<Piece[]>(
    `/api/pieces/expiring/${buildQuery({ limit })}`,
  );
}

export type PalletMatch = {
  id: string;
  location_code: string;
  company_id: string | null;
  item_name: string;
  batch_code: string | null;
  quantity: number | null;
  status: PalletStatus;
};

export async function findPalletMatches(input: {
  itemName: string;
  batchCode?: string | null;
  companyName?: string | null;
}): Promise<PalletMatch[]> {
  const query = buildQuery({
    item: input.itemName?.trim() || undefined,
    batch: input.batchCode?.trim() || undefined,
    company: input.companyName?.trim() || undefined,
  });

  return warehouseData<PalletMatch[]>(`/api/pallets/matches/${query}`);
}
