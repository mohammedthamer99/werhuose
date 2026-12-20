"use client";

import { Bell, LogOut, Menu, Search, ShieldCheck, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { logoutAction } from "@/app/actions/auth";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { hasPermission, isAdminRole } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import type { SessionUser } from "@/types/domain";
import { ROLE_LABELS } from "@/types/domain";
import { PAGE_TITLES } from "./nav-items";

export function Header({
  user,
  onOpenMenu,
}: {
  user: SessionUser;
  onOpenMenu: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState("");
  const menuRef = useRef<HTMLDivElement>(null);
  const canSearch = hasPermission(user, "inventory.view");
  const canViewSettings = hasPermission(user, "settings.view");
  const canSeeNotifications = hasPermission(user, "dashboard.view");
  const title =
    Object.entries(PAGE_TITLES).find(([href]) =>
      href === "/dashboard" ? pathname === href : pathname.startsWith(href),
    )?.[1] ?? "مستودعي";

  useEffect(() => {
    if (!menuOpen) return;
    const onClick = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [menuOpen]);

  const submitSearch = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = query.trim();
    router.push(value ? `/inventory?q=${encodeURIComponent(value)}` : "/inventory");
  };

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-page/85 backdrop-blur-md">
      <div className="flex h-16 items-center gap-2 px-3 sm:gap-3 sm:px-5">
        <button
          type="button"
          onClick={onOpenMenu}
          className="flex size-9 items-center justify-center rounded-xl text-muted transition hover:bg-elevated hover:text-ink lg:hidden"
          aria-label="فتح القائمة"
        >
          <Menu className="size-5" />
        </button>

        <h2 className="hidden min-w-28 text-sm font-bold text-ink sm:block">
          {title}
        </h2>

        {canSearch ? (
          <form
            onSubmit={submitSearch}
            className="relative mx-auto w-full max-w-md flex-1"
            role="search"
          >
            <Search className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="بحث عن مادة، شركة، باتش أو موقع…"
              className="h-9 w-full rounded-xl border border-line bg-card pr-9 pl-3 text-xs text-ink placeholder:text-muted/70 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15"
              aria-label="البحث العام"
            />
          </form>
        ) : (
          <div className="flex-1" />
        )}

        <div className="flex items-center gap-0.5">
          <ThemeToggle />
          {canSeeNotifications ? (
            <Link
              href="/dashboard#expiring"
              className="relative flex size-9 items-center justify-center rounded-xl text-muted transition hover:bg-elevated hover:text-ink"
              aria-label="التنبيهات"
            >
              <Bell className="size-4.5" />
              <span className="absolute right-2 top-2 size-1.5 rounded-full bg-warn" />
            </Link>
          ) : null}

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((value) => !value)}
              className={cn(
                "ms-1 flex items-center gap-2 rounded-xl py-1 pe-1 ps-2 transition hover:bg-elevated",
                menuOpen && "bg-elevated",
              )}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
            >
              <div className="hidden text-right sm:block">
                <p className="max-w-28 truncate text-xs font-bold text-ink">
                  {user.full_name}
                </p>
                <p className="text-[10px] text-muted">{ROLE_LABELS[user.role]}</p>
              </div>
              <div className="flex size-8 items-center justify-center rounded-full bg-brand/10 text-xs font-bold text-brand">
                {user.full_name.slice(0, 1)}
              </div>
            </button>

            {menuOpen ? (
              <div
                role="menu"
                className="absolute left-0 top-[calc(100%+8px)] z-50 w-60 overflow-hidden rounded-2xl border border-line bg-card shadow-xl"
              >
                <div className="border-b border-line px-4 py-3">
                  <p className="truncate text-sm font-bold text-ink">
                    {user.full_name}
                  </p>
                  <p className="truncate text-xs text-muted" dir="ltr">
                    @{user.username}
                  </p>
                  <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-bold text-brand">
                    {isAdminRole(user.role) ? (
                      <ShieldCheck className="size-3" />
                    ) : (
                      <UserRound className="size-3" />
                    )}
                    {ROLE_LABELS[user.role]}
                  </span>
                </div>
                {canViewSettings ? (
                  <Link
                    href="/settings"
                    className="flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-muted transition hover:bg-elevated hover:text-ink"
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                  >
                    <UserRound className="size-4" />
                    معلومات النظام والإعدادات
                  </Link>
                ) : null}
                <form action={logoutAction}>
                  <button
                    type="submit"
                    className="flex w-full items-center gap-2 px-4 py-2.5 text-xs font-semibold text-danger transition hover:bg-danger-soft"
                    role="menuitem"
                  >
                    <LogOut className="size-4" />
                    تسجيل الخروج
                  </button>
                </form>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </header>
  );
}
