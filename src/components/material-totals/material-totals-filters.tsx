"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition, type ChangeEvent } from "react";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/input";
import type { Company } from "@/types/domain";

export function MaterialTotalsFilters({ companies }: { companies: Company[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const q = searchParams.get("q") ?? "";
  const company = searchParams.get("company") ?? "all";

  function update(next: Record<string, string>) {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(next)) {
      if (!value || value === "all") params.delete(key);
      else params.set(key, value);
    }
    startTransition(() => {
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname);
    });
  }

  return (
    <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-line bg-card p-3 sm:flex-row sm:items-center">
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <Input
          defaultValue={q}
          onChange={(e) => update({ q: e.target.value })}
          placeholder="بحث باسم المادة أو رقم الباج..."
          className="pr-9"
        />
        {q ? (
          <button
            type="button"
            onClick={() => update({ q: "" })}
            className="absolute left-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted hover:bg-elevated hover:text-ink"
            aria-label="مسح البحث"
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>

      <div className="w-full sm:w-64">
        <Select value={company} onChange={(e: ChangeEvent<HTMLSelectElement>) => update({ company: e.target.value })} disabled={isPending}>
          <option value="all">كل الشركات</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </div>
    </div>
  );
}
