import { useMemo } from "react";
import { Link } from "react-router-dom";
import { Bar as RBar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  Award, BarChart3, CheckCircle2, ClipboardList, FileSignature, HandHeart, Hourglass, ListChecks, Milestone, Play, Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ACCENT, AXIS, CATEGORY_COLORS, GRID, TOOLTIP_STYLE } from "@/components/charts/theme";
import { StatusPill } from "@/components/history/ContributionsPanel";
import { Bar, EmptyState, SectionHeading, SourceBadge, StatCard, WorkStatePill } from "@/components/growth/GrowthBits";
import { formatDay } from "@/lib/agreementCore";
import { CATEGORY_LABELS } from "@/lib/contributions";
import { type GrowthData, type Period, type RoleSection, type WorkItem, isOverdue, myWork, roleSections, todayKey, workState } from "@/lib/growth";

const RoleCard = ({ section }: { section: RoleSection }) => (
  <Card className="glass-card p-6" data-testid={`role-${section.role}`}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h4 className="font-display text-lg font-semibold">{section.title}</h4>
        <p className="text-xs text-muted-foreground">{section.subtitle}</p>
      </div>
      {section.agreementId && (
        <Button asChild size="sm" variant="outline">
          <Link to={`/app/agreements/${section.agreementId}`}><FileSignature className="mr-1 h-3.5 w-3.5" /> Signed {section.signedAt ? formatDay(todayKey(new Date(section.signedAt))) : "agreement"}</Link>
        </Button>
      )}
    </div>
    <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
      {section.metrics.map(m => (
        <div key={m.label} className="rounded-xl border border-border p-3" data-testid={`metric-${m.label}`}>
          <div className="text-xs text-muted-foreground">{m.label}</div>
          <div className="mt-0.5 break-words font-display text-lg font-bold">{m.value}</div>
          {m.hint && <div className="text-[11px] text-muted-foreground">{m.hint}</div>}
        </div>
      ))}
    </div>
    <div className="mt-3"><SourceBadge source="auto" /></div>
    {section.facts.length > 0 && (
      <div className="mt-5">
        <div className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">What you agreed</div>
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {section.facts.map(f => (
            <div key={f.label} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{f.label}</dt>
              <dd className="whitespace-pre-line break-words text-sm">{f.value}</dd>
            </div>
          ))}
        </dl>
      </div>
    )}
    {section.note && <p className="mt-4 rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">{section.note}</p>}
  </Card>
);

const TaskRow = ({ m, today, canStart, busy, onStart }: { m: WorkItem; today: string; canStart: boolean; busy: boolean; onStart: () => void }) => {
  const state = workState(m);
  const late = isOverdue(m, today);
  const closedDay = m.closedAt ? todayKey(new Date(m.closedAt)) : null;
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border p-4" data-testid={`my-work-${m.id}`}>
      <div className="flex min-w-0 items-start gap-2.5">
        {m.kind === "task" ? <ListChecks className="mt-0.5 h-4 w-4 flex-shrink-0 text-primary" aria-hidden /> : <Milestone className="mt-0.5 h-4 w-4 flex-shrink-0 text-primary" aria-hidden />}
        <div className="min-w-0">
          <div className="font-medium leading-snug">{m.title}</div>
          <div className="mt-0.5 text-xs text-muted-foreground">
            {m.kind === "task" ? "Task" : "Milestone"} · deadline {m.dueDate ? <span className={late ? "font-medium text-destructive" : undefined}>{formatDay(m.dueDate)}</span> : "none"}
            {m.status === "completed" && closedDay ? ` · completed ${formatDay(closedDay)}${m.dueDate ? (closedDay <= m.dueDate ? " (on time)" : " (late)") : ""}` : ""}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <WorkStatePill state={state} overdue={late} />
        {canStart && <Button size="sm" variant="outline" disabled={busy} onClick={onStart}><Play className="mr-1 h-3.5 w-3.5" /> Mark as started</Button>}
      </div>
    </li>
  );
};

