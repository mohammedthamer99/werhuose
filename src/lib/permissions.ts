export const PERMISSION_GROUPS = [
  {
    key: "dashboard",
    label: "لوحة التحكم",
    description: "عرض ملخص المستودع والإحصائيات.",
    operations: [
      { key: "dashboard.view", label: "عرض لوحة التحكم" },
    ],
  },
  {
    key: "materials",
    label: "المواد",
    description: "القطع والشركات والوكالات.",
    operations: [
      { key: "materials.view", label: "عرض القطع والشركات" },
      { key: "materials.create", label: "إضافة قطعة أو شركة" },
      { key: "materials.edit", label: "تعديل قطعة أو شركة" },
      { key: "materials.delete", label: "حذف قطعة أو شركة" },
    ],
  },
  {
    key: "inventory",
    label: "المخزون",
    description: "الباليتات وخريطة المستودع والكميات.",
    operations: [
      { key: "inventory.view", label: "عرض المخزون والباليتات والخريطة" },
      { key: "inventory.create", label: "إضافة باليت (فردي أو دفعة)" },
      { key: "inventory.edit", label: "تعديل الباليتات ونقلها وسحب الكميات" },
      { key: "inventory.delete", label: "حذف وإخلاء الباليتات" },
      { key: "inventory.export", label: "تصدير كشف المخزون إلى Google Sheets" },
    ],
  },
  {
    key: "stickers",
    label: "الستيكر",
    description: "موظفو الستيكر وتسجيل الإنتاج اليومي.",
    operations: [
      { key: "stickers.view", label: "مشاهدة قسم الستيكر" },
      { key: "stickers.create", label: "تسجيل إنتاج جديد" },
      { key: "stickers.edit", label: "تعديل سجلات الإنتاج" },
      { key: "stickers.delete", label: "حذف سجلات الإنتاج" },
      { key: "stickers.history", label: "استعراض السجلات السابقة" },
      { key: "stickers.employees", label: "إدارة موظفي الستيكر" },
    ],
  },
  {
    key: "activity_log",
    label: "سجل العمليات",
    description: "الاطلاع على حركات المستودع وتصديرها.",
    operations: [
      { key: "activity_log.view", label: "عرض سجل العمليات" },
      { key: "activity_log.export", label: "تصدير سجل العمليات" },
    ],
  },
  {
    key: "reports",
    label: "التقارير",
    description: "صفحة التقارير وتصدير الملفات.",
    operations: [
      { key: "reports.view", label: "عرض صفحة التقارير" },
      { key: "reports.export", label: "تنزيل التقارير وسحبها إلى Google Sheets" },
    ],
  },
  {
    key: "accounts",
    label: "إدارة الحسابات",
    description: "إنشاء الحسابات وتعديل صلاحياتها وتعطيلها.",
    operations: [
      { key: "accounts.view", label: "عرض قسم إدارة الحسابات" },
      { key: "accounts.create", label: "إنشاء حساب جديد" },
      { key: "accounts.edit", label: "تعديل بيانات الحساب" },
      { key: "accounts.permissions", label: "إدارة الأدوار والصلاحيات" },
      { key: "accounts.disable", label: "تعطيل وتفعيل الحسابات" },
      { key: "accounts.reset_password", label: "إعادة تعيين كلمات المرور" },
    ],
  },
  {
    key: "settings",
    label: "الإعدادات",
    description: "معلومات النظام والترحيل والنسخ الاحتياطي.",
    operations: [
      { key: "settings.view", label: "عرض صفحة الإعدادات" },
      { key: "settings.edit", label: "تنفيذ الترحيل والنسخ الاحتياطي" },
    ],
  },
] as const;

export type PermissionGroup = (typeof PERMISSION_GROUPS)[number];
export type PermissionKey = PermissionGroup["operations"][number]["key"];

export const ALL_PERMISSIONS = PERMISSION_GROUPS.flatMap((group) =>
  group.operations.map((operation) => operation.key),
) as PermissionKey[];

