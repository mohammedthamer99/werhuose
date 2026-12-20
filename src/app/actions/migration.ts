"use server";

import { getActionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import type { MigrationPreview } from "@/lib/migration/legacy";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  buildDatabaseBackup,
  importLegacyBackup,
  previewLegacyBackup,
  type DatabaseBackup,
  type MigrationImportReport,
} from "@/services/migration.service";
import type { ActionResult, SessionUser } from "@/types/domain";

const MAX_FILE_SIZE = 15 * 1024 * 1024;

async function requireSettingsEditor(): Promise<
  { user: SessionUser } | { error: string }
> {
  const user = await getActionUser();
  if (!user) return { error: "انتهت الجلسة، أعد تسجيل الدخول" } as const;
  if (!hasPermission(user, "settings.edit")) {
    return { error: "ليس لديك صلاحية تعديل الإعدادات" } as const;
  }
  return { user } as const;
}

export async function previewMigrationAction(
  text: string,
): Promise<ActionResult<MigrationPreview>> {
  const auth = await requireSettingsEditor();
  if ("error" in auth) return { ok: false, message: auth.error };
  if (!text.trim()) return { ok: false, message: "الملف فارغ" };
  if (text.length > MAX_FILE_SIZE) {
    return { ok: false, message: "حجم الملف أكبر من الحد المسموح (15MB)" };
  }

  try {
    return { ok: true, data: previewLegacyBackup(text) };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error ? error.message : "تعذر قراءة النسخة الاحتياطية",
    };
  }
}

export async function importMigrationAction(
  text: string,
): Promise<ActionResult<MigrationImportReport>> {
  const auth = await requireSettingsEditor();
  if ("error" in auth) return { ok: false, message: auth.error };
  if (!text.trim()) return { ok: false, message: "الملف فارغ" };
  if (text.length > MAX_FILE_SIZE) {
    return { ok: false, message: "حجم الملف أكبر من الحد المسموح (15MB)" };
  }
  if (!isSupabaseConfigured()) {
    return { ok: false, message: "إعدادات Supabase غير مكتملة" };
  }

  try {
    const report = await importLegacyBackup(text);
    return { ok: true, message: "تم تنفيذ الاستيراد", data: report };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error ? error.message : "تعذر تنفيذ الاستيراد",
    };
  }
}

export async function exportBackupAction(): Promise<
  ActionResult<{ filename: string; backup: DatabaseBackup }>
> {
  const auth = await requireSettingsEditor();
  if ("error" in auth) return { ok: false, message: auth.error };

  try {
    const backup = await buildDatabaseBackup();
    return {
      ok: true,
      data: {
        filename: `mustawadi-backup-${new Date().toISOString().slice(0, 10)}.json`,
        backup,
      },
    };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error ? error.message : "تعذر إنشاء النسخة الاحتياطية",
    };
  }
}
