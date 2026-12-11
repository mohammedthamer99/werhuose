"use client";

import { Menu } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_ITEMS } from "@/components/layout/nav-items";
import { cn } from "@/lib/utils";
import type { SessionUser } from "@/types/domain";

function isActive(pathname: string, href: string) {
  return href === "/dashboard" ? pathname === href : pathname.startsWith(href);
}

export function BottomNav({
  user,
  onOpenMenu,
}: {
  user: SessionUser;
  onOpenMenu: () => void;
}) {
  const pathname = usePathname();
  const items = NAV_ITEMS.filter(
    (item) => !item.adminOnly || user.role === "admin",
  );
  const primary = items.slice(0, 5);
  const rest = items.slice(5);
  const moreActive = rest.some((item) => isActive(pathname, item.href));

  return (
    <nav
      aria-label="التنقل السفلي"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <div className="mx-auto flex max-w-lg items-stretch justify-around px-1">
        {primary.map((item) => {
          const active = isActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "group relative flex flex-1 flex-col items-center justify-center gap-1 py-2 text-[11px] font-semibold transition-colors duration-200",
                active ? "text-brand" : "text-muted hover:text-ink",
              )}
            >
              <span
                className={cn(
                  "absolute top-0 h-0.5 rounded-full bg-brand transition-all duration-300 ease-out",
                  active ? "w-10 opacity-100" : "w-0 opacity-0",
                )}
              />
              <item.icon
                className={cn(
                  "size-6 transition-transform duration-200 ease-out",
                  active
                    ? "-translate-y-0.5 scale-110"
                    : "group-hover:-translate-y-0.5 group-hover:scale-110 group-active:scale-95",
                )}
              />
              <span className="max-w-full truncate">
                {item.shortLabel ?? item.label}
              </span>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={onOpenMenu}
          aria-label="المزيد"
          className={cn(
            "group relative flex flex-1 flex-col items-center justify-center gap-1 py-2 text-[11px] font-semibold transition-colors duration-200",
            moreActive ? "text-brand" : "text-muted hover:text-ink",
          )}
        >
          <span
            className={cn(
              "absolute top-0 h-0.5 rounded-full bg-brand transition-all duration-300 ease-out",
              moreActive ? "w-10 opacity-100" : "w-0 opacity-0",
            )}
          />
          <Menu className="size-6 transition-transform duration-200 ease-out group-hover:-translate-y-0.5 group-hover:scale-110 group-active:scale-95" />
          <span>المزيد</span>
        </button>
      </div>
    </nav>
  );
}
