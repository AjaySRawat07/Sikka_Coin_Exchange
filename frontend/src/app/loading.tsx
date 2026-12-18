import { Skeleton } from "@/components/ui/skeleton";

export default function RootLoading() {
  return (
    <div className="min-h-screen bg-background p-6">
      <div className="mx-auto max-w-7xl space-y-6">
        <Skeleton className="h-12 w-full rounded-lg bg-surface" />
        <div className="grid gap-4 md:grid-cols-3">
          <Skeleton className="h-40 rounded-lg bg-surface" />
          <Skeleton className="h-40 rounded-lg bg-surface" />
          <Skeleton className="h-40 rounded-lg bg-surface" />
        </div>
      </div>
    </div>
  );
}
