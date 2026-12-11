"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "@/components/layout/logo";
import { NAV_ITEMS } from "@/components/layout/nav-items";
import { cn } from "@/lib/utils";
import type { SessionUser } from "@/types/domain";
import { ROLE_LABELS } from "@/types/domain";

export function Sidebar({
  user,
  open,
  onClose,
}: {
  user: SessionUser;
  open: boolean;
  onClose: () => void;
}) {
  const pathname = usePathname();
  const items = NAV_ITEMS.filter(
    (item) => !item.adminOnly || user.role === "admin",
  );

  return (
    <>
      <div
        className={cn(
          "fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-[1px] transition-opacity lg:hidden",
          open ? "opacity-100" : "pointer-events-none opacity-0",
        )}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className={cn(
          "fixed inset-y-0 right-0 z-50 flex w-64 flex-col border-l border-line bg-card transition-transform duration-200 lg:translate-x-0",
          open ? "translate-x-0" : "translate-x-full",
        )}
      >
        <div className="flex h-16 items-center justify-between border-b border-line px-4">
          <Logo />
          <button
            type="button"
            onClick={onClose}
            className="flex size-8 items-center justify-center rounded-lg text-muted transition hover:bg-elevated lg:hidden"
            aria-label="إغلاق القائمة"
          >
            <X className="size-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto p-3">
          <p className="px-3 pb-1.5 pt-2 text-[10px] font-bold uppercase tracking-wide text-muted/70">
            مساحة العمل
          </p>
          {items.map((item) => {
            const active =
              item.href === "/dashboard"
                ? pathname === item.href
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onClose}
                className={cn(
                  "group flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold transition",
                  active
                    ? "bg-brand-soft text-brand"
                    : "text-muted hover:bg-elevated hover:text-ink",
                )}
              >
                <item.icon
                  className={cn(
                    "size-5 transition-transform duration-200 ease-out",
                    active
                      ? "scale-110 text-brand"
                      : "group-hover:scale-110 group-active:scale-95",
                  )}
                />
                <span className="flex-1">{item.label}</span>
                <span
                  className={cn(
                    "rounded-full bg-brand transition-all duration-300 ease-out",
                    active ? "size-1.5 opacity-100" : "size-0 opacity-0",
                  )}
                />
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-line p-3">
          <div className="flex items-center gap-2.5 rounded-xl bg-elevated px-3 py-2.5">
            <div className="flex size-9 items-center justify-center rounded-full bg-brand/10 text-sm font-bold text-brand">
              {user.full_name.slice(0, 1)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-bold text-ink">
                {user.full_name}
              </p>
              <p className="text-[10px] text-muted">{ROLE_LABELS[user.role]}</p>
            </div>
          </div>
          <p className="mt-2 px-1 text-center text-[10px] text-muted/70">
            مستودعي · v2.0
          </p>
        </div>
      </aside>
    </>
  );
}
