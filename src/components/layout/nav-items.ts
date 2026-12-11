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
} from "lucide-react";

export type NavItem = {
  href: string;
  label: string;
  shortLabel?: string;
  icon: typeof LayoutDashboard;
  adminOnly?: boolean;
};

export const NAV_ITEMS: NavItem[] = [
  {
    href: "/dashboard",
    label: "لوحة التحكم",
    shortLabel: "الرئيسية",
    icon: LayoutDashboard,
  },
  { href: "/inventory", label: "المخزون", shortLabel: "المخزون", icon: Boxes },
  { href: "/pallets", label: "الباليتات", shortLabel: "الباليتات", icon: Layers },
  {
    href: "/warehouse-map",
    label: "خريطة المستودع",
    shortLabel: "الخريطة",
    icon: Map,
  },
  { href: "/pieces", label: "القطع", shortLabel: "القطع", icon: Package },
  {
    href: "/companies",
    label: "الشركات والوكالات",
    shortLabel: "الشركات",
    icon: Building2,
  },
  {
    href: "/activity-log",
    label: "سجل العمليات",
    shortLabel: "السجل",
    icon: History,
    adminOnly: true,
  },
  {
    href: "/reports",
    label: "التقارير",
    shortLabel: "التقارير",
    icon: FileBarChart2,
    adminOnly: true,
  },
  {
    href: "/settings",
    label: "الإعدادات",
    shortLabel: "الإعدادات",
    icon: Settings,
    adminOnly: true,
  },
];

export const PAGE_TITLES: Record<string, string> = {
  "/dashboard": "لوحة التحكم",
  "/inventory": "المخزون",
  "/pallets": "الباليتات",
  "/warehouse-map": "خريطة المستودع",
  "/pieces": "القطع",
  "/companies": "الشركات والوكالات",
  "/activity-log": "سجل العمليات",
  "/reports": "التقارير",
  "/settings": "الإعدادات",
};
