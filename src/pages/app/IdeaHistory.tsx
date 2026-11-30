import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, Flag, GitCommitVertical, HandHeart, Info, Lock, Users } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { KpiCard } from "@/components/charts/kit";
import { OriginCard, OwnershipPanel } from "@/components/history/OriginAndOwnership";
import { TimelinePanel } from "@/components/history/TimelinePanel";
import { ContributionsPanel, RecordContributionDialog, ReviewContributionDialog } from "@/components/history/ContributionsPanel";
import { AddMilestoneDialog, CloseMilestoneDialog, MilestonesPanel } from "@/components/history/MilestonesPanel";
import { useAuth } from "@/hooks/useAuth";
import {
  type ContributionInput, type HistoryContribution, type HistoryMilestone, type IdeaHistory as History, type MilestoneInput,
  OWNERSHIP_NOTICE, addMilestone, closeMilestone, fetchIdeaHistory, historyError, isNoAccess, recordContribution, reviewContribution,
  summarizeHistory, withdrawContribution,
} from "@/lib/contributions";
import { cn } from "@/lib/utils";

type Tab = "overview" | "timeline" | "contributions" | "milestones";
const TABS: Tab[] = ["overview", "timeline", "contributions", "milestones"];

// The contribution history of one idea, for its founder and the people with a fully signed agreement on it.
const IdeaHistory = () => {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab: Tab = TABS.includes(params.get("tab") as Tab) ? (params.get("tab") as Tab) : "overview";
  const setTab = (t: Tab) => setParams(t === "overview" ? {} : { tab: t }, { replace: true });

  const [history, setHistory] = useState<History | null>(null);
  const [error, setError] = useState<{ message: string; noAccess: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [review, setReview] = useState<{ item: HistoryContribution; decision: "acknowledge" | "decline" } | null>(null);
  const [adding, setAdding] = useState(false);
  const [closing, setClosing] = useState<{ item: HistoryMilestone; outcome: "completed" | "cancelled" } | null>(null);

  const load = useCallback(async () => {
    try {
      setHistory(await fetchIdeaHistory(id));
      setError(null);
    } catch (e) {
      setError({ message: historyError(e), noAccess: isNoAccess(e) });
    }
  }, [id]);
  const userId = user?.id;
  useEffect(() => { if (userId) load(); }, [load, userId]);

  // Runs one change, then reloads so the page shows exactly what the database recorded.
  const act = async (key: string, run: () => Promise<unknown>, done: string) => {
    setBusy(key);
    try {
      await run();
      toast.success(done);
      await load();
      return true;
    } catch (e) {
      toast.error(historyError(e));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const submitContribution = async (form: ContributionInput) => {
    const founder = history?.viewer.isFounder;
    if (await act("record", () => recordContribution(id, form), founder ? "Contribution recorded" : "Contribution recorded. The founder has been asked to review it.")) setRecording(false);
  };
  const submitReview = async (note: string) => {
    if (!review) return;
    const { item, decision } = review;
    if (await act(item.id, () => reviewContribution(item.id, decision, note), decision === "acknowledge" ? "Contribution acknowledged" : "Contribution declined")) setReview(null);
  };
  const withdraw = (item: HistoryContribution) => act(item.id, () => withdrawContribution(item.id), "Contribution withdrawn");
  const submitMilestone = async (form: MilestoneInput) => {
    if (await act("milestone", () => addMilestone(id, form), form.kind === "task" ? "Task added" : "Milestone added")) setAdding(false);
  };
  const submitClose = async (note: string) => {
    if (!closing) return;
    const { item, outcome } = closing;
    if (await act(item.id, () => closeMilestone(item.id, outcome, note), outcome === "completed" ? "Marked as completed" : "Cancelled")) setClosing(null);
  };

  const stats = history ? summarizeHistory(history) : null;
  const tabLabels: Record<Tab, string> = { overview: "Creator and ownership", timeline: "Timeline", contributions: "Contributions", milestones: "Milestones" };
  const counts: Partial<Record<Tab, number>> = stats ? { contributions: stats.waiting, milestones: stats.milestonesOpen } : {};

  return (
    <AppShell title="Contribution history">
      <div className="mx-auto max-w-5xl space-y-6 p-6 animate-fade-in md:p-8">
        <Button variant="ghost" size="sm" onClick={() => navigate(-1)}><ArrowLeft className="mr-1 h-4 w-4" /> Back</Button>

        {error ? (
          <Card className="glass-card p-10 text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-accent"><Lock className="h-6 w-6 text-white" /></div>
            <div className="font-display text-xl font-semibold">{error.noAccess ? "This history is private" : "We could not load this history"}</div>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
              {error.noAccess
                ? "Only the founder and people whose agreement on this idea is fully signed can see its contribution history."
                : error.message}
            </p>
            {!error.noAccess && <Button variant="outline" className="mt-4" onClick={load}>Try again</Button>}
          </Card>
        ) : !history || !stats ? (
          <div className="space-y-4" aria-label="Loading">
            <Skeleton className="h-10 w-2/3" />
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-24 rounded-2xl" />)}</div>
            <Skeleton className="h-64 w-full rounded-2xl" />
          </div>
        ) : (
          <>
            <div>
              <h1 className="font-display text-2xl font-bold md:text-3xl">{history.idea.title}</h1>
              <p className="text-sm text-muted-foreground">
                Contribution history ·{" "}
                {history.viewer.isFounder ? "you are the founder" : history.viewer.isParticipant ? "you take part through a signed agreement" : "you created this idea"}
                {" · "}<Link to={`/app/ideas/${history.idea.id}`} className="text-primary hover:underline">Open the idea</Link>
              </p>
            </div>

            <div className="flex items-start gap-2 rounded-xl border border-primary/30 bg-primary/5 p-4 text-sm" role="note">
              <Info className="mt-0.5 h-4 w-4 flex-shrink-0 text-primary" aria-hidden />
              <p>{OWNERSHIP_NOTICE}</p>
            </div>

            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <KpiCard icon={GitCommitVertical} label="Saved versions" value={String(stats.versions)} hint={`${stats.important} marked important`} loading={false} tone="bg-gradient-primary" />
              <KpiCard icon={HandHeart} label="Contributions" value={String(stats.contributions)} hint={`${stats.waiting} waiting for review`} loading={false} tone="bg-gradient-accent" />
              <KpiCard icon={Flag} label="Milestones completed" value={String(stats.milestonesDone)} hint={`${stats.milestonesOpen} still open`} loading={false} tone="bg-accent" />
              <KpiCard icon={Users} label="Participants" value={String(stats.participants)} hint="with a signed agreement" loading={false} tone="bg-gradient-primary" />
            </div>

            <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Contribution history sections">
              {TABS.map(t => (
                <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
                  className={cn("flex-shrink-0 rounded-full border px-4 py-1.5 text-sm transition-colors",
                    tab === t ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted")}>
                  {tabLabels[t]}
                  {counts[t] ? <span className={cn("ml-1.5 text-xs", tab === t ? "text-primary-foreground/80" : "text-muted-foreground")}>{counts[t]}</span> : null}
                </button>
              ))}
            </div>

            {tab === "overview" && (
              <div className="space-y-6">
                <OriginCard origin={history.origin} founderName={history.founder.name} />
                <OwnershipPanel history={history} />
              </div>
            )}
            {tab === "timeline" && <TimelinePanel history={history} />}
            {tab === "contributions" && (
              <ContributionsPanel history={history} busyId={busy} onRecord={() => setRecording(true)}
                onReview={(item, decision) => setReview({ item, decision })} onWithdraw={withdraw} />
            )}
            {tab === "milestones" && (
              <MilestonesPanel history={history} busyId={busy} onAdd={() => setAdding(true)} onClose={(item, outcome) => setClosing({ item, outcome })} />
            )}

            <RecordContributionDialog open={recording} history={history} busy={busy === "record"} onSubmit={submitContribution} onClose={() => setRecording(false)} />
            <ReviewContributionDialog item={review?.item ?? null} decision={review?.decision ?? "acknowledge"} busy={!!review && busy === review.item.id}
              onSubmit={submitReview} onClose={() => setReview(null)} />
            <AddMilestoneDialog open={adding} busy={busy === "milestone"} onSubmit={submitMilestone} onClose={() => setAdding(false)} />
            <CloseMilestoneDialog item={closing?.item ?? null} outcome={closing?.outcome ?? "completed"} busy={!!closing && busy === closing.item.id}
              onSubmit={submitClose} onClose={() => setClosing(null)} />
          </>
        )}
      </div>
    </AppShell>
  );
};

export default IdeaHistory;
