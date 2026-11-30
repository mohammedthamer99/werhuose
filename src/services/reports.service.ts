import { ACTION_LABELS, STATUS_LABELS } from "@/types/domain";
import { warehouseFile, type DownloadedFile } from "@/lib/api/warehouse";
import { formatDate, formatDateTime, toCsv } from "@/lib/utils";
import { listAllActivityForExport } from "./activity-log.service";
import { listCompaniesWithUsage } from "./companies.service";
import { listAllPallets } from "./pallets.service";
import { listAllPieces } from "./pieces.service";

export type ReportFile = {
  filename: string;
  csv: string;
};

export type ExcelFile = DownloadedFile;

export async function fetchInventoryExcel(): Promise<ExcelFile> {
  return warehouseFile("/api/reports/inventory/excel/");
}

function todayStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function buildInventoryReport(): Promise<ReportFile> {
  const pallets = await listAllPallets();
  const rows: (string | number | null)[][] = [
    [
      "الموقع",
      "الصف",
      "الموقع رقم",
      "الدور",
      "الشركة",
      "المادة",
      "الكود",
      "الكمية",
      "الحالة",
      "تاريخ الانتهاء",
      "آخر تحديث",
    ],
    ...pallets.map((pallet) => [
      pallet.location_code,
      pallet.row_code,
      pallet.position_number,
      pallet.level_number,
      pallet.company_name ?? "",
      pallet.item_name,
      pallet.batch_code ?? "",
      pallet.quantity ?? "",
      STATUS_LABELS[pallet.status] ?? pallet.status,
      pallet.expiry_date ?? "",
      formatDateTime(pallet.updated_at),
    ]),
  ];

  return {
    filename: `inventory-${todayStamp()}.csv`,
    csv: toCsv(rows),
  };
}

export async function buildPiecesReport(): Promise<ReportFile> {
  const pieces = await listAllPieces();
  const rows: (string | number | null)[][] = [
    [
      "الشركة",
      "المادة",
      "الكود",
      "الكمية",
      "مكان التخزين",
      "تاريخ الانتهاء",
      "آخر تحديث",
    ],
    ...pieces.map((piece) => [
      piece.company_name ?? "",
      piece.item_name,
      piece.batch_code ?? "",
      piece.quantity ?? "",
      piece.storage_location ?? "",
      piece.expiry_date ?? "",
      formatDateTime(piece.updated_at),
    ]),
  ];

  return {
    filename: `pieces-${todayStamp()}.csv`,
    csv: toCsv(rows),
  };
}

export async function buildActivityReport(): Promise<ReportFile> {
  const logs = await listAllActivityForExport();
  const rows: (string | number | null)[][] = [
    [
      "التاريخ",
      "العملية",
      "المادة",
      "الشركة",
      "الكود",
      "الكمية",
      "المتبقي",
      "من موقع",
      "إلى موقع",
      "المستخدم",
    ],
    ...logs.map((log) => [
      formatDateTime(log.created_at),
      ACTION_LABELS[log.action_type] ?? log.action_type,
      log.item_name ?? "",
      log.company_name ?? "",
      log.batch_code ?? "",
      log.quantity ?? "",
      log.remaining_quantity ?? "",
      log.source_location ?? "",
      log.destination_location ?? "",
      log.user_name ?? "نظام/ترحيل",
    ]),
  ];

  return {
    filename: `activity-log-${todayStamp()}.csv`,
    csv: toCsv(rows),
  };
}

export async function buildCompaniesReport(): Promise<ReportFile> {
  const companies = await listCompaniesWithUsage();
  const rows: (string | number | null)[][] = [
    ["الشركة", "عدد الباليتات", "عدد القطع", "إجمالي السجلات", "إجمالي الكمية"],
    ...companies.map((company) => [
      company.name,
      company.pallets_count,
      company.pieces_count,
      company.materials_count,
      company.total_quantity,
    ]),
  ];

  return {
    filename: `companies-${todayStamp()}.csv`,
    csv: toCsv(rows),
  };
}

export async function buildExpiringReport(): Promise<ReportFile> {
  const [pallets, pieces] = await Promise.all([
    listAllPallets(),
    listAllPieces(),
  ]);
  const limit = new Date();
  limit.setDate(limit.getDate() + 30);
  const limitISO = limit.toISOString().slice(0, 10);

  const rows: (string | number | null)[][] = [
    [
      "النوع",
      "الموقع / المكان",
      "الشركة",
      "المادة",
      "الكود",
      "الكمية",
      "الحالة",
      "تاريخ الانتهاء",
    ],
  ];

  for (const pallet of pallets) {
    if (!pallet.expiry_date || pallet.expiry_date > limitISO) continue;
    rows.push([
      "باليت",
      pallet.location_code,
      pallet.company_name ?? "",
      pallet.item_name,
      pallet.batch_code ?? "",
      pallet.quantity ?? "",
      STATUS_LABELS[pallet.status] ?? pallet.status,
      formatDate(pallet.expiry_date),
    ]);
  }

  for (const piece of pieces) {
    if (!piece.expiry_date || piece.expiry_date > limitISO) continue;
    rows.push([
      "قطعة",
      piece.storage_location ?? "",
      piece.company_name ?? "",
      piece.item_name,
      piece.batch_code ?? "",
      piece.quantity ?? "",
      "",
      formatDate(piece.expiry_date),
    ]);
  }

  rows.sort((a, b) => String(a[7]).localeCompare(String(b[7])));

  return {
    filename: `expiring-${todayStamp()}.csv`,
    csv: toCsv(rows),
  };
}
