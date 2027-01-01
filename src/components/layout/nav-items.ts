import {
  Building2,
  Calculator,
  FileBarChart2,
  History,
  LayoutDashboard,
  Map,
  Boxes,
  Package,
  Settings,
  Layers,
  Tag,
} from "lucide-react";
import { hasPermission, type PermissionKey } from "@/lib/permissions";

export type NavItem = {
  href: string;
  label: string;
  shortLabel?: string;
  icon: typeof LayoutDashboard;
  permission: PermissionKey;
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
    href: "/material-totals",
    label: "مجموع المواد",
    shortLabel: "المجموع",
    icon: Calculator,
    permission: "inventory.view",
  },
  {
    href: "/invoice-imports",
    label: "تجميع الفواتير",
    shortLabel: "الفواتير",
    icon: FileBarChart2,
    permission: "inventory.view",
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
    href: "/settings",
    label: "الإعدادات",
    shortLabel: "الإعدادات",
    icon: Settings,
    permission: "settings.view",
  },
];

export function canSeeNavItem(
  item: Pick<NavItem, "permission">,
  user: { role: string; permissions: readonly string[] },
): boolean {
  return hasPermission(user, item.permission);
}

export const PAGE_TITLES: Record<string, string> = {
  "/dashboard": "لوحة التحكم",
  "/search": "البحث",
  "/inventory": "المخزون",
  "/pallets": "الباليتات",
  "/warehouse-map": "خريطة المستودع",
  "/pieces": "القطع",
  "/material-totals": "مجموع المواد",
  "/invoice-imports": "تجميع الفواتير",
  "/companies": "الشركات والوكالات",
  "/activity-log": "سجل العمليات",
  "/reports": "التقارير",
  "/stickers": "الستيكر",
  "/settings": "الإعدادات",
  "/forbidden": "غير مصرح",
};