export const MyContributions = ({ data, userId, ideaId, months, busyId, onStart, now = new Date() }: {
  data: GrowthData;
  userId: string;
  ideaId: string;
  months: Period;
  busyId: string | null;
  onStart: (item: WorkItem) => void;
  now?: Date;
}) => {
  const today = todayKey(now);
  const work = useMemo(() => myWork(userId, data.items, data.contributions, months, now), [userId, data.items, data.contributions, months, now]);
  const sections = roleSections({ userId, isFounder: data.performance.viewer.isFounder, agreements: data.myAgreements, work, items: data.items, contributions: data.contributions }, now);
  const open = work.assigned.filter(m => m.status === "planned");
  const hasProgress = work.byMonth.some(m => m.contributions + m.completed > 0) || work.byMonth.at(-1)?.total;
  const historyLink = `/app/ideas/${ideaId}/history?tab=contributions`;

  return (
    <div className="space-y-8">
      {/* A. Individual performance */}
      <section aria-labelledby="mine-heading" className="space-y-4">
        <SectionHeading id="mine-heading" title="Your performance"
          subtitle="Calculated from the tasks assigned to you, the milestones you helped reach and the contributions you recorded."
          actions={<Button asChild size="sm" variant="outline"><Link to={historyLink}><Plus className="mr-1 h-4 w-4" /> Record a contribution</Link></Button>} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard icon={ClipboardList} label="Assigned to you" value={String(work.summary.total)} tone="bg-gradient-primary"
            hint={work.summary.total ? `${work.summary.ongoing} ongoing · ${work.summary.pending} pending${work.summary.overdue ? ` · ${work.summary.overdue} overdue` : ""}` : "Nothing assigned yet"} />
          <StatCard icon={CheckCircle2} label="Completed" value={work.summary.total ? `${work.summary.completed} of ${work.summary.total}` : "0"} tone="bg-gradient-accent"
            hint={work.summary.onTime + work.summary.late > 0 ? `${work.summary.onTime} on time, ${work.summary.late} late` : "No deadlines reached yet"}>
            {work.summary.total > 0 && <div className="w-full"><Bar pct={work.summary.pct} label="Your assigned work completed" /></div>}
          </StatCard>
          <StatCard icon={HandHeart} label="Contributions that count" value={String(work.counted)} tone="bg-primary"
            hint={`${work.pending} waiting for review${work.declined ? ` · ${work.declined} declined` : ""}`} />
          <StatCard icon={Award} label="Milestones achieved" value={String(work.achieved.length)} tone="bg-accent"
            hint="assigned to you, or reached with your recorded work" />
        </div>
      </section>

      {/* C. Role-based contribution tracking */}
      <section aria-labelledby="role-heading" className="space-y-4">
        <SectionHeading id="role-heading" title="Your role"
          subtitle="What you agreed in your signed agreement, and the measures that fit that role. Different roles are measured differently." />
        {sections.length === 0 ? (
          <EmptyState icon={FileSignature} title="No signed role on this startup">Your role appears here once your agreement on this startup is fully signed.</EmptyState>
        ) : (
          sections.map(s => <RoleCard key={s.key} section={s} />)
        )}
      </section>

      {/* B. Contribution analytics */}
      <section aria-labelledby="my-analytics-heading" className="space-y-4">
        <SectionHeading id="my-analytics-heading" title="Your progress over time" subtitle={`The last ${months} months. The line includes everything you completed before.`} />
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="glass-card p-6 lg:col-span-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h4 className="font-display font-semibold">Completed work by month</h4>
                <p className="mb-4 text-xs text-muted-foreground">Contributions that count, by the date of the work, and your assigned items completed.</p>
              </div>
              <SourceBadge source="auto" />
            </div>
            {hasProgress ? (
              <div role="img" aria-label="Your completed work per month and in total">
                <ResponsiveContainer width="100%" height={240}>
                  <ComposedChart data={work.byMonth} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
                    <XAxis dataKey="label" stroke={AXIS} fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis stroke={AXIS} fontSize={12} tickLine={false} axisLine={false} width={32} allowDecimals={false} />
                    <Tooltip cursor={{ fill: "hsl(var(--muted))" }} contentStyle={TOOLTIP_STYLE} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <RBar dataKey="contributions" name="Contributions" stackId="a" fill={ACCENT} />
                    <RBar dataKey="completed" name="Assigned items completed" stackId="a" fill={CATEGORY_COLORS[2]} radius={[6, 6, 0, 0]} />
                    <Line type="monotone" dataKey="total" name="Running total" stroke={CATEGORY_COLORS[1]} strokeWidth={2} dot={{ r: 3 }} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <EmptyState icon={BarChart3} title="No completed work yet">Your acknowledged contributions and completed tasks will show up here.</EmptyState>
            )}
          </Card>
          <Card className="glass-card p-6">
            <h4 className="font-display font-semibold">By kind of work</h4>
            <p className="mb-4 text-xs text-muted-foreground">Contributions that count, by category.</p>
            {work.byCategory.length ? (
              <div role="img" aria-label="Your contributions by category">
                <ResponsiveContainer width="100%" height={Math.max(120, work.byCategory.length * 40 + 20)}>
                  <BarChart data={work.byCategory} layout="vertical" margin={{ top: 0, right: 24, left: 0, bottom: 0 }}>
                    <XAxis type="number" hide allowDecimals={false} />
                    <YAxis type="category" dataKey="label" width={120} stroke={AXIS} fontSize={11} tickLine={false} axisLine={false} />
                    <Tooltip cursor={{ fill: "hsl(var(--muted))" }} contentStyle={TOOLTIP_STYLE} formatter={(v: number) => [v, "Contributions"]} />
                    <RBar dataKey="count" fill={ACCENT} barSize={16} radius={[0, 6, 6, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Nothing counted yet.</p>
            )}
          </Card>
        </div>
      </section>

      <section aria-labelledby="my-tasks-heading" className="space-y-4">
        <SectionHeading id="my-tasks-heading" title="Your tasks and responsibilities" subtitle="Milestones and tasks the founder assigned to you, open ones first." />
        {work.assigned.length === 0 ? (
          <EmptyState icon={ListChecks} title="Nothing assigned to you">When the founder assigns you a milestone or task, it appears here with its deadline.</EmptyState>
        ) : (
          <ul className="space-y-3">
            {work.assigned.map(m => (
              <TaskRow key={m.id} m={m} today={today} canStart={m.status === "planned" && !m.startedAt} busy={busyId === m.id} onStart={() => onStart(m)} />
            ))}
          </ul>
        )}
        {open.length > 0 && <p className="text-xs text-muted-foreground">Finished something? Record it as a contribution and link it to the task so the founder can review it and mark it completed.</p>}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="achieved-heading" className="space-y-4">
          <SectionHeading id="achieved-heading" title="Milestones achieved" />
          {work.achieved.length === 0 ? (
            <EmptyState icon={Award} title="None yet">Completed milestones and tasks that were yours, or that your acknowledged work was linked to.</EmptyState>
          ) : (
            <ul className="space-y-2">
              {work.achieved.map(m => (
                <li key={m.id} className="flex items-start gap-2.5 rounded-xl border border-border p-3" data-testid={`achieved-${m.id}`}>
                  <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-success" aria-hidden />
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{m.title}</div>
                    <div className="text-xs text-muted-foreground">
                      {m.kind === "task" ? "Task" : "Milestone"} · completed {m.closedAt ? formatDay(todayKey(new Date(m.closedAt))) : ""} · {m.assigneeId === userId ? "assigned to you" : "your work was linked to it"}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="history-heading" className="space-y-4">
          <SectionHeading id="history-heading" title="Your contribution history"
            actions={<Button asChild size="sm" variant="ghost"><Link to={historyLink}>Full history</Link></Button>} />
          {work.contributions.length === 0 ? (
            <EmptyState icon={Hourglass} title="No contributions recorded">Contributions you record on this startup, and the founder's review of each, are listed here.</EmptyState>
          ) : (
            <ul className="space-y-2">
              {work.contributions.map(c => (
                <li key={c.id} className="rounded-xl border border-border p-3" data-testid={`my-contribution-${c.id}`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium">{c.title}</div>
                      <div className="text-xs text-muted-foreground">{CATEGORY_LABELS[c.category]} · {formatDay(c.contributedOn)}</div>
                    </div>
                    <StatusPill status={c.status} />
                  </div>
                  {c.reviewNote && <p className="mt-1 text-xs text-muted-foreground">Founder's note: {c.reviewNote}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};
