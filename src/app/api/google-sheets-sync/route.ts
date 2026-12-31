import { google } from "googleapis";
import { getSessionUser } from "@/lib/auth";
import { isTrustedRequestOrigin } from "@/lib/auth/http";
import { hasAnyPermission } from "@/lib/permissions";
import { buildInventoryRows } from "@/services/reports.service";

const SCOPES = ["https://www.googleapis.com/auth/spreadsheets"];

// Status to color mapping
const statusColorMap: Record<string, { r: number; g: number; b: number }> = {
  normal: { r: 0, g: 1, b: 0 },
  hold: { r: 1, g: 0, b: 0 },
  ret: { r: 0, g: 0, b: 1 },
};

function getStatusColor(status: string): { r: number; g: number; b: number } {
  return statusColorMap[status] || { r: 0, g: 0, b: 0 };
}

// Color constants for levels (1-5)
const levelColors: Record<number, { r: number; g: number; b: number }> = {
  1: { r: 1, g: 1, b: 0 },   // Yellow
  2: { r: 0.5, g: 0, b: 1 },  // Purple
  3: { r: 0, g: 1, b: 0 },    // Green
  4: { r: 1, g: 0.75, b: 0.8 }, // Pink
  5: { r: 0, g: 0, b: 1 },    // Blue
};

// Type for color request using grid coordinates
type ColorRequest = {
  sheetId: number;
  startRowIndex: number;
  endRowIndex: number;
  startColumnIndex: number;
  endColumnIndex: number;
  color: { r: number; g: number; b: number };
};

export async function GET(request: Request) {
  if (!isTrustedRequestOrigin(request.headers)) {
    return new Response(
      JSON.stringify({ ok: false, message: "طلب غير موثوق" }),
      { status: 403, headers: { "Content-Type": "application/json" } },
    );
  }

  const user = await getSessionUser();
  if (!user) {
    return new Response(
      JSON.stringify({ ok: false, message: "يجب تسجيل الدخول" }),
      { status: 401, headers: { "Content-Type": "application/json" } },
    );
  }
  if (!hasAnyPermission(user, ["inventory.export", "reports.export"])) {
    return new Response(
      JSON.stringify({ ok: false, message: "ليس لديك صلاحية تصدير المخزون" }),
      { status: 403, headers: { "Content-Type": "application/json" } },
    );
  }

  try {
    // Build inventory rows (6 columns: material, batch, quantity, status, expiry, location)
    const rows = (await buildInventoryRows()).map((row) =>
      row.map((cell) => (cell === null || cell === undefined ? "" : String(cell))),
    );

    const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim();
    const privateKey = process.env.GOOGLE_PRIVATE_KEY?.trim();
    const spreadsheetId = process.env.GOOGLE_SHEET_ID?.trim();

    if (!email || !privateKey || !spreadsheetId) {
      return new Response(
        JSON.stringify({ ok: false, message: "Google Sheets config missing" }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }

    const auth = new google.auth.JWT({
      email,
      key: privateKey.replace(/\\n/g, "\n"),
      scopes: SCOPES,
    });

    const sheets = google.sheets({ version: "v4", auth });

    // Clear existing data
    await sheets.spreadsheets.values.clear({
      spreadsheetId,
      range: "A1:Z100000",
    });

    // Rows already include the header row at index 0; write them as-is so
    // the sheet never gets a duplicated header row.
    const values: string[][] = rows.map((row) => row.map((value) => String(value)));
    const colorRequests: ColorRequest[] = [];

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      const locationCode = row[5] || "";
      const status = row[3] || "";
      const levelInfo = locationCode.match(/^([A-K])-(\d{1,2})-(\d{1,2})$/);

      // Row 1 is the header, so data row i maps to 0-based sheet row index i.
      if (status) {
        colorRequests.push({
          sheetId: 0,  // Default first sheet
          startRowIndex: i,
          endRowIndex: i + 1,
          startColumnIndex: 3,   // Column D
          endColumnIndex: 4,
          color: getStatusColor(status),
        });
      }

      // Add color request for the location cell (column F, index 5) based on level
      if (levelInfo) {
        const level = parseInt(levelInfo[3], 10);
        if (level >= 1 && level <= 5 && levelColors[level]) {
          colorRequests.push({
            sheetId: 0,  // Default first sheet
            startRowIndex: i,
            endRowIndex: i + 1,
            startColumnIndex: 5,   // Column F (0-indexed: F=5)
            endColumnIndex: 6,     // One column only (F)
            color: levelColors[level],
          });
        }
      }
    }

    // Write values
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: "A1",
      valueInputOption: "RAW",
      requestBody: { values },
    });

    // Apply colors via batch update using grid coordinates
    if (colorRequests.length > 0) {
      const requests = colorRequests.map((req) => ({
        repeatCell: {
          range: {
            sheetId: req.sheetId,
            startRowIndex: req.startRowIndex,
            endRowIndex: req.endRowIndex,
            startColumnIndex: req.startColumnIndex,
            endColumnIndex: req.endColumnIndex,
          },
          cell: {
            userEnteredFormat: {
              backgroundColor: {
                red: req.color.r,
                green: req.color.g,
                blue: req.color.b,
              },
            },
          },
          fields: "userEnteredFormat.backgroundColor",
        },
      }));

      await sheets.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: { requests },
      });
    }

    const rowCount = Math.max(0, rows.length - 1);

    return new Response(
      JSON.stringify({
        ok: true,
        message: "تم التحديث التلقائي",
        rows: rowCount,
        url: `https://docs.google.com/spreadsheets/d/${spreadsheetId}`,
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }
    );
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    console.error("Google Sheets sync error:", err);
    return new Response(
      JSON.stringify({ ok: false, message: err.message ?? "خطأ غير معروف" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
}