"use client";

import { Loader2, RotateCcw, Search } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import type { Company } from "@/types/domain";

export function InventoryFilters({ companies }: { companies: Company[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [query, setQuery] = useState(searchParams.get("q") ?? "");
  const lastPushed = useRef(searchParams.get("q") ?? "");

  const buildUrl = (updates: Record<string, string>) => {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(updates)) {
      if (!value || value === "all") params.delete(key);
      else params.set(key, value);
    }
    params.delete("page");
    return `${pathname}${params.toString() ? `?${params.toString()}` : ""}`;
  };

  const push = (updates: Record<string, string>) => {
    startTransition(() => {
      router.replace(buildUrl(updates), { scroll: false });
    });
  };

  useEffect(() => {
    const current = searchParams.get("q") ?? "";
    if (query === current || query === lastPushed.current) return;
    const timer = window.setTimeout(() => {
      lastPushed.current = query;
      push({ q: query });
    }, 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, searchParams]);

  const hasFilters =
    Boolean(searchParams.get("q")) ||
    Boolean(searchParams.get("status")) ||
    Boolean(searchParams.get("company")) ||
    Boolean(searchParams.get("expiry")) ||
    Boolean(searchParams.get("sort"));

  const reset = () => {
    setQuery("");
    lastPushed.current = "";
    startTransition(() => router.replace(pathname, { scroll: false }));
  };

  return (
    <div className="rounded-2xl border border-line bg-card p-3 shadow-xs">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="ابحث بالمادة، الشركة، الباتش أو موقع الباليت…"
            className="h-10 w-full rounded-xl border border-line bg-page/50 pr-9 pl-9 text-sm text-ink placeholder:text-muted/70 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15"
            aria-label="بحث المخزون"
          />
          {isPending ? (
            <Loader2 className="absolute left-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-brand" />
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:w-auto">
          <Select
            value={searchParams.get("status") ?? "all"}
            onChange={(event) => push({ status: event.target.value })}
            aria-label="فلترة الحالة"
            className="bg-page/50"
          >
            <option value="all">كل الحالات</option>
            <option value="normal">عادي</option>
            <option value="hold">محجوز (حجر)</option>
            <option value="ret">مسترجع</option>
          </Select>

          <Select
            value={searchParams.get("company") ?? "all"}
            onChange={(event) => push({ company: event.target.value })}
            aria-label="فلترة الشركة"
            className="bg-page/50"
          >
            <option value="all">كل الشركات</option>
            {companies.map((company) => (
              <option key={company.id} value={company.id}>
                {company.name}
              </option>
            ))}
          </Select>

          <Select
            value={searchParams.get("expiry") ?? "all"}
            onChange={(event) => push({ expiry: event.target.value })}
            aria-label="فلترة الانتهاء"
            className="bg-page/50"
          >
            <option value="all">كل التواريخ</option>
            <option value="expired">منتهي الصلاحية</option>
            <option value="soon30">ينتهي خلال 30 يوم</option>
            <option value="soon7">ينتهي خلال 7 أيام</option>
            <option value="none">بدون تاريخ انتهاء</option>
          </Select>

          <Select
            value={searchParams.get("sort") ?? "location_asc"}
            onChange={(event) => push({ sort: event.target.value })}
            aria-label="الترتيب"
            className="bg-page/50"
          >
            <option value="location_asc">الموقع تصاعدي</option>
            <option value="location_desc">الموقع تنازلي</option>
            <option value="expiry_asc">الأقرب انتهاءً</option>
            <option value="expiry_desc">الأبعد انتهاءً</option>
            <option value="updated_desc">آخر تحديث</option>
            <option value="item_asc">اسم المادة</option>
          </Select>
        </div>

        {hasFilters ? (
          <Button variant="ghost" size="sm" onClick={reset} className="shrink-0">
            <RotateCcw className="size-3.5" />
            مسح
          </Button>
        ) : null}
      </div>
    </div>
  );
}
