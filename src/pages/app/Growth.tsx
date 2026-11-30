import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Building2, Compass, Lightbulb, Lock, RefreshCw, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CloseMilestoneDialog } from "@/components/history/MilestonesPanel";
import { EmptyState } from "@/components/growth/GrowthBits";
import { AddWorkDialog, AssignDialog, ConfirmDialog, FiguresDialog, KpiDialog, ValueDialog } from "@/components/growth/GrowthDialogs";
import { MyContributions } from "@/components/growth/MyContributions";
import { type OverviewActions, StartupOverview } from "@/components/growth/StartupOverview";
import { useAuth } from "@/hooks/useAuth";
import { PARTICIPATION_LABELS, formatDay } from "@/lib/agreementCore";
import { closeMilestone } from "@/lib/contributions";
import {
  type GrowthData, type Kpi, type KpiValue, PERIODS, type Period, type Startup, type WorkItem,
  addWork, assignWork, deleteKpi, deleteValue, fetchGrowth, fetchMyStartups, growthError, isNoAccess, saveKpi, saveValue, startWork,
} from "@/lib/growth";

type Tab = "overview" | "mine";

const roleText = (s: Startup) => [s.isFounder ? "Founder" : null, ...s.roles.map(r => PARTICIPATION_LABELS[r])].filter(Boolean).join(", ");

