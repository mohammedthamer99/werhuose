import { google } from "googleapis";
import { buildInventoryRows } from "./reports.service";

const SCOPES = ["https://www.googleapis.com/auth/spreadsheets"];

export type GoogleSheetsConfig = {
  email: string;
  privateKey: string;
  spreadsheetId: string;
  tab: string | null;
};

export function getGoogleSheetsConfig(): GoogleSheetsConfig | null {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim();
  const privateKey = process.env.GOOGLE_PRIVATE_KEY?.trim();
  const spreadsheetId = process.env.GOOGLE_SHEET_ID?.trim();

  if (!email || !privateKey || !spreadsheetId) return null;

  return {
    email,
    privateKey: privateKey.replace(/\\n/g, "\n"),
    spreadsheetId,
    tab: process.env.GOOGLE_SHEET_TAB?.trim() || null,
  };
}

export function isGoogleSheetsConfigured(): boolean {
  return getGoogleSheetsConfig() !== null;
}

export async function pushInventoryToGoogleSheet(): Promise<{
  rows: number;
  url: string;
}> {
  const config = getGoogleSheetsConfig();
  if (!config) {
    throw new Error(
      "إعدادات Google Sheets غير مكتملة. أضف GOOGLE_SERVICE_ACCOUNT_EMAIL و GOOGLE_PRIVATE_KEY و GOOGLE_SHEET_ID إلى متغيرات البيئة.",
    );
  }

  const values = (await buildInventoryRows()).map((row) =>
    row.map((cell) => (cell === null || cell === undefined ? "" : cell)),
  );

  const auth = new google.auth.JWT({
    email: config.email,
    key: config.privateKey,
    scopes: SCOPES,
  });

  const sheets = google.sheets({ version: "v4", auth });

  await sheets.spreadsheets.values.clear({
    spreadsheetId: config.spreadsheetId,
    range: "A1:Z100000",
  });

  await sheets.spreadsheets.values.update({
    spreadsheetId: config.spreadsheetId,
    range: "A1",
    valueInputOption: "RAW",
    requestBody: { values },
  });

  return {
    rows: Math.max(0, values.length - 1),
    url: `https://docs.google.com/spreadsheets/d/${config.spreadsheetId}`,
  };
}
