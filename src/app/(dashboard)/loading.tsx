import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";

export default function DashboardGroupLoading() {
  return (
    <div>
      <div className="mb-6 flex items-end justify-between gap-3">
        <div className="space-y-2">
          <Skeleton className="h-6 w-44" />
          <Skeleton className="h-3.5 w-72" />
        </div>
        <Skeleton className="h-10 w-32" />
      </div>
      <Skeleton className="mb-4 h-16 rounded-2xl" />
      <div className="rounded-2xl border border-line bg-card">
        <div className="border-b border-line px-4 py-3">
          <Skeleton className="h-4 w-32" />
        </div>
        <TableSkeleton />
      </div>
    </div>
  );
}
