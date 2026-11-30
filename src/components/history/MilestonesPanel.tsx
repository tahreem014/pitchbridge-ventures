import { useEffect, useState } from "react";
import { CheckCircle2, CircleSlash, Flag, ListChecks, Loader2, Milestone, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { formatDay } from "@/lib/agreementCore";
import {
  HISTORY_LIMITS, MILESTONE_STATUS_LABELS, type HistoryMilestone, type IdeaHistory, type MilestoneInput, emptyMilestone, validateMilestone,
} from "@/lib/contributions";
import { formatWhen } from "@/lib/pitchAccess";
import { cn } from "@/lib/utils";

export const AddMilestoneDialog = ({ open, busy, onSubmit, onClose }: {
  open: boolean;
  busy: boolean;
  onSubmit: (form: MilestoneInput) => void;
  onClose: () => void;
}) => {
  const [form, setForm] = useState<MilestoneInput>(emptyMilestone());
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { if (open) { setForm(emptyMilestone()); setProblem(null); } }, [open]);
  const set = <K extends keyof MilestoneInput>(key: K, value: MilestoneInput[K]) => setForm(f => ({ ...f, [key]: value }));
  const submit = () => {
    const p = validateMilestone(form);
    setProblem(p);
    if (!p) onSubmit(form);
  };

  return (
    <Dialog open={open} onOpenChange={o => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Add a milestone or task</DialogTitle>
          <DialogDescription>Participants see it and can link their contributions to it. It cannot be edited later; you can complete or cancel it.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <RadioGroup value={form.kind} onValueChange={v => set("kind", v as MilestoneInput["kind"])} className="flex gap-6">
            <div className="flex items-center gap-2"><RadioGroupItem value="milestone" id="kind-milestone" /><Label htmlFor="kind-milestone">Milestone</Label></div>
            <div className="flex items-center gap-2"><RadioGroupItem value="task" id="kind-task" /><Label htmlFor="kind-task">Task</Label></div>
          </RadioGroup>
          <div className="space-y-1.5">
            <Label htmlFor="milestone-title">Title</Label>
            <Input id="milestone-title" value={form.title} maxLength={HISTORY_LIMITS.title} onChange={e => set("title", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="milestone-description">Description (optional)</Label>
            <Textarea id="milestone-description" rows={3} value={form.description} maxLength={HISTORY_LIMITS.milestoneDescription} onChange={e => set("description", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="milestone-due">Due date (optional)</Label>
            <Input id="milestone-due" type="date" value={form.dueDate} onChange={e => set("dueDate", e.target.value)} />
          </div>
          {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={submit} disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Add</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export const CloseMilestoneDialog = ({ item, outcome, busy, onSubmit, onClose }: {
  item: HistoryMilestone | null;
  outcome: "completed" | "cancelled";
  busy: boolean;
  onSubmit: (note: string) => void;
  onClose: () => void;
}) => {
  const [note, setNote] = useState("");
  useEffect(() => { if (item) setNote(""); }, [item, outcome]);
  const completing = outcome === "completed";
  return (
    <Dialog open={!!item} onOpenChange={o => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{completing ? `Mark "${item?.title}" as completed?` : `Cancel "${item?.title}"?`}</DialogTitle>
          <DialogDescription>
            {completing ? "Participants are told. " : ""}This is recorded with your name and the time, and cannot be undone.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="milestone-note">{completing ? "What was achieved? (optional)" : "Why? (optional)"}</Label>
          <Textarea id="milestone-note" rows={3} value={note} maxLength={HISTORY_LIMITS.closingNote} onChange={e => setNote(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Back</Button>
          <Button onClick={() => onSubmit(note)} disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {completing ? "Mark completed" : "Cancel it"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const STATUS_STYLE = {
  planned: "border-border bg-card text-muted-foreground",
  completed: "border-success/40 bg-success/15 text-success",
  cancelled: "border-border bg-muted text-muted-foreground line-through",
} as const;

export const MilestonesPanel = ({ history, busyId, onAdd, onClose }: {
  history: IdeaHistory;
  busyId: string | null;
  onAdd: () => void;
  onClose: (item: HistoryMilestone, outcome: "completed" | "cancelled") => void;
}) => {
  const { viewer, milestones, contributions } = history;
  const order = { planned: 0, completed: 1, cancelled: 2 } as const;
  const items = [...milestones].sort((a, b) => order[a.status] - order[b.status] || (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || a.createdAt.localeCompare(b.createdAt));
  const linked = (id: string) => contributions.filter(c => c.milestoneId === id && c.status !== "withdrawn" && c.status !== "declined").length;

  return (
    <Card className="glass-card p-6" aria-labelledby="milestones-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="milestones-heading" className="font-display text-lg font-semibold">Milestones and tasks</h3>
          <p className="text-xs text-muted-foreground">Set by the founder. Completing one records who and when; nothing is edited or deleted.</p>
        </div>
        {viewer.isFounder && <Button size="sm" onClick={onAdd}><Plus className="mr-1 h-4 w-4" /> Add milestone or task</Button>}
      </div>

      {items.length === 0 ? (
        <div className="mt-4 flex items-center gap-3 rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
          <Flag className="h-5 w-5 flex-shrink-0" />
          <span>{viewer.isFounder ? "No milestones yet. Add the next goals so participants can link their work to them." : "The founder has not added any milestones yet."}</span>
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {items.map(m => {
            const Icon = m.kind === "task" ? ListChecks : Milestone;
            const count = linked(m.id);
            return (
              <li key={m.id} className="rounded-xl border border-border p-4" data-testid={`milestone-${m.id}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <Icon className="mt-0.5 h-5 w-5 flex-shrink-0 text-primary" aria-hidden />
                    <div className="min-w-0">
                      <div className="font-medium">{m.title}</div>
                      <div className="text-xs text-muted-foreground">
                        {m.kind === "task" ? "Task" : "Milestone"}{m.dueDate ? ` · due ${formatDay(m.dueDate)}` : ""}
                        {count > 0 ? ` · ${count} linked ${count === 1 ? "contribution" : "contributions"}` : ""}
                      </div>
                    </div>
                  </div>
                  <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-medium", STATUS_STYLE[m.status])}>{MILESTONE_STATUS_LABELS[m.status]}</span>
                </div>
                {m.description && <p className="mt-2 whitespace-pre-line text-sm text-muted-foreground">{m.description}</p>}
                {m.closedAt && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    {m.status === "completed" ? "Completed" : "Cancelled"} by {m.closedByName ?? "the founder"} {formatWhen(m.closedAt)}{m.closingNote ? `: ${m.closingNote}` : ""}
                  </p>
                )}
                {viewer.isFounder && m.status === "planned" && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button size="sm" disabled={busyId === m.id} onClick={() => onClose(m, "completed")}><CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Mark completed</Button>
                    <Button size="sm" variant="outline" disabled={busyId === m.id} onClick={() => onClose(m, "cancelled")}><CircleSlash className="mr-1 h-3.5 w-3.5" /> Cancel</Button>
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