// Growth & Performance: one startup at a time, for its founder and everyone with a fully signed agreement on it.
const Growth = () => {
  const { user, role } = useAuth();
  const userId = user?.id;
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get("tab") === "mine" ? "mine" : "overview";
  const [months, setMonths] = useState<Period>(6);

  const [startups, setStartups] = useState<Startup[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const chosen = params.get("startup");
  const startup = startups?.find(s => s.id === chosen) ?? startups?.[0] ?? null;
  const ideaId = startup?.id ?? null;

  const [data, setData] = useState<GrowthData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ message: string; noAccess: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // dialogs
  const [kpiDialog, setKpiDialog] = useState<{ kpi: Kpi | null } | null>(null);
  const [valueDialog, setValueDialog] = useState<{ kpi: Kpi; value: KpiValue | null } | null>(null);
  const [figuresOf, setFiguresOf] = useState<string | null>(null);
  const [deletingKpi, setDeletingKpi] = useState<Kpi | null>(null);
  const [deletingValue, setDeletingValue] = useState<KpiValue | null>(null);
  const [addingWork, setAddingWork] = useState(false);
  const [assigning, setAssigning] = useState<WorkItem | null>(null);
  const [closing, setClosing] = useState<{ item: WorkItem; outcome: "completed" | "cancelled" } | null>(null);

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value == null) next.delete(key); else next.set(key, value);
    setParams(next, { replace: true });
  };

  const loadStartups = useCallback(async () => {
    try {
      setStartups(await fetchMyStartups());
      setListError(null);
    } catch (e) {
      setListError(growthError(e));
    }
  }, []);
  useEffect(() => { if (userId) loadStartups(); }, [userId, loadStartups]);

  const load = useCallback(async () => {
    if (!ideaId || !userId) return;
    setLoading(true);
    try {
      setData(await fetchGrowth(ideaId, userId));
      setError(null);
    } catch (e) {
      setData(null);
      setError({ message: growthError(e), noAccess: isNoAccess(e) });
    }
    setLoading(false);
  }, [ideaId, userId]);
  useEffect(() => { setData(null); load(); }, [load]);

  // Runs one change, then reloads so the page shows exactly what the database recorded.
  const act = async (key: string, run: () => Promise<unknown>, done: string) => {
    setBusy(key);
    try {
      await run();
      toast.success(done);
      await load();
      return true;
    } catch (e) {
      toast.error(growthError(e));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const figuresKpi = data?.kpis.find(k => k.id === figuresOf) ?? null;
  const actions: OverviewActions = {
    onAddKpi: () => setKpiDialog({ kpi: null }),
    onEditKpi: kpi => setKpiDialog({ kpi }),
    onDeleteKpi: kpi => setDeletingKpi(kpi),
    onAddValue: kpi => setValueDialog({ kpi, value: null }),
    onShowFigures: kpi => setFiguresOf(kpi.id),
    onAddWork: () => setAddingWork(true),
    onAssign: item => setAssigning(item),
    onStart: item => act(item.id, () => startWork(item.id), "Marked as started"),
    onClose: (item, outcome) => setClosing({ item, outcome }),
  };

  const isEntrepreneur = role === "entrepreneur";

  return (
    <AppShell title="Growth & Performance">
      <div className="mx-auto max-w-6xl animate-fade-in space-y-6 p-4 sm:p-6 md:p-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-display text-2xl font-bold">Growth & Performance</h2>
            <p className="mt-1 text-sm text-muted-foreground">How your startup is doing, and what each person is contributing to it.</p>
          </div>
          {startups && startups.length > 0 && (
            <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              {startups.length > 1 ? (
                <Select value={startup?.id} onValueChange={v => setParam("startup", v)}>
                  <SelectTrigger className="w-full sm:w-72" aria-label="Startup"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {startups.map(s => <SelectItem key={s.id} value={s.id}>{s.companyName ?? s.title} · {roleText(s)}</SelectItem>)}
                  </SelectContent>
                </Select>
              ) : startup && (
                <div className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
                  <Building2 className="h-4 w-4 text-muted-foreground" aria-hidden />
                  <span className="font-medium">{startup.companyName ?? startup.title}</span>
                  <span className="text-muted-foreground">· {roleText(startup)}</span>
                </div>
              )}
              <Select value={String(months)} onValueChange={v => setMonths(Number(v) as Period)}>
                <SelectTrigger className="w-full sm:w-40" aria-label="Period"><SelectValue /></SelectTrigger>
                <SelectContent>{PERIODS.map(p => <SelectItem key={p} value={String(p)}>Last {p} months</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
        </div>

        {listError ? (
          <Card className="glass-card p-10 text-center">
            <div className="font-display text-lg font-semibold">We could not load your startups</div>
            <p className="mt-1 text-sm text-muted-foreground">{listError}</p>
            <Button variant="outline" className="mt-4" onClick={loadStartups}><RefreshCw className="mr-1 h-4 w-4" /> Try again</Button>
          </Card>
        ) : !startups ? (
          <div className="space-y-4"><Skeleton className="h-10 w-72" /><div className="grid gap-4 sm:grid-cols-3"><Skeleton className="h-32" /><Skeleton className="h-32" /><Skeleton className="h-32" /></div></div>
        ) : startups.length === 0 ? (
          <EmptyState icon={TrendingUp} title="No startup to show yet"
            action={isEntrepreneur
              ? <Button asChild><Link to="/app/ideas/new"><Lightbulb className="mr-1 h-4 w-4" /> Submit an idea</Link></Button>
              : <Button asChild variant="outline"><Link to="/app/discover"><Compass className="mr-1 h-4 w-4" /> Discover startups</Link></Button>}>
            {isEntrepreneur
              ? "Your startups appear here once you submit an idea. Then you can add KPIs, goals and milestones and follow the team's progress."
              : "A startup appears here once your agreement with its founder is fully signed. You will then see its progress and your own contributions."}
          </EmptyState>
        ) : error ? (
          <Card className="glass-card p-10 text-center">
            {error.noAccess && <Lock className="mx-auto mb-2 h-6 w-6 text-muted-foreground" aria-hidden />}
            <div className="font-display text-lg font-semibold">{error.noAccess ? "You cannot see this startup's performance" : "We could not load the performance figures"}</div>
            <p className="mt-1 text-sm text-muted-foreground">{error.message}</p>
            {!error.noAccess && <Button variant="outline" className="mt-4" onClick={load}><RefreshCw className="mr-1 h-4 w-4" /> Try again</Button>}
          </Card>
        ) : !data || !userId || !ideaId ? (
          <div className="grid gap-4 sm:grid-cols-3" aria-busy={loading}><Skeleton className="h-32" /><Skeleton className="h-32" /><Skeleton className="h-32" /></div>
        ) : (
          <Tabs value={tab} onValueChange={v => setParam("tab", v === "mine" ? "mine" : null)}>
            <TabsList className="grid w-full grid-cols-2 sm:inline-flex sm:w-auto">
              <TabsTrigger value="overview">Startup overview</TabsTrigger>
              <TabsTrigger value="mine">My contributions</TabsTrigger>
            </TabsList>
            <p className="mt-2 text-[11px] text-muted-foreground">Figures as of {formatDay(data.performance.generatedAt.slice(0, 10) || new Date().toISOString().slice(0, 10))}.</p>
            <TabsContent value="overview" className="mt-4">
              <StartupOverview data={data} months={months} userId={userId} busyId={busy} actions={actions} />
            </TabsContent>
            <TabsContent value="mine" className="mt-4">
              <MyContributions data={data} userId={userId} ideaId={ideaId} months={months} busyId={busy} onStart={actions.onStart} />
            </TabsContent>
          </Tabs>
        )}
      </div>

      {data && ideaId && (
        <>
          <KpiDialog open={!!kpiDialog} kpi={kpiDialog?.kpi ?? null} others={data.kpis} busy={busy === "kpi"}
            onClose={() => setKpiDialog(null)}
            onSubmit={async form => {
              const editing = kpiDialog?.kpi;
              if (await act("kpi", () => saveKpi(ideaId, form, editing?.id), editing ? "KPI updated" : "KPI added")) setKpiDialog(null);
            }} />
          <ValueDialog kpi={valueDialog?.kpi ?? null} value={valueDialog?.value ?? null} busy={busy === "value"}
            onClose={() => setValueDialog(null)}
            onSubmit={async form => {
              if (!valueDialog) return;
              const { kpi, value } = valueDialog;
              if (await act("value", () => saveValue(ideaId, kpi.id, form, value?.id), value ? "Figure corrected" : "Figure recorded")) setValueDialog(null);
            }} />
          <FiguresDialog kpi={figuresKpi} busyId={busy}
            onClose={() => setFiguresOf(null)}
            onEdit={value => figuresKpi && setValueDialog({ kpi: figuresKpi, value })}
            onDelete={value => setDeletingValue(value)} />
          <ConfirmDialog open={!!deletingKpi} busy={busy === "delete-kpi"} confirm="Delete KPI"
            title={`Delete "${deletingKpi?.name}"?`}
            description="The KPI, its goal and all its recorded figures are removed for everyone. This cannot be undone."
            onClose={() => setDeletingKpi(null)}
            onConfirm={async () => { if (deletingKpi && await act("delete-kpi", () => deleteKpi(deletingKpi.id), "KPI deleted")) setDeletingKpi(null); }} />
          <ConfirmDialog open={!!deletingValue} busy={busy === deletingValue?.id} confirm="Remove figure"
            title={deletingValue ? `Remove the figure for ${formatDay(deletingValue.recordedFor)}?` : "Remove the figure?"}
            description="Use this only for a figure entered by mistake. It cannot be undone."
            onClose={() => setDeletingValue(null)}
            onConfirm={async () => { if (deletingValue && await act(deletingValue.id, () => deleteValue(deletingValue.id), "Figure removed")) setDeletingValue(null); }} />
          <AddWorkDialog open={addingWork} team={data.team} busy={busy === "work"}
            onClose={() => setAddingWork(false)}
            onSubmit={async form => { if (await act("work", () => addWork(ideaId, form), form.kind === "task" ? "Task added" : "Milestone added")) setAddingWork(false); }} />
          <AssignDialog item={assigning} team={data.team} busy={!!assigning && busy === assigning.id}
            onClose={() => setAssigning(null)}
            onSubmit={async assignee => { if (assigning && await act(assigning.id, () => assignWork(assigning.id, assignee), assignee ? "Assigned" : "Unassigned")) setAssigning(null); }} />
          <CloseMilestoneDialog item={closing ? { ...closing.item, closedByName: null } : null} outcome={closing?.outcome ?? "completed"}
            busy={!!closing && busy === closing.item.id}
            onClose={() => setClosing(null)}
            onSubmit={async note => {
              if (!closing) return;
              const { item, outcome } = closing;
              if (await act(item.id, () => closeMilestone(item.id, outcome, note), outcome === "completed" ? "Marked as completed" : "Cancelled")) setClosing(null);
            }} />
        </>
      )}
    </AppShell>
  );
};

export default Growth;
