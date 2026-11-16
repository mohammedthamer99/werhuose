import { parseLocation } from "@/lib/locations";
import { normalizeArabic } from "@/lib/utils";
import type { PalletStatus } from "@/types/database.types";

const MAX_RECORDS = 20_000;

export type MigrationScope = "company" | "pallet" | "piece" | "activity";

export type MigrationIssue = {
  scope: MigrationScope;
  key: string;
  message: string;
};

export type PreparedCompany = {
  key: string;
  name: string;
};

export type PreparedPallet = {
  legacy_key: string;
  location_code: string;
  row_code: string;
  position_number: number;
  level_number: number;
  company_key: string | null;
  company_name: string | null;
  item_name: string;
  batch_code: string | null;
  quantity: number | null;
  status: PalletStatus;
  expiry_date: string | null;
  metadata: Record<string, unknown>;
};

export type PreparedPiece = {
  legacy_key: string;
  company_key: string | null;
  company_name: string | null;
  item_name: string;
  batch_code: string | null;
  quantity: number | null;
  storage_location: string | null;
  expiry_date: string | null;
  metadata: Record<string, unknown>;
};

export type PreparedActivity = {
  legacy_key: string;
  action_type: string;
  item_name: string | null;
  company_key: string | null;
  company_name: string | null;
  batch_code: string | null;
  quantity: number | null;
  remaining_quantity: number | null;
  source_location: string | null;
  destination_location: string | null;
  metadata: Record<string, unknown>;
  created_at: string | null;
};

export type MigrationPreview = {
  counts: {
    pallets: number;
    pieces: number;
    companies: number;
    activity: number;
    invalid: number;
  };
  backup_created_at: string | null;
  version: number | null;
  errors: MigrationIssue[];
  warnings: string[];
  company_names: string[];
};

export type ParsedBackup = {
  preview: MigrationPreview;
  companies: PreparedCompany[];
  pallets: PreparedPallet[];
  pieces: PreparedPiece[];
  activity: PreparedActivity[];
};

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function parseQuantity(value: unknown): {
  quantity: number | null;
  warning: string | null;
} {
  const text = asText(value);
  if (!text) return { quantity: null, warning: null };
  const number = Number(text.replace(/,/g, "."));
  if (!Number.isFinite(number)) {
    return {
      quantity: null,
      warning: `كمية غير رقمية «${text}» تم حفظها في البيانات الوصفية دون كسر السجل`,
    };
  }
  if (number < 0) {
    return {
      quantity: null,
      warning: `كمية سالبة «${text}» تم تجاهلها`,
    };
  }
  if (number > 1_000_000_000) {
    return { quantity: null, warning: `كمية كبيرة جداً «${text}» تم تجاهلها` };
  }
  return { quantity: number, warning: null };
}

function parseExpiry(value: unknown): {
  expiry: string | null;
  warning: string | null;
} {
  const text = asText(value);
  if (!text) return { expiry: null, warning: null };
  const candidate = text.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(candidate)) {
    return {
      expiry: null,
      warning: `تاريخ انتهاء غير صحيح «${text}» تم تجاوزه`,
    };
  }
  const date = new Date(`${candidate}T00:00:00Z`);
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== candidate
  ) {
    return {
      expiry: null,
      warning: `تاريخ انتهاء غير صحيح «${text}» تم تجاوزه`,
    };
  }
  return { expiry: candidate, warning: null };
}

function parseStatus(value: unknown): {
  status: PalletStatus;
  warning: string | null;
} {
  const text = asText(value).toLowerCase();
  if (!text || text === "normal" || text === "عادي") {
    return { status: "normal", warning: null };
  }
  if (text === "hold") return { status: "hold", warning: null };
  if (text === "ret") return { status: "ret", warning: null };
  return {
    status: "normal",
    warning: `حالة غير معروفة «${text}» تم تحويلها إلى «عادي»`,
  };
}

function companyKeyOf(name: string): string | null {
  const normalized = normalizeArabic(name);
  return normalized || null;
}

function hash(value: string): string {
  let result = 5381;
  for (let index = 0; index < value.length; index += 1) {
    result = (result * 33) ^ value.charCodeAt(index);
  }
  return (result >>> 0).toString(36);
}

function mapAction(raw: string): string | null {
  const action = raw.trim().toLowerCase();
  if (["in", "out", "edit", "wd", "mv"].includes(action)) return action;
  return null;
}

