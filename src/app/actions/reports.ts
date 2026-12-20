"use server";

import { getActionUser } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/permissions";
import type { ActionResult } from "@/types/domain";
import { pushInventoryToGoogleSheet } from "@/services/google-sheets.service";
import {
  buildActivityReport,
  buildCompaniesReport,
  buildExpiringReport,
  buildInventoryReport,
  buildPiecesReport,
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
  const allowed =
    kind === "activity"
      ? hasAnyPermission(user, ["activity_log.export", "reports.export"])
      : hasPermission(user, "reports.export");
  if (!allowed) {
    return { ok: false, message: "ليس لديك صلاحية تصدير هذا التقرير" };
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

export async function pushInventoryToSheetAction(): Promise<
  ActionResult<{ rows: number; url: string }>
> {
  const user = await getActionUser();
  if (!user) return { ok: false, message: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (!hasAnyPermission(user, ["inventory.export", "reports.export"])) {
    return { ok: false, message: "ليس لديك صلاحية سحب الكشف إلى Google Sheets" };
  }

  try {
    const result = await pushInventoryToGoogleSheet();
    return {
      ok: true,
      message: `تم سحب كشف المخزون إلى Google Sheets (${result.rows} صف)`,
      data: result,
    };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : "تعذر سحب الكشف إلى Google Sheets",
    };
  }
}
