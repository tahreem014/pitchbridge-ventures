import { useEffect, useState } from "react";
import { CheckCircle2, HandHeart, Loader2, Plus, Undo2, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { PersonAvatar } from "@/components/history/HistoryBits";
import { formatDay } from "@/lib/agreementCore";
import {
  CATEGORY_LABELS, CONTRIBUTION_CATEGORIES, CONTRIBUTION_STATUS_LABELS, HISTORY_LIMITS, type ContributionInput, type ContributionStatus,
  type HistoryContribution, type IdeaHistory, emptyContribution, roleLabel, sortContributions, validateContribution,
} from "@/lib/contributions";
import { formatWhen } from "@/lib/pitchAccess";
import { cn } from "@/lib/utils";

const NONE = "none";

const STATUS_TONES: Record<ContributionStatus, string> = {
  pending: "bg-warning/15 text-warning-foreground border-warning/40",
  acknowledged: "bg-success/15 text-success border-success/40",
  declined: "bg-destructive/10 text-destructive border-destructive/40",
  withdrawn: "bg-muted text-muted-foreground border-border",
  recorded: "bg-primary/10 text-primary border-primary/30",
};

export const StatusPill = ({ status }: { status: ContributionStatus }) => (
  <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium", STATUS_TONES[status])} data-status={status}>
    {CONTRIBUTION_STATUS_LABELS[status]}
  </span>
);

// Recording one's own contribution. A participant's waits for the founder's review; the founder's is recorded directly.
export const RecordContributionDialog = ({ open, history, busy, onSubmit, onClose }: {
  open: boolean;
  history: IdeaHistory;
  busy: boolean;
  onSubmit: (form: ContributionInput) => void;
  onClose: () => void;
}) => {
  const [form, setForm] = useState<ContributionInput>(emptyContribution());
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { if (open) { setForm(emptyContribution()); setProblem(null); } }, [open]);
  const set = <K extends keyof ContributionInput>(key: K, value: ContributionInput[K]) => setForm(f => ({ ...f, [key]: value }));
  const openMilestones = history.milestones.filter(m => m.status !== "cancelled");

  const submit = () => {
    const p = validateContribution(form);
    setProblem(p);
    if (!p) onSubmit(form);
  };

  return (
    <Dialog open={open} onOpenChange={o => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Record a contribution</DialogTitle>
          <DialogDescription>
            {history.viewer.isFounder
              ? "Your own contributions are recorded straight away."
              : "The founder will be asked to acknowledge it. It cannot be edited afterwards; you can withdraw it while it waits."}{" "}
            Recording a contribution does not change anyone's ownership or equity.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="contribution-category">Category</Label>
            <Select value={form.category} onValueChange={v => set("category", v as ContributionInput["category"])}>
              <SelectTrigger id="contribution-category"><SelectValue placeholder="Choose a category" /></SelectTrigger>
              <SelectContent>{CONTRIBUTION_CATEGORIES.map(c => <SelectItem key={c} value={c}>{CATEGORY_LABELS[c]}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="contribution-title">Title</Label>
            <Input id="contribution-title" value={form.title} maxLength={HISTORY_LIMITS.title} placeholder="For example: Built the booking API"
              onChange={e => set("title", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="contribution-description">What did you do?</Label>
            <Textarea id="contribution-description" rows={4} value={form.description} maxLength={HISTORY_LIMITS.description}
              onChange={e => set("description", e.target.value)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="contribution-date">Date of the work</Label>
              <Input id="contribution-date" type="date" value={form.contributedOn} onChange={e => set("contributedOn", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="contribution-version">Related idea version (optional)</Label>
              <Select value={form.pitchVersion || NONE} onValueChange={v => set("pitchVersion", v === NONE ? "" : v)}>
                <SelectTrigger id="contribution-version"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>None</SelectItem>
                  {history.versions.map(v => <SelectItem key={v.version} value={String(v.version)}>Version {v.version}{v.note ? `: ${v.note.slice(0, 40)}` : ""}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          {openMilestones.length > 0 && (
            <div className="space-y-1.5">
              <Label htmlFor="contribution-milestone">Related milestone or task (optional)</Label>
              <Select value={form.milestoneId || NONE} onValueChange={v => set("milestoneId", v === NONE ? "" : v)}>
                <SelectTrigger id="contribution-milestone"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>None</SelectItem>
                  {openMilestones.map(m => <SelectItem key={m.id} value={m.id}>{m.title}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={submit} disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Record contribution</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

// The founder acknowledges (the work was done) or declines (with a reason) a participant's contribution.
export const ReviewContributionDialog = ({ item, decision, busy, onSubmit, onClose }: {
  item: HistoryContribution | null;
  decision: "acknowledge" | "decline";
  busy: boolean;
  onSubmit: (note: string) => void;
  onClose: () => void;
}) => {
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { if (item) { setNote(""); setProblem(null); } }, [item, decision]);
  const declining = decision === "decline";

  const submit = () => {
    if (declining && note.trim().length < 3) { setProblem("Say why you are declining the contribution"); return; }
    onSubmit(note);
  };

  return (
    <Dialog open={!!item} onOpenChange={o => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{declining ? "Decline this contribution?" : "Acknowledge this contribution?"}</DialogTitle>
          <DialogDescription>
            {declining
              ? `${item?.contributorName ?? "The contributor"} will be told, with your reason. The contribution stays in the history as declined.`
              : `You confirm that ${item?.contributorName ?? "they"} did this work. It gives them no ownership, equity or other rights; only a signed agreement can.`}
          </DialogDescription>
        </DialogHeader>
        {item && <p className="rounded-lg bg-muted/50 p-3 text-sm"><span className="font-medium">{item.title}: </span>{item.description}</p>}
        <div className="space-y-1.5">
          <Label htmlFor="review-note">{declining ? "Reason" : "Note (optional)"}</Label>
          <Textarea id="review-note" rows={3} value={note} maxLength={HISTORY_LIMITS.reviewNote} onChange={e => setNote(e.target.value)} />
          {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={submit} disabled={busy} className={declining ? "bg-destructive text-destructive-foreground hover:bg-destructive/90" : undefined}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {declining ? "Decline" : "Acknowledge"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

type Filter = "all" | "waiting" | "counted" | "closed";
const FILTERS: { key: Filter; label: string; test: (c: HistoryContribution) => boolean }[] = [
  { key: "all", label: "All", test: () => true },
  { key: "waiting", label: "Waiting for review", test: c => c.status === "pending" },
  { key: "counted", label: "Acknowledged or recorded", test: c => c.status === "acknowledged" || c.status === "recorded" },
  { key: "closed", label: "Declined or withdrawn", test: c => c.status === "declined" || c.status === "withdrawn" },
];

export const ContributionsPanel = ({ history, busyId, onRecord, onReview, onWithdraw }: {
  history: IdeaHistory;
  busyId: string | null;
  onRecord: () => void;
  onReview: (item: HistoryContribution, decision: "acknowledge" | "decline") => void;
  onWithdraw: (item: HistoryContribution) => void;
}) => {
  const [filter, setFilter] = useState<Filter>("all");
  const { viewer } = history;
  const milestoneTitle = (id: string | null) => history.milestones.find(m => m.id === id)?.title;
  const items = sortContributions(history.contributions, viewer.isFounder).filter(FILTERS.find(f => f.key === filter)!.test);

  return (
    <Card className="glass-card p-6" aria-labelledby="contributions-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="contributions-heading" className="font-display text-lg font-semibold">Participant contributions</h3>
          <p className="text-xs text-muted-foreground">Each person records their own work. Records cannot be edited or deleted, so the history stays honest.</p>
        </div>
        {viewer.canContribute && <Button size="sm" onClick={onRecord}><Plus className="mr-1 h-4 w-4" /> Record a contribution</Button>}
      </div>

      <div className="mt-4 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Filter contributions">
        {FILTERS.map(f => (
          <button key={f.key} type="button" role="tab" aria-selected={filter === f.key} onClick={() => setFilter(f.key)}
            className={cn("flex-shrink-0 rounded-full border px-3 py-1 text-xs transition-colors",
              filter === f.key ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted")}>
            {f.label}
          </button>
        ))}
      </div>

      {items.length === 0 ? (
        <div className="mt-4 flex items-center gap-3 rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
          <HandHeart className="h-5 w-5 flex-shrink-0" />
          <span>{history.contributions.length === 0 ? "No contributions recorded yet." : "No contributions match this filter."}</span>
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {items.map(c => {
            const canReview = viewer.isFounder && !c.isYours && c.status === "pending";
            const canWithdraw = c.isYours && c.status === "pending";
            const busy = busyId === c.id;
            return (
              <li key={c.id} className={cn("rounded-xl border border-border p-4", c.status === "withdrawn" && "opacity-70")} data-testid={`contribution-${c.id}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <PersonAvatar name={c.contributorName} url={null} className="h-9 w-9" />
                    <div className="min-w-0">
                      <div className="font-medium">{c.title}</div>
                      <div className="text-xs text-muted-foreground">
                        {c.contributorName}{c.isYours ? " (you)" : ""} · {roleLabel(c.contributorRole)} · {CATEGORY_LABELS[c.category]}
                      </div>
                    </div>
                  </div>
                  <StatusPill status={c.status} />
                </div>
                <p className="mt-2 whitespace-pre-line text-sm text-muted-foreground">{c.description}</p>
                <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                  <Badge variant="outline">Work done {formatDay(c.contributedOn)}</Badge>
                  <Badge variant="outline">Recorded {formatWhen(c.createdAt)}</Badge>
                  {c.pitchVersion != null && <Badge variant="outline">Idea version {c.pitchVersion}</Badge>}
                  {milestoneTitle(c.milestoneId) && <Badge variant="outline">Milestone: {milestoneTitle(c.milestoneId)}</Badge>}
                </div>
                {(c.reviewedAt || c.withdrawnAt) && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    {c.withdrawnAt
                      ? `Withdrawn ${formatWhen(c.withdrawnAt)}`
                      : `${c.status === "acknowledged" ? "Acknowledged" : "Declined"} by ${c.reviewedByName ?? "the founder"} ${formatWhen(c.reviewedAt!)}${c.reviewNote ? `: "${c.reviewNote}"` : ""}`}
                  </p>
                )}
                {(canReview || canWithdraw) && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {canReview && (
                      <>
                        <Button size="sm" disabled={busy} onClick={() => onReview(c, "acknowledge")}><CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Acknowledge</Button>
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => onReview(c, "decline")}><XCircle className="mr-1 h-3.5 w-3.5" /> Decline</Button>
                      </>
                    )}
                    {canWithdraw && (
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => onWithdraw(c)}>
                        {busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Undo2 className="mr-1 h-3.5 w-3.5" />} Withdraw
                      </Button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
};
