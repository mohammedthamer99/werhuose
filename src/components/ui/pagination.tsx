"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { cn } from "@/lib/utils";

export function Pagination({
  page,
  pageCount,
  total,
  pageSize,
}: {
  page: number;
  pageCount: number;
  total: number;
  pageSize: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const pages = useMemo(() => {
    if (pageCount < 1) return [];
    const visible = new Set<number>([1, pageCount]);
    const start = Math.max(1, Math.min(pageCount, page - 1));
    const end = Math.max(1, Math.min(pageCount, page + 1));
    for (let index = start; index <= end; index += 1) {
      visible.add(index);
    }
    const sorted = Array.from(visible).sort((a, b) => a - b);
    const result: (number | "ellipsis")[] = [];
    for (let index = 0; index < sorted.length; index += 1) {
      const value = sorted[index]!;
      if (index > 0 && value - sorted[index - 1]! > 1) {
        result.push("ellipsis");
      }
      result.push(value);
    }
    return result;
  }, [page, pageCount]);

  const goTo = (nextPage: number) => {
    const params = new URLSearchParams(searchParams.toString());
    if (nextPage <= 1) params.delete("page");
    else params.set("page", String(nextPage));
    router.push(`${pathname}?${params.toString()}`);
  };

  if (total === 0) return null;

  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3">
      <p className="text-xs text-muted">
        عرض {from}–{to} من {total}
      </p>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => goTo(page - 1)}
          disabled={page <= 1}
          className="flex size-8 items-center justify-center rounded-lg border border-line text-muted transition hover:bg-elevated hover:text-ink disabled:opacity-40"
          aria-label="الصفحة السابقة"
        >
          <ChevronRight className="size-4" />
        </button>
        {pages.map((item, index) =>
          item === "ellipsis" ? (
            <span key={`e-${index}`} className="px-1 text-xs text-muted">
              …
            </span>
          ) : (
            <button
              key={item}
              type="button"
              onClick={() => goTo(item)}
              className={cn(
                "size-8 rounded-lg border text-xs font-semibold transition",
                item === page
                  ? "border-brand bg-brand text-white"
                  : "border-line text-muted hover:bg-elevated hover:text-ink",
              )}
            >
              {item}
            </button>
          ),
        )}
        <button
          type="button"
          onClick={() => goTo(page + 1)}
          disabled={page >= pageCount}
          className="flex size-8 items-center justify-center rounded-lg border border-line text-muted transition hover:bg-elevated hover:text-ink disabled:opacity-40"
          aria-label="الصفحة التالية"
        >
          <ChevronLeft className="size-4" />
        </button>
      </div>
    </div>
  );
}
