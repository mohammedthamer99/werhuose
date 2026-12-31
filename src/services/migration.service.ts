import {
  parseLegacyBackup,
  type MigrationPreview,
  type ParsedBackup,
} from "@/lib/migration/legacy";
import { formatDbError, normalizeArabic } from "@/lib/utils";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import type { Json, TablesInsert } from "@/types/database.types";

export type ImportSectionReport = {
  inserted: number;
  skipped: number;
  failed: number;
  errors: string[];
};

export type MigrationImportReport = {
  companies: ImportSectionReport;
  pallets: ImportSectionReport;
  pieces: ImportSectionReport;
  activity: ImportSectionReport;
  warnings: string[];
  started_at: string;
  finished_at: string;
};

export type DatabaseBackup = {
  version: 2;
  source: "mustawadi";
  exported_at: string;
  companies: unknown[];
  pallets: unknown[];
  pieces: unknown[];
  activity_logs: unknown[];
  profiles: unknown[];
};

function emptySection(): ImportSectionReport {
  return { inserted: 0, skipped: 0, failed: 0, errors: [] };
}

function pushError(section: ImportSectionReport, message: string) {
  if (section.errors.length < 25) section.errors.push(message);
}

function chunk<T>(rows: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < rows.length; index += size) {
    chunks.push(rows.slice(index, index + size));
  }
  return chunks;
}

export function previewLegacyBackup(text: string): MigrationPreview {
  return parseLegacyBackup(text).preview;
}

