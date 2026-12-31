import { getPalletItems } from "@/lib/pallet-items";
import { createAdminClient } from "@/lib/supabase/admin";
import { ACTION_LABELS, STATUS_LABELS } from "@/types/domain";
import { formatDate, formatDateTime, toCsv } from "@/lib/utils";
import { listAllActivityForExport } from "./activity-log.service";
import {
  companyNamesById,
  listCompaniesWithUsage,
} from "./companies.service";
import { listAllPallets } from "./pallets.service";
import { listAllPieces } from "./pieces.service";

export type ReportFile = {
  filename: string;
  csv: string;
};

export type ReportRow = (string | number | null)[];

function todayStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function buildInventoryRows(): Promise<ReportRow[]> {
  const admin = await createAdminClient();
  const pallets = await listAllPallets(admin, null);
  return [
    [
      "اسم المادة",
      "الباج نمر",
      "الكمية",
      "الحالة",
      "تاريخ الانتهاء",
      "مكان التخزين",
      "تعبئة الكرتون",
      "الستيكر",
    ],
    ...pallets.flatMap((pallet) =>
      getPalletItems(pallet).map((item) => [
        item.item_name,
        item.batch_code ?? "",
        item.quantity ?? "",
        STATUS_LABELS[pallet.status] ?? pallet.status,
        item.expiry_date ?? "",
        pallet.location_code,
        item.carton_packing ?? "",
        item.has_sticker ? "مع ستيكر" : "بدون ستيكر",
      ]),
    ),
  ];
}

export async function buildInventoryReport(): Promise<ReportFile> {
  const rows = await buildInventoryRows();
  return {
    filename: `inventory-${todayStamp()}.csv`,
    csv: toCsv(rows),
  };
}

export async function buildPiecesReport(): Promise<ReportFile> {
  const admin = await createAdminClient();
  const pieces = await listAllPieces(admin);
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
  const admin = await createAdminClient();
  const logs = await listAllActivityForExport({}, admin);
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
  const admin = await createAdminClient();
  const companies = await listCompaniesWithUsage(admin);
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
  const admin = await createAdminClient();
  const namesPromise = companyNamesById(admin);
  const [pallets, pieces] = await Promise.all([
    listAllPallets(admin, namesPromise),
    listAllPieces(admin, namesPromise),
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
    for (const item of getPalletItems(pallet)) {
      if (!item.expiry_date || item.expiry_date > limitISO) continue;
      rows.push([
        "باليت",
        pallet.location_code,
        pallet.company_name ?? "",
        item.item_name,
        item.batch_code ?? "",
        item.quantity ?? "",
        STATUS_LABELS[pallet.status] ?? pallet.status,
        formatDate(item.expiry_date),
      ]);
    }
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
