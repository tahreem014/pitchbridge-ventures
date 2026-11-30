import { useMemo, useState } from "react";
import {
  Area, AreaChart, Bar as RBar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import {
  BarChart3, CheckCircle2, CircleSlash, DollarSign, Eye, Flag, Goal, Layers, ListChecks, Lock, Milestone, MoreHorizontal, Play, Plus,
  Rocket, Target, UserPlus, Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ACCENT, AUTO_DOMAIN, AXIS, CATEGORY_COLORS, GRID, TOOLTIP_STYLE } from "@/components/charts/theme";
import { Bar, Change, EmptyState, SectionHeading, SourceBadge, StatCard, WorkStatePill } from "@/components/growth/GrowthBits";
import { PARTICIPATION_LABELS, PARTICIPATION_TYPES, formatDay } from "@/lib/agreementCore";
import {
  ACCESS_LABELS, KPI_AUDIENCE_LABELS, KPI_CATEGORY_LABELS, type GrowthData, type Kpi, type Period, type WorkItem,
  activityByMonth, comparePeriods, formatChange, formatKpiCompact, formatKpiValue, isOverdue, periodStart, sortWork, stageLabel, stageStep,
  summarizeKpi, summarizeWork, todayKey, workState,
} from "@/lib/growth";
import { formatCompactMoney, formatMoney } from "@/lib/portfolio";
import { cn } from "@/lib/utils";

export interface OverviewActions {
  onAddKpi: () => void;
  onEditKpi: (kpi: Kpi) => void;
  onDeleteKpi: (kpi: Kpi) => void;
  onAddValue: (kpi: Kpi) => void;
  onShowFigures: (kpi: Kpi) => void;
  onAddWork: () => void;
  onAssign: (item: WorkItem) => void;
  onStart: (item: WorkItem) => void;
  onClose: (item: WorkItem, outcome: "completed" | "cancelled") => void;
}

const GOAL_LABEL = { met: "Goal met", open: "In progress", missed: "Goal date passed", none: "" } as const;
const GOAL_TONE = { met: "text-success", open: "text-muted-foreground", missed: "text-destructive", none: "" } as const;

// --- KPI card (manual figures) ---
const KpiTile = ({ kpi, months, now, isFounder, actions }: { kpi: Kpi; months: Period; now: Date; isFounder: boolean; actions: OverviewActions }) => {
  const s = summarizeKpi(kpi, months, now);
  return (
    <Card className="glass-card flex flex-col p-5" data-testid={`kpi-${kpi.name}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-xs text-muted-foreground" title={KPI_CATEGORY_LABELS[kpi.category]}>{KPI_CATEGORY_LABELS[kpi.category]}</div>
          <div className="font-medium leading-snug">{kpi.name}</div>
        </div>
        {isFounder && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon" variant="ghost" className="-mr-2 -mt-1 h-8 w-8" aria-label={`Manage ${kpi.name}`}><MoreHorizontal className="h-4 w-4" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => actions.onAddValue(kpi)}>Record a figure</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => actions.onShowFigures(kpi)}>See and correct figures</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => actions.onEditKpi(kpi)}>Edit KPI and goal</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-destructive" onSelect={() => actions.onDeleteKpi(kpi)}>Delete KPI</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {s.latest ? (
        <>
          <div className="mt-2 flex flex-wrap items-baseline gap-x-2">
            <span className="font-display text-2xl font-bold">{formatKpiValue(s.latest.value, kpi.unit)}</span>
            <Change value={s.change} text={s.change != null ? `${formatChange(s.change, kpi.unit)}${s.changePct != null ? ` (${s.changePct > 0 ? "+" : ""}${s.changePct}%)` : ""}` : ""} />
          </div>
          <div className="text-xs text-muted-foreground">
            on {formatDay(s.latest.recordedFor)}{s.previous ? ` · vs ${formatDay(s.previous.recordedFor)}` : ""}
          </div>
        </>
      ) : (
        <div className="mt-2 text-sm text-muted-foreground">No figures recorded yet.</div>
      )}
      {kpi.targetValue != null && (
        <div className="mt-3 space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted-foreground">Goal {formatKpiValue(kpi.targetValue, kpi.unit)}{kpi.targetDate ? ` by ${formatDay(kpi.targetDate)}` : ""}</span>
            <span className={cn("font-medium", GOAL_TONE[s.goal])}>{s.goalPct != null ? `${s.goalPct}%` : ""}</span>
          </div>
          <Bar pct={s.goalPct ?? 0} tone={s.goal === "met" ? "bg-success" : "bg-accent"} label={`Progress towards the ${kpi.name} goal`} />
        </div>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-3">
        <SourceBadge source="manual" updatedAt={s.lastUpdated} />
        {isFounder && (
          <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground" title="Who can see this KPI">
            <Lock className="h-3 w-3" aria-hidden />{KPI_AUDIENCE_LABELS[kpi.audience]}
          </span>
        )}
      </div>
    </Card>
  );
};

// --- KPI trend chart ---
const KpiTrend = ({ kpis, months, now }: { kpis: Kpi[]; months: Period; now: Date }) => {
  const withFigures = kpis.filter(k => k.values.length > 0);
  const [chosen, setChosen] = useState<string>("");
  const kpi = withFigures.find(k => k.id === chosen) ?? withFigures[0];
  if (!kpi) {
    return <EmptyState icon={BarChart3} title="No KPI figures to chart yet">Trends appear here once figures are recorded for a KPI.</EmptyState>;
  }
  const s = summarizeKpi(kpi, months, now);
  const points = [...(s.base ? [s.base] : []), ...s.inPeriod].map(v => ({ key: v.recordedFor, label: formatDay(v.recordedFor), value: v.value }));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Select value={kpi.id} onValueChange={setChosen}>
          <SelectTrigger className="w-full sm:w-64" aria-label="KPI to chart"><SelectValue /></SelectTrigger>
          <SelectContent>{withFigures.map(k => <SelectItem key={k.id} value={k.id}>{k.name}</SelectItem>)}</SelectContent>
        </Select>
        <SourceBadge source="manual" updatedAt={s.lastUpdated} />
      </div>
      {points.length === 0 ? (
        <p className="text-sm text-muted-foreground">No figures in this period. The latest is {s.latest ? `${formatKpiValue(s.latest.value, kpi.unit)} on ${formatDay(s.latest.recordedFor)}` : "missing"}.</p>
      ) : (
        <div role="img" aria-label={`${kpi.name} over time`}>
          <ResponsiveContainer width="100%" height={240}>
            <LineChart data={points} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
              <XAxis dataKey="label" stroke={AXIS} fontSize={12} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={24} />
              <YAxis stroke={AXIS} fontSize={12} tickLine={false} axisLine={false} width={56} domain={AUTO_DOMAIN} tickFormatter={(v: number) => formatKpiCompact(v, kpi.unit)} />
              <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v: number) => [formatKpiValue(v, kpi.unit), kpi.name]} />
              <Line type="monotone" dataKey="value" stroke={ACCENT} strokeWidth={2.5} dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      {s.base && s.periodChange != null && (
        <p className="text-xs text-muted-foreground">
          Since {formatDay(s.base.recordedFor)} (the last figure before this period): <Change value={s.periodChange} text={formatChange(s.periodChange, kpi.unit)} />
        </p>
      )}
    </div>
  );
};

// --- milestone timeline ---
type Filter = "all" | "milestone" | "task";
const MilestoneTimeline = ({ data, userId, busyId, actions, today }: { data: GrowthData; userId: string; busyId: string | null; actions: OverviewActions; today: string }) => {
  const [filter, setFilter] = useState<Filter>("all");
  const isFounder = data.performance.viewer.isFounder;
  const items = sortWork(data.items.filter(m => filter === "all" || m.kind === filter), today);
  const linked = (id: string) => data.contributions.filter(c => c.milestoneId === id && (c.status === "acknowledged" || c.status === "recorded")).length;

  return (
    <div className="space-y-4">
      <ToggleGroup type="single" value={filter} onValueChange={v => v && setFilter(v as Filter)} className="justify-start" aria-label="Show">
        <ToggleGroupItem value="all" size="sm">All</ToggleGroupItem>
        <ToggleGroupItem value="milestone" size="sm">Milestones</ToggleGroupItem>
        <ToggleGroupItem value="task" size="sm">Tasks</ToggleGroupItem>
      </ToggleGroup>
      {items.length === 0 ? (
        <EmptyState icon={Flag} title={filter === "task" ? "No tasks yet" : "No milestones yet"}>
          {isFounder ? "Add the next goals and tasks so the team can see what comes next and link their work to it." : "The founder has not added any yet."}
        </EmptyState>
      ) : (
        <ol className="relative space-y-3 border-l border-border pl-5">
          {items.map(m => {
            const state = workState(m);
            const late = isOverdue(m, today);
            const Icon = m.kind === "task" ? ListChecks : Milestone;
            const count = linked(m.id);
            const canStart = m.status === "planned" && !m.startedAt && (isFounder || m.assigneeId === userId);
            const closedDay = m.closedAt ? todayKey(new Date(m.closedAt)) : null;
            return (
              <li key={m.id} className="relative rounded-xl border border-border bg-card/60 p-4" data-testid={`work-${m.id}`}>
                <span className={cn("absolute -left-[27px] top-5 h-3 w-3 rounded-full border-2 border-background",
                  state === "completed" ? "bg-success" : state === "ongoing" ? "bg-primary" : state === "cancelled" ? "bg-muted-foreground/40" : late ? "bg-destructive" : "bg-muted-foreground")} aria-hidden />
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <Icon className="mt-0.5 h-4 w-4 flex-shrink-0 text-primary" aria-hidden />
                    <div className="min-w-0">
                      <div className="font-medium leading-snug">{m.title}</div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {m.kind === "task" ? "Task" : "Milestone"}
                        {m.assigneeName ? ` · ${m.assigneeId === userId ? "you" : m.assigneeName}` : " · not assigned"}
                        {count > 0 ? ` · ${count} linked ${count === 1 ? "contribution" : "contributions"}` : ""}
                      </div>
                    </div>
                  </div>
                  <WorkStatePill state={state} overdue={late} />
                </div>
                <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <div><dt className="inline">Deadline: </dt><dd className={cn("inline", late && "font-medium text-destructive")}>{m.dueDate ? formatDay(m.dueDate) : "none"}</dd></div>
                  {m.startedAt && <div><dt className="inline">Started: </dt><dd className="inline">{formatDay(todayKey(new Date(m.startedAt)))}</dd></div>}
                  {m.status === "completed" && closedDay && (
                    <div><dt className="inline">Completed: </dt><dd className="inline">{formatDay(closedDay)}{m.dueDate ? (closedDay <= m.dueDate ? " (on time)" : " (late)") : ""}</dd></div>
                  )}
                  {m.status === "cancelled" && closedDay && <div><dt className="inline">Cancelled: </dt><dd className="inline">{formatDay(closedDay)}</dd></div>}
                </dl>
                {m.description && <p className="mt-2 whitespace-pre-line text-sm text-muted-foreground">{m.description}</p>}
                {m.closingNote && <p className="mt-1 text-xs text-muted-foreground">Note: {m.closingNote}</p>}
                {m.status === "planned" && (isFounder || canStart) && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {canStart && <Button size="sm" variant="outline" disabled={busyId === m.id} onClick={() => actions.onStart(m)}><Play className="mr-1 h-3.5 w-3.5" /> Mark as started</Button>}
                    {isFounder && <Button size="sm" variant="outline" disabled={busyId === m.id} onClick={() => actions.onAssign(m)}><UserPlus className="mr-1 h-3.5 w-3.5" /> Assign</Button>}
                    {isFounder && <Button size="sm" disabled={busyId === m.id} onClick={() => actions.onClose(m, "completed")}><CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Mark completed</Button>}
                    {isFounder && <Button size="sm" variant="ghost" disabled={busyId === m.id} onClick={() => actions.onClose(m, "cancelled")}><CircleSlash className="mr-1 h-3.5 w-3.5" /> Cancel</Button>}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
};

// --- the tab ---
export const StartupOverview = ({ data, months, userId, busyId, actions, now = new Date() }: {
  data: GrowthData;
  months: Period;
  userId: string;
  busyId: string | null;
  actions: OverviewActions;
  now?: Date;
}) => {
  const { performance: p, kpis } = data;
  const isFounder = p.viewer.isFounder;
  const today = todayKey(now);
  const work = useMemo(() => summarizeWork(data.items, today), [data.items, today]);
  const milestones = useMemo(() => summarizeWork(data.items.filter(m => m.kind === "milestone"), today), [data.items, today]);
  const tasks = useMemo(() => summarizeWork(data.items.filter(m => m.kind === "task"), today), [data.items, today]);
  const activity = useMemo(() => activityByMonth(data, months * 2, now), [data, months, now]);
  const shown = activity.slice(-months);
  const comparison = comparePeriods(activity, months, { funding: !!p.funding, interest: !!p.interest });
  const stage = stageStep(p.idea.stage);
  const goals = kpis.filter(k => k.targetValue != null);
  const teamParts = PARTICIPATION_TYPES.filter(t => p.team.byType[t]).map(t => `${p.team.byType[t]} ${PARTICIPATION_LABELS[t].toLowerCase()}${(p.team.byType[t] ?? 0) > 1 ? "s" : ""}`);
  const start = periodStart(months, now);
  const periodLabel = `last ${months} months`;
  const fundingPct = p.funding && p.funding.target > 0 ? Math.min(100, Math.round((p.funding.raised / p.funding.target) * 100)) : null;
  const hasActivity = shown.some(m => m.milestones + m.tasks + m.contributions > 0);

  return (
    <div className="space-y-8">
      <p className="flex items-start gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground" data-testid="access-note">
        <Lock className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden /> {ACCESS_LABELS[p.viewer.level]}.
      </p>

      {/* A. Key performance indicators */}
      <section aria-labelledby="kpi-heading" className="space-y-4">
        <SectionHeading id="kpi-heading" title="Key performance indicators"
          subtitle="Calculated figures come from recorded milestones, agreements and pitch activity. Manual figures are entered by the founder."
          actions={isFounder ? <Button size="sm" onClick={actions.onAddKpi}><Plus className="mr-1 h-4 w-4" /> Add KPI</Button> : undefined} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <StatCard icon={Rocket} label="Development stage" value={stageLabel(p.idea.stage) ?? "Not set"} tone="bg-gradient-primary"
            hint={stage ? `Step ${stage.step} of ${stage.of}, from the pitch` : "Set the stage on the pitch"} />
          <StatCard icon={Target} label="Milestone progress" value={`${milestones.pct}%`} tone="bg-gradient-accent"
            hint={milestones.total ? `${milestones.completed} of ${milestones.total} completed${milestones.overdue ? ` · ${milestones.overdue} overdue` : ""}` : "No milestones yet"} />
          <StatCard icon={ListChecks} label="Tasks completed" value={tasks.total ? `${tasks.completed} of ${tasks.total}` : "0"} tone="bg-primary"
            hint={tasks.total ? `${tasks.ongoing} ongoing · ${tasks.pending} pending${tasks.overdue ? ` · ${tasks.overdue} overdue` : ""}` : "No tasks yet"} />
          <StatCard icon={Users} label="Team" value={`${p.team.members + 1} ${p.team.members === 0 ? "person" : "people"}`} tone="bg-accent"
            hint={teamParts.length ? `Founder + ${teamParts.join(", ")}` : "Only the founder so far"} />
          {p.funding && (
            <StatCard icon={DollarSign} label="Funding raised" value={formatMoney(p.funding.raised)} tone="bg-gradient-primary"
              hint={`${p.funding.target > 0 ? `${fundingPct}% of the ${formatMoney(p.funding.target)} goal · ` : ""}${p.funding.committedCount} signed ${p.funding.committedCount === 1 ? "agreement" : "agreements"} with money`}>
              {fundingPct != null && <div className="w-full"><Bar pct={fundingPct} label="Funding raised towards the goal" /></div>}
            </StatCard>
          )}
          {p.interest && (
            <StatCard icon={Eye} label="Pitch interest" value={`${p.interest.views.toLocaleString()} views`} tone="bg-gradient-accent"
              hint={`${p.interest.saves} saves · ${p.interest.proposals} proposals received`} />
          )}
        </div>
        {kpis.length === 0 ? (
          <EmptyState icon={Layers} title="No business KPIs yet"
            action={isFounder ? <Button size="sm" variant="outline" onClick={actions.onAddKpi}><Plus className="mr-1 h-4 w-4" /> Add your first KPI</Button> : undefined}>
            {isFounder
              ? "Add the figures that matter, such as customers, revenue or market reach, and record real values over time. Nothing is filled in for you."
              : "The founder has not shared any business figures with you yet."}
          </EmptyState>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {kpis.map(k => <KpiTile key={k.id} kpi={k} months={months} now={now} isFounder={isFounder} actions={actions} />)}
          </div>
        )}
      </section>

      {/* B. Growth analytics */}
      <section aria-labelledby="growth-heading" className="space-y-4">
        <SectionHeading id="growth-heading" title="Growth analytics" subtitle={`Trends over the ${periodLabel} (since ${formatDay(start)}), and how they compare with the ${months} months before.`} />
        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="glass-card p-6">
            <h4 className="font-display font-semibold">KPI trend</h4>
            <p className="mb-4 text-xs text-muted-foreground">Recorded figures for one KPI, including the last one before the period.</p>
            <KpiTrend kpis={kpis} months={months} now={now} />
          </Card>
          <Card className="glass-card p-6">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h4 className="font-display font-semibold">Recorded progress</h4>
                <p className="mb-4 text-xs text-muted-foreground">Milestones and tasks completed, and contributions recorded, each month.</p>
              </div>
              <SourceBadge source="auto" />
            </div>
            {hasActivity ? (
              <div role="img" aria-label="Completed milestones, tasks and contributions per month">
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={shown} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
                    <XAxis dataKey="label" stroke={AXIS} fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis stroke={AXIS} fontSize={12} tickLine={false} axisLine={false} width={32} allowDecimals={false} />
                    <Tooltip cursor={{ fill: "hsl(var(--muted))" }} contentStyle={TOOLTIP_STYLE} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <RBar dataKey="milestones" name="Milestones" stackId="a" fill={CATEGORY_COLORS[1]} />
                    <RBar dataKey="tasks" name="Tasks" stackId="a" fill={CATEGORY_COLORS[2]} />
                    <RBar dataKey="contributions" name="Contributions" stackId="a" fill={ACCENT} radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <EmptyState icon={BarChart3} title="Nothing recorded in this period">Completed milestones and tasks and acknowledged contributions show up here month by month.</EmptyState>
            )}
          </Card>
          {p.funding && p.funding.committedTotal > 0 && (
            <Card className="glass-card p-6">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h4 className="font-display font-semibold">Money in signed agreements</h4>
                  <p className="mb-4 text-xs text-muted-foreground">By the month each agreement was fully signed. {formatMoney(p.funding.committedTotal)} in total.</p>
                </div>
                <SourceBadge source="auto" />
              </div>
              <div role="img" aria-label="Money in signed agreements per month">
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={shown} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
                    <XAxis dataKey="label" stroke={AXIS} fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis stroke={AXIS} fontSize={12} tickLine={false} axisLine={false} width={52} tickFormatter={(v: number) => formatCompactMoney(v)} />
                    <Tooltip cursor={{ fill: "hsl(var(--muted))" }} contentStyle={TOOLTIP_STYLE} formatter={(v: number) => [formatMoney(v), "Signed"]} />
                    <RBar dataKey="committed" fill={ACCENT} barSize={28} radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          )}
          {p.interest && (
            <Card className="glass-card p-6">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h4 className="font-display font-semibold">Pitch views</h4>
                  <p className="mb-4 text-xs text-muted-foreground">Views of the pitch each month. Visible to founders only.</p>
                </div>
                <SourceBadge source="auto" />
              </div>
              <div role="img" aria-label="Pitch views per month">
                <ResponsiveContainer width="100%" height={220}>
                  <AreaChart data={shown} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="growth-views" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={ACCENT} stopOpacity={0.35} />
                        <stop offset="100%" stopColor={ACCENT} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
                    <XAxis dataKey="label" stroke={AXIS} fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis stroke={AXIS} fontSize={12} tickLine={false} axisLine={false} width={32} allowDecimals={false} />
                    <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v: number) => [v, "Views"]} />
                    <Area type="monotone" dataKey="views" stroke={ACCENT} strokeWidth={2.5} fill="url(#growth-views)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Card>
          )}
        </div>

        <Card className="glass-card p-6">
          <h4 className="font-display font-semibold">This period compared with the one before</h4>
          <p className="mb-4 text-xs text-muted-foreground">Calculated totals for the {periodLabel} against the {months} months before. KPIs compare the latest figure with the last one before the period.</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] text-sm" data-testid="comparison">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Measure</th>
                  <th className="py-2 pr-3 text-right font-medium">Before</th>
                  <th className="py-2 pr-3 text-right font-medium">Now</th>
                  <th className="py-2 text-right font-medium">Change</th>
                </tr>
              </thead>
              <tbody>
                {comparison.map(r => {
                  const fmt = (n: number) => (r.money ? formatMoney(n) : n.toLocaleString());
                  const diff = r.current - r.previous;
                  return (
                    <tr key={r.key} className="border-b border-border/60">
                      <td className="py-2 pr-3">{r.label} <span className="text-[10px] text-muted-foreground">(calculated)</span></td>
                      <td className="py-2 pr-3 text-right tabular-nums">{fmt(r.previous)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{fmt(r.current)}</td>
                      <td className="py-2 text-right"><Change value={diff} text={`${diff > 0 ? "+" : diff < 0 ? "−" : "±"}${fmt(Math.abs(diff))}`} /></td>
                    </tr>
                  );
                })}
                {kpis.map(k => {
                  const s = summarizeKpi(k, months, now);
                  return (
                    <tr key={k.id} className="border-b border-border/60">
                      <td className="py-2 pr-3">{k.name} <span className="text-[10px] text-muted-foreground">(manual)</span></td>
                      <td className="py-2 pr-3 text-right tabular-nums">{s.base ? formatKpiValue(s.base.value, k.unit) : "—"}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{s.latest ? formatKpiValue(s.latest.value, k.unit) : "—"}</td>
                      <td className="py-2 text-right">{s.periodChange != null ? <Change value={s.periodChange} text={formatChange(s.periodChange, k.unit)} /> : <span className="text-xs text-muted-foreground">not enough figures</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="glass-card p-6">
          <h4 className="font-display font-semibold">Progress towards goals</h4>
          <p className="mb-4 text-xs text-muted-foreground">KPI goals set by the founder, and the share of milestones completed.</p>
          <ul className="space-y-4">
            <li className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="font-medium">All milestones and tasks</span>
                <span className="text-xs text-muted-foreground">{work.completed} of {work.total} completed · {work.pct}%</span>
              </div>
              <Bar pct={work.pct} label="Milestones and tasks completed" />
            </li>
            {goals.map(k => {
              const s = summarizeKpi(k, months, now);
              return (
                <li key={k.id} className="space-y-1.5" data-testid={`goal-${k.name}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="font-medium">{k.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {s.latest ? formatKpiValue(s.latest.value, k.unit) : "No figure"} of {formatKpiValue(k.targetValue as number, k.unit)}
                      {k.targetDate ? ` by ${formatDay(k.targetDate)}` : ""} · <span className={GOAL_TONE[s.goal]}>{GOAL_LABEL[s.goal]}</span>
                    </span>
                  </div>
                  <Bar pct={s.goalPct ?? 0} tone={s.goal === "met" ? "bg-success" : s.goal === "missed" ? "bg-destructive" : "bg-accent"} label={`Progress towards the ${k.name} goal`} />
                </li>
              );
            })}
          </ul>
          {goals.length === 0 && (
            <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground"><Goal className="h-4 w-4" aria-hidden />
              {isFounder ? "Give a KPI a goal to track progress towards it here." : "No KPI goals have been shared with you."}
            </p>
          )}
        </Card>
      </section>

      {/* C. Milestone tracking */}
      <section aria-labelledby="milestone-heading" className="space-y-4">
        <SectionHeading id="milestone-heading" title="Milestone tracking"
          subtitle="Objectives and tasks from the startup's records, with deadlines and completion dates. Completed and cancelled items never change."
          actions={isFounder ? <Button size="sm" onClick={actions.onAddWork}><Plus className="mr-1 h-4 w-4" /> Add milestone or task</Button> : undefined} />
        <Card className="glass-card p-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="milestone-summary">
            {[
              { label: "Completed", value: work.completed, tone: "text-success" },
              { label: "Ongoing", value: work.ongoing, tone: "text-primary" },
              { label: "Pending", value: work.pending, tone: "text-foreground" },
              { label: "Overdue", value: work.overdue, tone: work.overdue ? "text-destructive" : "text-foreground" },
            ].map(x => (
              <div key={x.label} className="rounded-xl border border-border p-3">
                <div className="text-xs text-muted-foreground">{x.label}</div>
                <div className={cn("font-display text-2xl font-bold", x.tone)}>{x.value}</div>
              </div>
            ))}
          </div>
          <div className="mt-4 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>Overall progress: {work.pct}%</span>
              <span>{work.onTime + work.late > 0 ? `${work.onTime} of ${work.onTime + work.late} with a deadline finished on time` : "No deadlines reached yet"}</span>
            </div>
            <Bar pct={work.pct} label="Overall milestone progress" />
            {work.next && <p className="text-xs text-muted-foreground">Earliest open deadline: <span className="font-medium text-foreground">{work.next.title}</span> on {formatDay(work.next.dueDate as string)}</p>}
          </div>
          <div className="mt-6">
            <MilestoneTimeline data={data} userId={userId} busyId={busyId} actions={actions} today={today} />
          </div>
        </Card>
      </section>
    </div>
  );
};
