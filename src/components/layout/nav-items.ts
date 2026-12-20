import {
  Building2,
  FileBarChart2,
  History,
  LayoutDashboard,
  Map,
  Boxes,
  Package,
  Settings,
  Layers,
  Tag,
  UsersRound,
} from "lucide-react";
import {
  hasPermission,
  isAdminRole,
  type PermissionKey,
} from "@/lib/permissions";

export type NavItem = {
  href: string;
  label: string;
  shortLabel?: string;
  icon: typeof LayoutDashboard;
  permission: PermissionKey;
  adminOnly?: boolean;
};

export const NAV_ITEMS: NavItem[] = [
  {
    href: "/dashboard",
    label: "لوحة التحكم",
    shortLabel: "الرئيسية",
    icon: LayoutDashboard,
    permission: "dashboard.view",
  },
  {
    href: "/inventory",
    label: "المخزون",
    shortLabel: "المخزون",
    icon: Boxes,
    permission: "inventory.view",
  },
  {
    href: "/pallets",
    label: "الباليتات",
    shortLabel: "الباليتات",
    icon: Layers,
    permission: "inventory.view",
  },
  {
    href: "/warehouse-map",
    label: "خريطة المستودع",
    shortLabel: "الخريطة",
    icon: Map,
    permission: "inventory.view",
  },
  {
    href: "/pieces",
    label: "القطع",
    shortLabel: "القطع",
    icon: Package,
    permission: "materials.view",
  },
  {
    href: "/companies",
    label: "الشركات والوكالات",
    shortLabel: "الشركات",
    icon: Building2,
    permission: "materials.view",
  },
  {
    href: "/activity-log",
    label: "سجل العمليات",
    shortLabel: "السجل",
    icon: History,
    permission: "activity_log.view",
  },
  {
    href: "/reports",
    label: "التقارير",
    shortLabel: "التقارير",
    icon: FileBarChart2,
    permission: "reports.view",
  },
  {
    href: "/stickers",
    label: "الستيكر",
    shortLabel: "الستيكر",
    icon: Tag,
    permission: "stickers.view",
  },
  {
    href: "/accounts",
    label: "إدارة الحسابات",
    shortLabel: "الحسابات",
    icon: UsersRound,
    permission: "accounts.view",
    adminOnly: true,
  },
  {
    href: "/settings",
    label: "الإعدادات",
    shortLabel: "الإعدادات",
    icon: Settings,
    permission: "settings.view",
  },
];

export function canSeeNavItem(
  item: Pick<NavItem, "permission" | "adminOnly">,
  user: { role: string; permissions: readonly string[] },
): boolean {
  if (item.adminOnly && !isAdminRole(user.role)) return false;
  return hasPermission(user, item.permission);
}

export const PAGE_TITLES: Record<string, string> = {
  "/dashboard": "لوحة التحكم",
  "/inventory": "المخزون",
  "/pallets": "الباليتات",
  "/warehouse-map": "خريطة المستودع",
  "/pieces": "القطع",
  "/companies": "الشركات والوكالات",
  "/activity-log": "سجل العمليات",
  "/reports": "التقارير",
  "/stickers": "الستيكر",
  "/accounts": "إدارة الحسابات",
  "/settings": "الإعدادات",
  "/forbidden": "غير مصرح",
};