export async function importLegacyBackup(
  text: string,
): Promise<MigrationImportReport> {
  const parsed: ParsedBackup = parseLegacyBackup(text);
  const admin = await createAdminClient({ audit: false });
  const startedAt = new Date().toISOString();

  const companies = emptySection();
  const pallets = emptySection();
  const pieces = emptySection();
  const activity = emptySection();

  // ---- Companies ----
  const companyIdByKey = new Map<string, string>();
  const existingCompanies = await fetchAllRows((from, to) =>
    admin
      .from("companies")
      .select("id, name")
      .order("name", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to),
  );

  for (const company of existingCompanies) {
    companyIdByKey.set(normalizeArabic(company.name), company.id);
  }

  for (const company of parsed.companies) {
    const existingId = companyIdByKey.get(company.key);
    if (existingId) {
      companies.skipped += 1;
      continue;
    }
    const { data, error } = await admin
      .from("companies")
      .insert({ name: company.name })
      .select("id")
      .single();
    if (error) {
      if (error.code === "23505") {
        const { data: again } = await admin
          .from("companies")
          .select("id")
          .ilike("name", company.name)
          .limit(1)
          .maybeSingle();
        if (again) {
          companyIdByKey.set(company.key, again.id);
          companies.skipped += 1;
          continue;
        }
      }
      companies.failed += 1;
      pushError(companies, `${company.name}: ${formatDbError(error)}`);
      continue;
    }
    companyIdByKey.set(company.key, data.id);
    companies.inserted += 1;
  }

  // ---- Pallets ----
  const existingPallets = await fetchAllRows((from, to) =>
    admin
      .from("pallets")
      .select("id, location_code, legacy_key")
      .order("location_code", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to),
  );
  const existingPalletKeys = new Set(
    existingPallets
      .map((row) => row.legacy_key)
      .filter((value): value is string => Boolean(value)),
  );
  const occupiedLocations = new Set(
    existingPallets.map((row) => row.location_code),
  );

  const palletRows: TablesInsert<"pallets">[] = [];
  for (const pallet of parsed.pallets) {
    if (existingPalletKeys.has(pallet.legacy_key)) {
      pallets.skipped += 1;
      continue;
    }
    if (occupiedLocations.has(pallet.location_code)) {
      pallets.failed += 1;
      pushError(
        pallets,
        `${pallet.location_code}: الموقع مشغول بسجل آخر، لم يتم استيراده`,
      );
      continue;
    }
    palletRows.push({
      row_code: pallet.row_code,
      position_number: pallet.position_number,
      level_number: pallet.level_number,
      company_id: pallet.company_key
        ? companyIdByKey.get(pallet.company_key) ?? null
        : null,
      item_name: pallet.item_name,
      batch_code: pallet.batch_code,
      quantity: pallet.quantity,
      status: pallet.status,
      expiry_date: pallet.expiry_date,
      legacy_key: pallet.legacy_key,
      metadata: pallet.metadata as Json,
    });
    occupiedLocations.add(pallet.location_code);
  }

  for (const rows of chunk(palletRows, 100)) {
    const { error } = await admin.from("pallets").insert(rows);
    if (!error) {
      pallets.inserted += rows.length;
      continue;
    }
    for (const row of rows) {
      const { error: rowError } = await admin.from("pallets").insert(row);
      if (!rowError) {
        pallets.inserted += 1;
      } else if (rowError.code === "23505") {
        pallets.skipped += 1;
      } else {
        pallets.failed += 1;
        pushError(
          pallets,
          `${row.row_code}-${row.position_number}-${row.level_number}: ${formatDbError(rowError)}`,
        );
      }
    }
  }

  // ---- Pieces ----
  const existingPieces = await fetchAllRows((from, to) =>
    admin
      .from("pieces")
      .select("id, legacy_key")
      .order("id", { ascending: true })
      .range(from, to),
  );
  const existingPieceKeys = new Set(
    existingPieces
      .map((row) => row.legacy_key)
      .filter((value): value is string => Boolean(value)),
  );

  const pieceRows: TablesInsert<"pieces">[] = [];
  for (const piece of parsed.pieces) {
    if (existingPieceKeys.has(piece.legacy_key)) {
      pieces.skipped += 1;
      continue;
    }
    pieceRows.push({
      company_id: piece.company_key
        ? companyIdByKey.get(piece.company_key) ?? null
        : null,
      item_name: piece.item_name,
      batch_code: piece.batch_code,
      quantity: piece.quantity,
      storage_location: piece.storage_location,
      expiry_date: piece.expiry_date,
      legacy_key: piece.legacy_key,
      metadata: piece.metadata as Json,
    });
  }

  for (const rows of chunk(pieceRows, 100)) {
    const { error } = await admin.from("pieces").insert(rows);
    if (!error) {
      pieces.inserted += rows.length;
      continue;
    }
    for (const row of rows) {
      const { error: rowError } = await admin.from("pieces").insert(row);
      if (!rowError) {
        pieces.inserted += 1;
      } else if (rowError.code === "23505") {
        pieces.skipped += 1;
      } else {
        pieces.failed += 1;
        pushError(pieces, `${row.item_name}: ${formatDbError(rowError)}`);
      }
    }
  }

  // ---- Activity log ----
  const existingLogs = await fetchAllRows((from, to) =>
    admin
      .from("activity_logs")
      .select("id, legacy_key")
      .not("legacy_key", "is", null)
      .order("id", { ascending: true })
      .range(from, to),
  );
  const existingLogKeys = new Set(
    existingLogs
      .map((row) => row.legacy_key)
      .filter((value): value is string => Boolean(value)),
  );

  const logRows: TablesInsert<"activity_logs">[] = [];
  for (const log of parsed.activity) {
    if (existingLogKeys.has(log.legacy_key)) {
      activity.skipped += 1;
      continue;
    }
    logRows.push({
      action_type: log.action_type,
      item_name: log.item_name,
      company_id: log.company_key
        ? companyIdByKey.get(log.company_key) ?? null
        : null,
      batch_code: log.batch_code,
      quantity: log.quantity,
      remaining_quantity: log.remaining_quantity,
      source_location: log.source_location,
      destination_location: log.destination_location,
      user_id: null,
      metadata: log.metadata as Json,
      legacy_key: log.legacy_key,
      ...(log.created_at ? { created_at: log.created_at } : {}),
    });
  }

  for (const rows of chunk(logRows, 100)) {
    const { error } = await admin.from("activity_logs").insert(rows);
    if (!error) {
      activity.inserted += rows.length;
      continue;
    }
    for (const row of rows) {
      const { error: rowError } = await admin.from("activity_logs").insert(row);
      if (!rowError) {
        activity.inserted += 1;
      } else if (rowError.code === "23505") {
        activity.skipped += 1;
      } else {
        activity.failed += 1;
        pushError(activity, formatDbError(rowError));
      }
    }
  }

  return {
    companies,
    pallets,
    pieces,
    activity,
    warnings: parsed.preview.warnings,
    started_at: startedAt,
    finished_at: new Date().toISOString(),
  };
}

export async function buildDatabaseBackup(): Promise<DatabaseBackup> {
  const admin = await createAdminClient();
  const [companies, pallets, pieces, activity, profiles] = await Promise.all([
    fetchAllRows((from, to) =>
      admin
        .from("companies")
        .select("*")
        .order("name", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    ),
    fetchAllRows((from, to) =>
      admin
        .from("pallets")
        .select("*")
        .order("row_code")
        .order("position_number")
        .order("level_number")
        .order("id")
        .range(from, to),
    ),
    fetchAllRows((from, to) =>
      admin
        .from("pieces")
        .select("*")
        .order("item_name")
        .order("id")
        .range(from, to),
    ),
    fetchAllRows((from, to) =>
      admin
        .from("activity_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to),
    ),
    fetchAllRows((from, to) =>
      admin
        .from("profiles")
        .select("id, full_name, role, created_at")
        .order("id", { ascending: true })
        .range(from, to),
    ),
  ]);

  return {
    version: 2,
    source: "mustawadi",
    exported_at: new Date().toISOString(),
    companies,
    pallets,
    pieces,
    activity_logs: activity,
    profiles,
  };
}
