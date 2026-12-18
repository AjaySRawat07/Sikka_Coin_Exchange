import { Skeleton } from "@/components/ui/skeleton";

export default function TradeLoading() {
  return (
    <div className="mx-auto max-w-[1600px] space-y-3 p-3">
      <Skeleton className="h-14 w-full rounded-lg bg-surface" />
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_310px_330px]">
        <Skeleton className="h-[440px] rounded-xl bg-surface" />
        <Skeleton className="h-[440px] rounded-xl bg-surface" />
        <Skeleton className="h-[440px] rounded-xl bg-surface" />
      </div>
      <Skeleton className="h-52 w-full rounded-xl bg-surface" />
    </div>
  );
}
