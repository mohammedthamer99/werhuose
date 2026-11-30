"use server";

import { getActionUser } from "@/lib/auth";
import type { ActionResult } from "@/types/domain";
import {
  buildActivityReport,
  buildCompaniesReport,
  buildExpiringReport,
  buildInventoryReport,
  buildPiecesReport,
  fetchInventoryExcel,
  type ExcelFile,
  type ReportFile,
} from "@/services/reports.service";

export type ReportKind =
  | "inventory"
  | "pieces"
  | "activity"
  | "companies"
  | "expiring";

export async function exportReportAction(
  kind: ReportKind,
): Promise<ActionResult<ReportFile>> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (user.role !== "admin") {
    return { ok: false, message: "التقارير متاحة للمدير فقط" };
  }

  try {
    switch (kind) {
      case "inventory":
        return { ok: true, data: await buildInventoryReport() };
      case "pieces":
        return { ok: true, data: await buildPiecesReport() };
      case "activity":
        return { ok: true, data: await buildActivityReport() };
      case "companies":
        return { ok: true, data: await buildCompaniesReport() };
      case "expiring":
        return { ok: true, data: await buildExpiringReport() };
      default:
        return { ok: false, message: "نوع التقرير غير معروف" };
    }
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error ? error.message : "تعذر إنشاء التقرير",
    };
  }
}

export async function exportInventoryExcelAction(): Promise<
  ActionResult<ExcelFile>
> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (user.role !== "admin") {
    return { ok: false, message: "هذا الإجراء متاح للمدير فقط" };
  }

  try {
    return { ok: true, data: await fetchInventoryExcel() };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : "تعذر إنشاء ملف Excel",
    };
  }
}