export function parseLegacyBackup(text: string): ParsedBackup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("الملف ليس ملف JSON صالحاً");
  }

  if (!isRecord(parsed)) {
    throw new Error("بنية ملف النسخة الاحتياطية غير صحيحة");
  }

  const items = isRecord(parsed.items) ? parsed.items : {};
  const pieces = isRecord(parsed.pcs) ? parsed.pcs : {};
  const rawCompanies = Array.isArray(parsed.cos) ? parsed.cos : [];
  const rawLogs = Array.isArray(parsed.log) ? parsed.log : [];

  const itemEntries = Object.entries(items);
  const pieceEntries = Object.entries(pieces);
  const logEntries = rawLogs.map((entry, index) => ({ entry, index }));

  const totalRecords =
    itemEntries.length + pieceEntries.length + rawCompanies.length + logEntries.length;

  if (totalRecords > MAX_RECORDS) {
    throw new Error(
      `حجم النسخة كبير جداً (${totalRecords} سجل). الحد الأقصى ${MAX_RECORDS} سجل لكل عملية استيراد.`,
    );
  }

  const errors: MigrationIssue[] = [];
  const warnings: string[] = [];
  const warningCounters = new Map<string, number>();
  const companies = new Map<string, PreparedCompany>();
  const preparedPallets: PreparedPallet[] = [];
  const preparedPieces: PreparedPiece[] = [];
  const preparedActivity: PreparedActivity[] = [];
  let invalid = 0;

  const addError = (issue: MigrationIssue) => {
    invalid += 1;
    if (errors.length < 60) errors.push(issue);
  };

  const addWarning = (message: string) => {
    if (!message) return;
    warningCounters.set(message, (warningCounters.get(message) ?? 0) + 1);
  };

  const addCompany = (name: string): string | null => {
    const clean = name.trim();
    const key = companyKeyOf(clean);
    if (!clean || !key) return null;
    if (!companies.has(key)) {
      companies.set(key, { key, name: clean });
    }
    return key;
  };

  // Companies list
  for (const entry of rawCompanies) {
    if (typeof entry !== "string") {
      addError({
        scope: "company",
        key: "-",
        message: "اسم شركة غير نصي تم تجاوزه",
      });
      continue;
    }
    addCompany(entry);
  }

  // Pallets (object keyed by location code)
  for (const [locationCode, raw] of itemEntries) {
    const location = parseLocation(locationCode);
    if (!location) {
      addError({
        scope: "pallet",
        key: locationCode,
        message: "كود موقع غير صالح (الصيغة المطلوبة: A-01-01)",
      });
      continue;
    }
    if (!isRecord(raw)) {
      addError({
        scope: "pallet",
        key: locationCode,
        message: "بيانات الباليت غير صحيحة",
      });
      continue;
    }

    const itemName = asText(raw.item);
    if (!itemName) {
      addError({
        scope: "pallet",
        key: locationCode,
        message: "اسم المادة مفقود",
      });
      continue;
    }

    const companyName = asText(raw.company);
    const companyKey = addCompany(companyName);
    const quantityResult = parseQuantity(raw.qty);
    if (quantityResult.warning) addWarning(quantityResult.warning);
    const expiryResult = parseExpiry(raw.exp);
    if (expiryResult.warning) addWarning(expiryResult.warning);
    const statusResult = parseStatus(raw.st);
    if (statusResult.warning) addWarning(statusResult.warning);

    preparedPallets.push({
      legacy_key: `legacy:pallet:${location.code}`,
      location_code: location.code,
      row_code: location.row,
      position_number: location.position,
      level_number: location.level,
      company_key: companyKey,
      company_name: companyName || null,
      item_name: itemName,
      batch_code: asText(raw.code) || null,
      quantity: quantityResult.quantity,
      status: statusResult.status,
      expiry_date: expiryResult.expiry,
      metadata: {
        migration: "legacy-backup",
        legacy_quantity: asText(raw.qty) || null,
        legacy_status: asText(raw.st) || null,
      },
    });
  }

  // Pieces (object keyed by piece id)
  for (const [pieceId, raw] of pieceEntries) {
    if (!isRecord(raw)) {
      addError({
        scope: "piece",
        key: pieceId,
        message: "بيانات القطعة غير صحيحة",
      });
      continue;
    }
    const itemName = asText(raw.item);
    if (!itemName) {
      addError({
        scope: "piece",
        key: pieceId,
        message: "اسم المادة مفقود",
      });
      continue;
    }

    const companyName = asText(raw.company);
    const companyKey = addCompany(companyName);
    const quantityResult = parseQuantity(raw.qty);
    if (quantityResult.warning) addWarning(quantityResult.warning);
    const expiryResult = parseExpiry(raw.exp);
    if (expiryResult.warning) addWarning(expiryResult.warning);

    preparedPieces.push({
      legacy_key: `legacy:piece:${pieceId}`,
      company_key: companyKey,
      company_name: companyName || null,
      item_name: itemName,
      batch_code: asText(raw.code) || null,
      quantity: quantityResult.quantity,
      storage_location: asText(raw.place) || null,
      expiry_date: expiryResult.expiry,
      metadata: {
        migration: "legacy-backup",
        legacy_id: pieceId,
        legacy_quantity: asText(raw.qty) || null,
      },
    });
  }

  // Activity log
  for (const { entry, index } of logEntries) {
    if (!isRecord(entry)) {
      addError({
        scope: "activity",
        key: String(index),
        message: "سجل حركة غير صحيح",
      });
      continue;
    }

    const rawAction = mapAction(asText(entry.act));
    if (!rawAction) {
      addError({
        scope: "activity",
        key: String(index),
        message: `نوع عملية غير معروف «${asText(entry.act)}»`,
      });
      continue;
    }

    const rawCode = asText(entry.code);
    const isPieceLog = rawCode === "قطع";
    let actionType = "pallet_edit";
    if (isPieceLog) {
      actionType =
        rawAction === "in"
          ? "piece_in"
          : rawAction === "out"
            ? "piece_delete"
            : "piece_edit";
    } else {
      actionType =
        rawAction === "in"
          ? "pallet_in"
          : rawAction === "out"
            ? "pallet_out"
            : rawAction === "wd"
              ? "withdraw"
              : rawAction === "mv"
                ? "move"
                : "pallet_edit";
    }

    const companyName = asText(entry.company);
    const companyKey = addCompany(companyName);
    const quantityResult = parseQuantity(entry.qty);
    if (quantityResult.warning) addWarning(quantityResult.warning);
    const remainingResult = parseQuantity(entry.rem);

    let createdAt: string | null = null;
    const timestamp = Number(entry.at);
    if (Number.isFinite(timestamp) && timestamp > 0) {
      const date = new Date(timestamp);
      if (!Number.isNaN(date.getTime())) {
        createdAt = date.toISOString();
      }
    }
    if (!createdAt) addWarning("بعض الحركات لا تحتوي توقيتاً صالحاً وسيُسجل وقت الاستيراد");

    const itemName = asText(entry.item) || null;
    if (!itemName) addWarning("بعض الحركات لا تحتوي اسم مادة");

    const destination = asText(entry.to) || null;
    const source = isPieceLog ? null : rawCode || null;
    const legacyUser = asText(entry.by) || null;

    preparedActivity.push({
      legacy_key: `legacy:log:${hash(
        [
          timestamp,
          rawAction,
          rawCode,
          destination ?? "",
          itemName ?? "",
          asText(entry.bcode),
          asText(entry.qty),
          asText(entry.rem),
          legacyUser ?? "",
        ].join("|"),
      )}`,
      action_type: actionType,
      item_name: itemName,
      company_key: companyKey,
      company_name: companyName || null,
      batch_code: asText(entry.bcode) || null,
      quantity: quantityResult.quantity,
      remaining_quantity: remainingResult.quantity,
      source_location: source,
      destination_location: destination,
      metadata: {
        migration: "legacy-backup",
        legacy_action: rawAction,
        legacy_user: legacyUser,
        legacy_code: rawCode || null,
      },
      created_at: createdAt,
    });
  }

  for (const [message, count] of warningCounters) {
    warnings.push(count > 1 ? `${message} (${count} سجل)` : message);
  }
  if (!isRecord(parsed.items)) warnings.push("لا توجد بيانات باليتات في الملف");
  if (!isRecord(parsed.pcs)) warnings.push("لا توجد بيانات قطع في الملف");
  if (!Array.isArray(parsed.log)) warnings.push("لا توجد حركات في الملف");

  const backupTime = Number(parsed.at);
  const backupCreatedAt =
    Number.isFinite(backupTime) && backupTime > 0
      ? new Date(backupTime).toISOString()
      : null;

  return {
    preview: {
      counts: {
        pallets: preparedPallets.length,
        pieces: preparedPieces.length,
        companies: companies.size,
        activity: preparedActivity.length,
        invalid,
      },
      backup_created_at: backupCreatedAt,
      version: typeof parsed.v === "number" ? parsed.v : null,
      errors,
      warnings,
      company_names: [...companies.values()]
        .slice(0, 200)
        .map((company) => company.name),
    },
    companies: [...companies.values()],
    pallets: preparedPallets,
    pieces: preparedPieces,
    activity: preparedActivity,
  };
}
