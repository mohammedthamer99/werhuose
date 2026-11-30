import { buildQuery, warehouseData } from "@/lib/api/warehouse";
import { PAGE_SIZE } from "@/lib/constants";
import type { Paginated, Pallet, PalletStatus } from "@/types/domain";

export type PalletSort =
  | "location_asc"
  | "location_desc"
  | "expiry_asc"
  | "expiry_desc"
  | "updated_desc"
  | "item_asc";

export type ExpiryFilter = "all" | "expired" | "soon30" | "soon7" | "none";

export type PalletFilters = {
  q?: string;
  status?: PalletStatus | "all";
  companyId?: string | "all";
  expiry?: ExpiryFilter;
  sort?: PalletSort;
  page?: number;
  pageSize?: number;
};

export async function listPallets(
  filters: PalletFilters = {},
): Promise<Paginated<Pallet>> {
  const query = buildQuery({
    q: filters.q?.trim() || undefined,
    status: filters.status && filters.status !== "all" ? filters.status : undefined,
    company:
      filters.companyId && filters.companyId !== "all"
        ? filters.companyId
        : undefined,
    expiry: filters.expiry && filters.expiry !== "all" ? filters.expiry : undefined,
    sort: filters.sort,
    page: filters.page ?? 1,
    page_size: filters.pageSize ?? PAGE_SIZE,
  });

  return warehouseData<Paginated<Pallet>>(`/api/pallets/${query}`);
}

export async function listAllPallets(): Promise<Pallet[]> {
  return warehouseData<Pallet[]>("/api/pallets/all/");
}

export async function getPalletByLocation(
  location: string,
): Promise<Pallet | null> {
  return warehouseData<Pallet | null>(
    `/api/pallets/by-location/${encodeURIComponent(location)}/`,
  );
}

export async function getExpiringPallets(limit = 8): Promise<Pallet[]> {
  return warehouseData<Pallet[]>(
    `/api/pallets/expiring/${buildQuery({ limit })}`,
  );
}

export type PalletIndexRow = {
  id: string;
  location_code: string;
  company_id: string | null;
  item_name: string;
  batch_code: string | null;
  quantity: number | null;
  status: PalletStatus;
};

export async function getPalletIndexForWarnings(): Promise<PalletIndexRow[]> {
  return warehouseData<PalletIndexRow[]>("/api/pallets/index/");
}
