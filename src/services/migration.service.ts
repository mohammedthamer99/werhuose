import { warehouseData } from "@/lib/api/warehouse";
import {
  parseLegacyBackup,
  type MigrationPreview,
} from "@/lib/migration/legacy";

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

export function previewLegacyBackup(text: string): MigrationPreview {
  return parseLegacyBackup(text).preview;
}

export async function importLegacyBackup(
  text: string,
): Promise<MigrationImportReport> {
  const parsed = parseLegacyBackup(text);

  return warehouseData<MigrationImportReport>("/api/admin/backup/import/", {
    method: "POST",
    body: {
      companies: parsed.companies,
      pallets: parsed.pallets,
      pieces: parsed.pieces,
      activity: parsed.activity,
      warnings: parsed.preview.warnings,
    },
  });
}

export async function buildDatabaseBackup(): Promise<DatabaseBackup> {
  return warehouseData<DatabaseBackup>("/api/admin/backup/");
}
