"use client";

import { Loader2, RotateCcw, Search } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { ACTION_OPTIONS, type Company } from "@/types/domain";

export function ActivityFilters({
  companies,
  users,
}: {
  companies: Company[];
  users: { id: string; full_name: string }[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [query, setQuery] = useState(searchParams.get("q") ?? "");
  const lastPushed = useRef(searchParams.get("q") ?? "");

  const push = (updates: Record<string, string>) => {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(updates)) {
      if (!value || value === "all") params.delete(key);
      else params.set(key, value);
    }
    params.delete("page");
    startTransition(() => {
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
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

  const hasFilters = ["q", "action", "company", "user", "from", "to"].some(
    (key) => Boolean(searchParams.get(key)),
  );

  return (
    <div className="space-y-2 rounded-2xl border border-line bg-card p-3 shadow-xs">
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="ابحث بالمادة أو الكود أو الموقع…"
            className="h-10 w-full rounded-xl border border-line bg-page/50 pr-9 pl-9 text-sm text-ink placeholder:text-muted/70 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15"
            aria-label="بحث السجل"
          />
          {isPending ? (
            <Loader2 className="absolute left-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-brand" />
          ) : null}
        </div>
        <Select
          value={searchParams.get("action") ?? "all"}
          onChange={(event) => push({ action: event.target.value })}
          aria-label="نوع العملية"
          className="bg-page/50 sm:w-40"
        >
          <option value="all">كل العمليات</option>
          {ACTION_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
        <Select
          value={searchParams.get("company") ?? "all"}
          onChange={(event) => push({ company: event.target.value })}
          aria-label="الشركة"
          className="bg-page/50 sm:w-44"
        >
          <option value="all">كل الشركات</option>
          {companies.map((company) => (
            <option key={company.id} value={company.id}>
              {company.name}
            </option>
          ))}
        </Select>
        <Select
          value={searchParams.get("user") ?? "all"}
          onChange={(event) => push({ user: event.target.value })}
          aria-label="المستخدم"
          className="bg-page/50 sm:w-40"
        >
          <option value="all">كل المستخدمين</option>
          {users.map((user) => (
            <option key={user.id} value={user.id}>
              {user.full_name}
            </option>
          ))}
        </Select>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] text-muted">من</span>
        <Input
          type="date"
          value={searchParams.get("from") ?? ""}
          onChange={(event) => push({ from: event.target.value })}
          className="h-9 w-40 bg-page/50"
          aria-label="من تاريخ"
        />
        <span className="text-[11px] text-muted">إلى</span>
        <Input
          type="date"
          value={searchParams.get("to") ?? ""}
          onChange={(event) => push({ to: event.target.value })}
          className="h-9 w-40 bg-page/50"
          aria-label="إلى تاريخ"
        />
        {hasFilters ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setQuery("");
              lastPushed.current = "";
              startTransition(() => router.replace(pathname, { scroll: false }));
            }}
          >
            <RotateCcw className="size-3.5" />
            مسح الفلاتر
          </Button>
        ) : null}
      </div>
    </div>
  );
}
