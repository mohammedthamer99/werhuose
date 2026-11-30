"use server";

import { google } from "googleapis";
import { buildInventoryRows } from "@/services/reports.service";

const SCOPES = ["https://www.googleapis.com/auth/spreadsheets"];

export async function GET() {
  try {
    // Build inventory rows (5 columns: material, batch, quantity, status, expiry)
    const rows = (await buildInventoryRows()).map((row) =>
      row.map((cell) => (cell === null || cell === undefined ? "" : cell)),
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

    // Update with new data
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: "A1",
      valueInputOption: "RAW",
      requestBody: { values: [["اسم المادة", "الباج نمر", "الكمية", "الحالة", "تاريخ الانتهاء"], ...rows] },
    });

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
    console.error("Google Sheets sync error:", error);
    return new Response(
      JSON.stringify({ ok: false, message: error.message ?? "خطأ غير معروف" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
}