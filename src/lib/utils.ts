import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { EXPIRY_WARNING_DAYS } from "./constants.ts";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function normalizeArabic(value: unknown): string {
  return String(value ?? "")
    .toUpperCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[\u064B-\u0652]/g, "")
    .replace(/\s+/g, "")
    .trim();
}

const numberFormatter = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 2,
});

export function formatNumber(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const number = Number(value);
  if (!Number.isFinite(number)) return String(value);
  return numberFormatter.format(number);
}

export function formatQuantity(value: number | string | null | undefined) {
  if (value === null || value === undefined || value === "") return "—";
  return formatNumber(value);
}

const dateFormatter = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const dateTimeFormatter = new Intl.DateTimeFormat(
  "ar-SA-u-nu-latn-ca-gregory",
  {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  },
);

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = value.includes("T") ? new Date(value) : new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return dateFormatter.format(date);
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return dateTimeFormatter.format(date);
}

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function daysUntilExpiry(
  expiry: string | null | undefined,
): number | null {
  if (!expiry) return null;
  const date = new Date(`${expiry.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((date.getTime() - today.getTime()) / 86_400_000);
}

export type ExpiryState = {
  days: number | null;
  label: string;
  tone: "none" | "ok" | "soon" | "warning" | "danger" | "expired";
};

export function getExpiryState(
  expiry: string | null | undefined,
): ExpiryState {
  const days = daysUntilExpiry(expiry);
  if (days === null) {
    return { days: null, label: "—", tone: "none" };
  }
  if (days < 0) {
    return { days, label: `منتهي منذ ${Math.abs(days)} يوم`, tone: "expired" };
  }
  if (days === 0) {
    return { days, label: "ينتهي اليوم", tone: "danger" };
  }
  if (days <= 7) {
    return { days, label: `ينتهي بعد ${days} يوم`, tone: "danger" };
  }
  if (days <= EXPIRY_WARNING_DAYS) {
    return { days, label: `ينتهي بعد ${days} يوم`, tone: "soon" };
  }
  return { days, label: formatDate(expiry), tone: "ok" };
}

export function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  const body = rows
    .map((row) =>
      row
        .map((cell) => {
          const value = cell === null || cell === undefined ? "" : String(cell);
          return `"${value.replace(/"/g, '""')}"`;
        })
        .join(","),
    )
    .join("\r\n");
  return `\uFEFF${body}`;
}

export function formatDbError(error: unknown, fallback = "تعذر إتمام العملية"): string {
  const message =
    error && typeof error === "object" && "message" in error
      ? String((error as { message: unknown }).message)
      : typeof error === "string"
        ? error
        : "";

  if (!message) return fallback;

  const code =
    error && typeof error === "object" && "code" in error
      ? String((error as { code: unknown }).code)
      : "";

  if (code === "23505" || message.includes("duplicate key")) {
    if (message.includes("location")) {
      return "هذا الموقع مشغول بالفعل، اختر موقعاً آخر";
    }
    if (message.includes("companies_name_unique")) {
      return "اسم الشركة موجود مسبقاً";
    }
    return "السجل موجود مسبقاً";
  }
  if (code === "23503" || message.includes("violates foreign key")) {
    return "لا يمكن تنفيذ العملية لوجود بيانات مرتبطة";
  }
  if (code === "23514" || message.includes("violates check constraint")) {
    return "البيانات المدخلة غير صحيحة";
  }
  if (message.includes("JWT") || message.includes("session")) {
    return "انتهت الجلسة، أعد تسجيل الدخول";
  }
  return message;
}

export function truncate(value: string, max = 40): string {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}
