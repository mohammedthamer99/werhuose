import type {
  ActionType,
  CompanyRow,
  PalletRow,
  PalletStatus,
  PieceRow,
  ProfileRow,
  UserRole,
} from "./database.types";
import type { PermissionKey } from "@/lib/permissions";

export type { PalletStatus, UserRole, ActionType, Json } from "./database.types";

export type Company = CompanyRow;
export type Profile = ProfileRow;

export type Pallet = PalletRow & {
  company_name: string | null;
};

export type Piece = PieceRow & {
  company_name: string | null;
};

export type ActivityLog = {
  id: string;
  action_type: ActionType | string;
  item_name: string | null;
  company_id: string | null;
  company_name: string | null;
  batch_code: string | null;
  quantity: number | null;
  remaining_quantity: number | null;
  source_location: string | null;
  destination_location: string | null;
  user_id: string | null;
  user_name: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
};

export type SessionUser = {
  id: string;
  username: string;
  full_name: string;
  role: UserRole;
  permissions: PermissionKey[];
};

export type DashboardStats = {
  occupied: number;
  empty: number;
  pallets_count: number;
  materials_count: number;
  pieces_count: number;
  pallets_quantity: number;
  pieces_quantity: number;
  total_quantity: number;
  hold_count: number;
  ret_count: number;
  expiring_count: number;
  expired_count: number;
};

export const DEFAULT_STATS: DashboardStats = {
  occupied: 0,
  empty: 2592,
  pallets_count: 0,
  materials_count: 0,
  pieces_count: 0,
  pallets_quantity: 0,
  pieces_quantity: 0,
  total_quantity: 0,
  hold_count: 0,
  ret_count: 0,
  expiring_count: 0,
  expired_count: 0,
};

export const STATUS_LABELS: Record<PalletStatus, string> = {
  normal: "عادي",
  hold: "محجوز (حجر)",
  ret: "مسترجع",
};

export const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: "مدير النظام",
  admin: "مدير",
  employee: "موظف",
};

export const ACTION_LABELS: Record<string, string> = {
  pallet_in: "إضافة باليت",
  pallet_edit: "تعديل باليت",
  pallet_out: "إخلاء موقع",
  withdraw: "سحب كمية",
  move: "نقل باليت",
  piece_in: "إضافة قطعة",
  piece_edit: "تعديل قطعة",
  piece_delete: "حذف قطعة",
  company_in: "إضافة شركة",
  company_edit: "تعديل شركة",
  company_delete: "حذف شركة",
  account_create: "إنشاء حساب",
  account_edit: "تعديل حساب",
  account_permissions: "تعديل صلاحيات حساب",
  account_disable: "تعطيل حساب",
  account_enable: "تفعيل حساب",
  account_password_reset: "إعادة تعيين كلمة مرور",
};

export const ACTION_OPTIONS = Object.entries(ACTION_LABELS).map(
  ([value, label]) => ({ value, label }),
);

export type ActionResult<T = undefined> =
  | { ok: true; message?: string; data?: T }
  | { ok: false; message: string; fieldErrors?: Record<string, string[]> };

export type Paginated<T> = {
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
};
