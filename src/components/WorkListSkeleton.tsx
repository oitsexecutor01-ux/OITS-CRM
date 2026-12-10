import { BookOpen, ClipboardList, LoaderCircle } from "lucide-react";

export function WorkListSkeleton({ kind, detail = false }: { kind: "logs" | "tasks"; detail?: boolean }) {
  const Icon = kind === "logs" ? BookOpen : ClipboardList;
  return <div role="status" aria-label={kind === "logs" ? "Loading daily logs" : "Loading tasks"} className="space-y-3">
    <span className="sr-only">Please wait while your work loads.</span>
    {Array.from({ length: detail ? 1 : 3 }, (_, index) => <div key={index} aria-hidden="true" className="overflow-hidden rounded-2xl border border-border bg-card p-5 shadow-2xs">
      <div className="flex items-center gap-3">
        <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Icon className="h-5 w-5 motion-safe:animate-pulse" />
          {index === 0 && <LoaderCircle className="absolute -right-1 -top-1 h-4 w-4 rounded-full bg-card motion-safe:animate-spin" />}
        </div>
        <div className="flex-1 space-y-2 motion-safe:animate-pulse" style={{ animationDelay: `${index * 120}ms` }}>
          <div className="h-3 w-24 rounded-full bg-primary/15" />
          <div className="h-4 w-2/3 max-w-80 rounded-full bg-muted" />
        </div>
      </div>
      <div className="mt-5 space-y-3 motion-safe:animate-pulse" style={{ animationDelay: `${index * 120}ms` }}>
        <div className="h-3 w-full rounded-full bg-muted" />
        <div className="h-3 w-4/5 rounded-full bg-muted" />
        {(kind === "logs" || detail) && <div className="grid grid-cols-2 gap-4 py-2">
          <div className="space-y-3"><div className="h-2 w-20 rounded-full bg-primary/10" /><div className="h-3 w-4/5 rounded-full bg-muted" /></div>
          <div className="space-y-3"><div className="h-2 w-16 rounded-full bg-primary/10" /><div className="h-3 w-3/4 rounded-full bg-muted" /></div>
        </div>}
        <div className="flex justify-between border-t border-border pt-3"><div className="h-2 w-24 rounded-full bg-muted" /><div className="h-2 w-16 rounded-full bg-muted" /></div>
      </div>
    </div>)}
  </div>;
}