export const PERMISSION_LABELS = Object.fromEntries(
  PERMISSION_GROUPS.flatMap((group) =>
    group.operations.map((operation) => [operation.key, operation.label]),
  ),
) as Record<PermissionKey, string>;

export const ACCOUNT_EMAIL_DOMAIN = "accounts.mustawadi.app";

export function authEmailForUsername(username: string): string {
  return `${username.trim().toLowerCase()}@${ACCOUNT_EMAIL_DOMAIN}`;
}

export function isPermissionKey(value: unknown): value is PermissionKey {
  return (
    typeof value === "string" &&
    (ALL_PERMISSIONS as string[]).includes(value)
  );
}

export function getEffectivePermissions(
  role: string,
  stored: readonly string[] | null | undefined,
): PermissionKey[] {
  if (role === "super_admin") return [...ALL_PERMISSIONS];
  const set = new Set(stored ?? []);
  return ALL_PERMISSIONS.filter((permission) => set.has(permission));
}

export function normalizeStoredPermissions(
  role: string,
  permissions: readonly string[],
): PermissionKey[] {
  if (role === "super_admin") return [];
  const set = new Set(permissions);
  return ALL_PERMISSIONS.filter((permission) => set.has(permission));
}

export function isAdminRole(role: string): boolean {
  return role === "admin" || role === "super_admin";
}

export function hasPermission(
  user: { role: string; permissions: readonly string[] },
  permission: PermissionKey,
): boolean {
  if (user.role === "super_admin") return true;
  return user.permissions.includes(permission);
}

export function hasAnyPermission(
  user: { role: string; permissions: readonly string[] },
  permissions: readonly PermissionKey[],
): boolean {
  if (user.role === "super_admin") return true;
  return permissions.some((permission) => user.permissions.includes(permission));
}

export function canAssignRole(
  actorRole: string,
  targetRole: string,
): boolean {
  if (actorRole === "super_admin") return true;
  if (actorRole === "admin") return targetRole === "employee";
  return false;
}

export function canActorGrantPermissions(
  actor: { role: string; permissions: readonly string[] },
  requested: readonly string[],
): boolean {
  const effective = getEffectivePermissions(actor.role, actor.permissions);
  if (actor.role === "super_admin") return true;
  const allowed = new Set<string>(effective);
  return requested.every((permission) => allowed.has(permission));
}

export function canManageAccount(
  actor: {
    id: string;
    role: string;
    permissions: readonly string[];
  },
  target: {
    id: string;
    role: string;
    permissions: readonly string[];
  },
): boolean {
  if (actor.id === target.id) return false;
  if (target.role === "super_admin") return false;
  if (actor.role === "super_admin") return true;
  if (actor.role !== "admin") return false;
  if (target.role !== "employee") return false;
  return canActorGrantPermissions(
    actor,
    getEffectivePermissions(target.role, target.permissions),
  );
}

export function canAccessAccounts(user: {
  role: string;
  permissions: readonly string[];
}): boolean {
  return isAdminRole(user.role) && hasPermission(user, "accounts.view");
}

const LANDING_ROUTES: {
  href: string;
  permission: PermissionKey;
  adminOnly?: boolean;
}[] = [
  { href: "/dashboard", permission: "dashboard.view" },
  { href: "/inventory", permission: "inventory.view" },
  { href: "/pieces", permission: "materials.view" },
  { href: "/stickers", permission: "stickers.view" },
  { href: "/reports", permission: "reports.view" },
  { href: "/activity-log", permission: "activity_log.view" },
  { href: "/accounts", permission: "accounts.view", adminOnly: true },
  { href: "/settings", permission: "settings.view" },
];

export function landingPathFor(user: {
  role: string;
  permissions: readonly string[];
}): string {
  const route = LANDING_ROUTES.find(
    (item) =>
      (!item.adminOnly || isAdminRole(user.role)) &&
      hasPermission(user, item.permission),
  );
  return route?.href ?? "/forbidden";
}
