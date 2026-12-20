import { revalidatePath } from "next/cache";

const WAREHOUSE_PATHS = [
  "/dashboard",
  "/inventory",
  "/pallets",
  "/warehouse-map",
  "/activity-log",
  "/reports",
];

export function revalidateWarehouse() {
  for (const path of WAREHOUSE_PATHS) {
    revalidatePath(path);
  }
}

export function revalidatePieces() {
  revalidatePath("/pieces");
  revalidatePath("/dashboard");
  revalidatePath("/activity-log");
  revalidatePath("/reports");
}

export function revalidateCompanies() {
  revalidatePath("/companies");
  revalidateWarehouse();
}

export function revalidateUsers() {
  revalidatePath("/settings");
}

export function revalidateAccounts() {
  revalidatePath("/accounts");
  revalidatePath("/activity-log");
  revalidatePath("/dashboard");
  revalidatePath("/settings");
}

export function revalidateStickers() {
  revalidatePath("/stickers");
  revalidatePath("/dashboard");
}
