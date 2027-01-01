import type { Json, PalletRow } from "../types/database.types.ts";

export type PalletItem = {
  item_name: string;
  batch_code: string | null;
  quantity: number | null;
  carton_packing: number | null;
  expiry_date: string | null;
  has_sticker: boolean;
};

type PalletItemSource = Pick<
  PalletRow,
  | "item_name"
  | "batch_code"
  | "quantity"
  | "carton_packing"
  | "expiry_date"
  | "has_sticker"
  | "metadata"
>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseStoredItems(pallet: PalletItemSource): PalletItem[] | null {
  const metadata = pallet.metadata;
  if (!isRecord(metadata)) return null;
  const raw = metadata.items;
  if (!Array.isArray(raw)) return null;

  const items: PalletItem[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const itemName =
      typeof entry.item_name === "string" ? entry.item_name.trim() : "";
    if (!itemName) continue;
    const batchCode =
      typeof entry.batch_code === "string" && entry.batch_code.trim()
        ? entry.batch_code.trim()
        : null;
    const quantity =
      typeof entry.quantity === "number" && Number.isFinite(entry.quantity)
        ? entry.quantity
        : null;
    const hasCartonKey = Object.prototype.hasOwnProperty.call(
      entry,
      "carton_packing",
    );
    const cartonPacking = hasCartonKey
      ? typeof entry.carton_packing === "number" &&
        Number.isFinite(entry.carton_packing)
        ? entry.carton_packing
        : null
      : pallet.carton_packing;
    const hasExpiryKey = Object.prototype.hasOwnProperty.call(
      entry,
      "expiry_date",
    );
    const expiryDate = hasExpiryKey
      ? typeof entry.expiry_date === "string" && entry.expiry_date
        ? entry.expiry_date
        : null
      : pallet.expiry_date;
    const hasStickerKey = Object.prototype.hasOwnProperty.call(
      entry,
      "has_sticker",
    );
    const hasSticker = hasStickerKey
      ? entry.has_sticker === true
      : pallet.has_sticker;
    items.push({
      item_name: itemName,
      batch_code: batchCode,
      quantity,
      carton_packing: cartonPacking,
      expiry_date: expiryDate,
      has_sticker: hasSticker,
    });
  }
  return items.length > 1 ? items : null;
}

export function getPalletItems(pallet: PalletItemSource): PalletItem[] {
  const stored = parseStoredItems(pallet);
  if (stored) return stored;
  return [
    {
      item_name: pallet.item_name,
      batch_code: pallet.batch_code,
      quantity: pallet.quantity,
      carton_packing: pallet.carton_packing,
      expiry_date: pallet.expiry_date,
      has_sticker: pallet.has_sticker,
    },
  ];
}

export function hasMultipleItems(pallet: PalletItemSource): boolean {
  return getPalletItems(pallet).length > 1;
}

export function derivePrimaryItem(items: PalletItem[]): PalletItem {
  const first = items[0] ?? {
    item_name: "",
    batch_code: null,
    quantity: null,
    carton_packing: null,
    expiry_date: null,
    has_sticker: false,
  };
  const quantities = items
    .map((item) => item.quantity)
    .filter((quantity): quantity is number => quantity !== null);
  const expiries = items
    .map((item) => item.expiry_date)
    .filter((date): date is string => Boolean(date))
    .sort();
  return {
    item_name: first.item_name,
    batch_code: first.batch_code,
    quantity:
      quantities.length > 0
        ? quantities.reduce((total, quantity) => total + quantity, 0)
        : null,
    carton_packing: first.carton_packing,
    expiry_date: expiries[0] ?? first.expiry_date ?? null,
    has_sticker:
      items.length > 0 ? items.every((item) => item.has_sticker) : false,
  };
}

export function buildPalletMetadata(
  metadata: Json,
  items: PalletItem[],
): Json {
  const base: Record<string, Json | undefined> = isRecord(metadata)
    ? { ...metadata }
    : {};
  if (items.length <= 1) {
    delete base.items;
    return base as Json;
  }
  base.items = items.map((item) => ({
    item_name: item.item_name,
    batch_code: item.batch_code,
    quantity: item.quantity,
    carton_packing: item.carton_packing,
    expiry_date: item.expiry_date,
    has_sticker: item.has_sticker,
  }));
  return base as Json;
}

export function palletItemsTitle(pallet: PalletItemSource): string {
  const items = getPalletItems(pallet);
  if (items.length <= 1) return items[0]?.item_name ?? "";
  return `${items[0]!.item_name} +${items.length - 1}`;
}

export function palletItemsNames(pallet: PalletItemSource): string {
  return getPalletItems(pallet)
    .map((item) => item.item_name)
    .join(" + ");
}

export function prefillPrimaryFromItems(
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const items = Array.isArray(raw.items) ? raw.items : null;
  if (!items || items.length === 0) return raw;
  const first = isRecord(items[0]) ? items[0] : null;
  if (!first) return raw;
  return {
    ...raw,
    item_name: first.item_name ?? raw.item_name,
    batch_code:
      first.batch_code === undefined ? raw.batch_code : first.batch_code,
    quantity: first.quantity === undefined ? raw.quantity : first.quantity,
  };
}
