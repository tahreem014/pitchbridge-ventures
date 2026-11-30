import type { LucideIcon } from "lucide-react";
import { ArrowDownRight, ArrowUpRight, Calculator, Minus, PencilLine } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatWhen } from "@/lib/pitchAccess";
import { WORK_STATE_LABELS, type WorkState } from "@/lib/growth";
import { cn } from "@/lib/utils";

// Small pieces shared by the two Growth & Performance tabs.

// Every figure says where it comes from: calculated from records, or typed in by the founder (with when).
export const SourceBadge = ({ source, updatedAt }: { source: "auto" | "manual"; updatedAt?: string | null }) =>
  source === "auto" ? (
    <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary" title="Calculated automatically from recorded data">
      <Calculator className="h-3 w-3" aria-hidden /> Calculated
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-[10px] font-medium text-warning-foreground" title="Entered by the founder">
      <PencilLine className="h-3 w-3" aria-hidden /> Manual{updatedAt ? ` · updated ${formatWhen(updatedAt).replace(/ at .*/, "")}` : ""}
    </span>
  );

export const EmptyState = ({ icon: Icon, title, children, action }: { icon: LucideIcon; title: string; children?: React.ReactNode; action?: React.ReactNode }) => (
  <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border p-6 text-center">
    <Icon className="h-6 w-6 text-muted-foreground" aria-hidden />
    <div className="font-medium">{title}</div>
    {children && <p className="max-w-md text-sm text-muted-foreground">{children}</p>}
    {action && <div className="mt-2">{action}</div>}
  </div>
);

export const SectionHeading = ({ id, title, subtitle, actions }: { id: string; title: string; subtitle?: string; actions?: React.ReactNode }) => (
  <div className="flex flex-wrap items-end justify-between gap-3">
    <div>
      <h3 id={id} className="font-display text-lg font-semibold">{title}</h3>
      {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
  </div>
);

// A calculated headline figure (same look as the Analytics cards, plus where it comes from).
export const StatCard = ({ icon: Icon, label, value, hint, tone, loading, children }: {
  icon: LucideIcon; label: string; value: string; hint?: string; tone: string; loading?: boolean; children?: React.ReactNode;
}) => (
  <Card className="glass-card p-5" data-testid={`stat-${label}`}>
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="text-xs text-muted-foreground">{label}</div>
        {loading ? <Skeleton className="mt-2 h-8 w-24" /> : <div className="mt-1 break-words font-display text-xl font-bold sm:text-2xl">{value}</div>}
        {hint && !loading && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
      </div>
      <div className={cn("hidden h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl sm:flex", tone)}>
        <Icon className="h-5 w-5 text-white" aria-hidden />
      </div>
    </div>
    <div className="mt-3 flex flex-wrap items-center gap-2"><SourceBadge source="auto" />{children}</div>
  </Card>
);

export const Bar = ({ pct, tone = "bg-accent", label }: { pct: number; tone?: string; label: string }) => (
  <div className="h-2 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
    <div className={cn("h-full rounded-full transition-all", tone)} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
  </div>
);

const STATE_STYLE: Record<WorkState, string> = {
  pending: "border-border bg-card text-muted-foreground",
  ongoing: "border-primary/30 bg-primary/10 text-primary",
  completed: "border-success/40 bg-success/15 text-success",
  cancelled: "border-border bg-muted text-muted-foreground line-through",
};
export const WorkStatePill = ({ state, overdue }: { state: WorkState; overdue?: boolean }) => (
  <span className="inline-flex items-center gap-1">
    <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-medium", STATE_STYLE[state])} data-state={state}>{WORK_STATE_LABELS[state]}</span>
    {overdue && <span className="rounded-full border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive">Overdue</span>}
  </span>
);

// Up, down or flat, with the difference already formatted.
export const Change = ({ value, text, className }: { value: number | null; text: string; className?: string }) => {
  if (value == null) return null;
  const Icon = value > 0 ? ArrowUpRight : value < 0 ? ArrowDownRight : Minus;
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-xs font-medium", value > 0 ? "text-success" : value < 0 ? "text-destructive" : "text-muted-foreground", className)}>
      <Icon className="h-3.5 w-3.5" aria-hidden />{text}
    </span>
  );
};
