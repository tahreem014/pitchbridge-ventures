import { useEffect, useState } from "react";
import { Loader2, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatDay } from "@/lib/agreementCore";
import { HISTORY_LIMITS } from "@/lib/contributions";
import {
  KPI_AUDIENCES, KPI_AUDIENCE_HELP, KPI_AUDIENCE_LABELS, KPI_CATEGORIES, KPI_CATEGORY_LABELS, KPI_LIMITS, KPI_UNITS, KPI_UNIT_LABELS,
  type Kpi, type KpiCategory, type KpiInput, type KpiValue, type TeamMember, type ValueInput, type WorkInput, type WorkItem,
  defaultAudience, emptyKpi, emptyValue, emptyWork, formatKpiValue, kpiToInput, todayKey, validateKpi, validateValue,
} from "@/lib/growth";

const NOBODY = "nobody";

// Adding or editing a KPI (and its goal). The unit cannot change once there are figures.
export const KpiDialog = ({ open, kpi, others, busy, onSubmit, onClose }: {
  open: boolean;
  kpi: Kpi | null;          // null to add a new one
  others: Kpi[];
  busy: boolean;
  onSubmit: (form: KpiInput) => void;
  onClose: () => void;
}) => {
  const [form, setForm] = useState<KpiInput>(emptyKpi());
  const [problem, setProblem] = useState<string | null>(null);
  const [audienceTouched, setAudienceTouched] = useState(false);
  useEffect(() => {
    if (!open) return;
    setForm(kpi ? kpiToInput(kpi) : emptyKpi());
    setProblem(null);
    setAudienceTouched(!!kpi);
  }, [open, kpi]);
  const set = <K extends keyof KpiInput>(key: K, value: KpiInput[K]) => setForm(f => ({ ...f, [key]: value }));
  const setCategory = (category: KpiCategory) => setForm(f => ({
    ...f, category,
    audience: audienceTouched ? f.audience : defaultAudience(category),
    unit: kpi?.values.length ? f.unit : category === "revenue" ? "currency" : f.unit,
  }));
  const unitLocked = !!kpi && kpi.values.length > 0;
  const submit = () => {
    const p = validateKpi(form, others.filter(o => o.id !== kpi?.id));
    setProblem(p);
    if (!p) onSubmit(form);
  };

  return (
    <Dialog open={open} onOpenChange={o => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{kpi ? `Edit "${kpi.name}"` : "Add a KPI"}</DialogTitle>
          <DialogDescription>A business figure you record by hand, such as customers or revenue. Only real figures you enter are shown; nothing is estimated.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="kpi-name">Name</Label>
            <Input id="kpi-name" value={form.name} maxLength={KPI_LIMITS.name} placeholder="Active clinics" onChange={e => set("name", e.target.value)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="kpi-category">Category</Label>
              <Select value={form.category} onValueChange={v => setCategory(v as KpiCategory)}>
                <SelectTrigger id="kpi-category"><SelectValue /></SelectTrigger>
                <SelectContent>{KPI_CATEGORIES.map(c => <SelectItem key={c} value={c}>{KPI_CATEGORY_LABELS[c]}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="kpi-unit">Unit</Label>
              <Select value={form.unit} onValueChange={v => set("unit", v as KpiInput["unit"])} disabled={unitLocked}>
                <SelectTrigger id="kpi-unit"><SelectValue /></SelectTrigger>
                <SelectContent>{KPI_UNITS.map(u => <SelectItem key={u} value={u}>{KPI_UNIT_LABELS[u]}</SelectItem>)}</SelectContent>
              </Select>
              {unitLocked && <p className="text-[11px] text-muted-foreground">The unit cannot change once figures are recorded.</p>}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Who can see it</Label>
            <RadioGroup value={form.audience} onValueChange={v => { setAudienceTouched(true); set("audience", v as KpiInput["audience"]); }} className="space-y-2">
              {KPI_AUDIENCES.map(a => (
                <div key={a} className="flex items-start gap-2">
                  <RadioGroupItem value={a} id={`audience-${a}`} className="mt-0.5" />
                  <Label htmlFor={`audience-${a}`} className="font-normal leading-snug">
                    <span className="font-medium">{KPI_AUDIENCE_LABELS[a]}</span>
                    <span className="block text-xs text-muted-foreground">{KPI_AUDIENCE_HELP[a]}</span>
                  </Label>
                </div>
              ))}
            </RadioGroup>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="kpi-target">Goal (optional)</Label>
              <Input id="kpi-target" inputMode="decimal" value={form.targetValue} placeholder={form.unit === "percent" ? "80" : form.unit === "currency" ? "20000" : "500"} onChange={e => set("targetValue", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="kpi-target-date">Goal date (optional)</Label>
              <Input id="kpi-target-date" type="date" value={form.targetDate} onChange={e => set("targetDate", e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="kpi-description">What it measures (optional)</Label>
            <Textarea id="kpi-description" rows={2} value={form.description} maxLength={KPI_LIMITS.description} onChange={e => set("description", e.target.value)} />
          </div>
          {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={submit} disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {kpi ? "Save changes" : "Add KPI"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

// Recording a figure, or correcting one.
export const ValueDialog = ({ kpi, value, busy, onSubmit, onClose }: {
  kpi: Kpi | null;
  value: KpiValue | null;   // null to add a new figure
  busy: boolean;
  onSubmit: (form: ValueInput) => void;
  onClose: () => void;
}) => {
  const [form, setForm] = useState<ValueInput>(emptyValue());
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!kpi) return;
    setForm(value ? { recordedFor: value.recordedFor, value: String(value.value), note: value.note ?? "" } : emptyValue());
    setProblem(null);
  }, [kpi, value]);
  const set = <K extends keyof ValueInput>(key: K, v: ValueInput[K]) => setForm(f => ({ ...f, [key]: v }));
  const submit = () => {
    if (!kpi) return;
    const p = validateValue(form, kpi, value?.id ?? null);
    setProblem(p);
    if (!p) onSubmit(form);
  };
  return (
    <Dialog open={!!kpi} onOpenChange={o => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{value ? "Correct a figure" : "Record a figure"}: {kpi?.name}</DialogTitle>
          <DialogDescription>Enter the real figure for a date. It is marked as entered by you, with the time you saved it.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="value-date">For the date</Label>
              <Input id="value-date" type="date" max={todayKey()} value={form.recordedFor} onChange={e => set("recordedFor", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="value-number">Value{kpi ? ` (${KPI_UNIT_LABELS[kpi.unit].toLowerCase()})` : ""}</Label>
              <Input id="value-number" inputMode="decimal" value={form.value} onChange={e => set("value", e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="value-note">Note (optional)</Label>
            <Input id="value-note" value={form.note} maxLength={KPI_LIMITS.note} placeholder="Where the figure comes from" onChange={e => set("note", e.target.value)} />
          </div>
          {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={submit} disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Save figure</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

// Every figure of a KPI, newest first, with edit and delete for the founder.
export const FiguresDialog = ({ kpi, busyId, onEdit, onDelete, onClose }: {
  kpi: Kpi | null;
  busyId: string | null;
  onEdit: (value: KpiValue) => void;
  onDelete: (value: KpiValue) => void;
  onClose: () => void;
}) => (
  <Dialog open={!!kpi} onOpenChange={o => { if (!o) onClose(); }}>
    <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
      <DialogHeader>
        <DialogTitle>Figures: {kpi?.name}</DialogTitle>
        <DialogDescription>Every figure entered for this KPI. Correct or remove a figure that was entered by mistake.</DialogDescription>
      </DialogHeader>
      {kpi && kpi.values.length === 0 ? (
        <p className="text-sm text-muted-foreground">No figures recorded yet.</p>
      ) : (
        <ul className="divide-y divide-border">
          {[...(kpi?.values ?? [])].reverse().map(v => (
            <li key={v.id} className="flex items-center justify-between gap-3 py-2.5" data-testid={`figure-${v.recordedFor}`}>
              <div className="min-w-0">
                <div className="font-medium">{kpi && formatKpiValue(v.value, kpi.unit)}</div>
                <div className="text-xs text-muted-foreground">{formatDay(v.recordedFor)}{v.note ? ` · ${v.note}` : ""}</div>
              </div>
              <div className="flex gap-1">
                <Button size="icon" variant="ghost" aria-label={`Correct the figure for ${formatDay(v.recordedFor)}`} disabled={busyId === v.id} onClick={() => onEdit(v)}><Pencil className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" aria-label={`Remove the figure for ${formatDay(v.recordedFor)}`} disabled={busyId === v.id} onClick={() => onDelete(v)}><Trash2 className="h-4 w-4" /></Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <DialogFooter><Button variant="outline" onClick={onClose}>Close</Button></DialogFooter>
    </DialogContent>
  </Dialog>
);

export const ConfirmDialog = ({ open, title, description, confirm, busy, onConfirm, onClose }: {
  open: boolean; title: string; description: string; confirm: string; busy: boolean; onConfirm: () => void; onClose: () => void;
}) => (
  <AlertDialog open={open} onOpenChange={o => { if (!o && !busy) onClose(); }}>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{description}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={busy}>Keep it</AlertDialogCancel>
        <AlertDialogAction disabled={busy} onClick={e => { e.preventDefault(); onConfirm(); }} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {confirm}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
);

const AssigneeSelect = ({ id, team, value, onChange }: { id: string; team: TeamMember[]; value: string; onChange: (v: string) => void }) => (
  <Select value={value || NOBODY} onValueChange={v => onChange(v === NOBODY ? "" : v)}>
    <SelectTrigger id={id}><SelectValue /></SelectTrigger>
    <SelectContent>
      <SelectItem value={NOBODY}>Nobody yet</SelectItem>
      {team.map(m => <SelectItem key={m.userId} value={m.userId}>{m.name} ({m.label})</SelectItem>)}
    </SelectContent>
  </Select>
);

// Adding a milestone or task, optionally for someone on the team. Uses the same records as the history page.
export const AddWorkDialog = ({ open, team, busy, onSubmit, onClose }: {
  open: boolean;
  team: TeamMember[];
  busy: boolean;
  onSubmit: (form: WorkInput) => void;
  onClose: () => void;
}) => {
  const [form, setForm] = useState<WorkInput>(emptyWork());
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { if (open) { setForm(emptyWork()); setProblem(null); } }, [open]);
  const set = <K extends keyof WorkInput>(key: K, value: WorkInput[K]) => setForm(f => ({ ...f, [key]: value }));
  const submit = () => {
    const title = form.title.trim().replace(/\s+/g, " ");
    const p = title.length < 3 || title.length > HISTORY_LIMITS.title ? `Give it a title of 3 to ${HISTORY_LIMITS.title} characters`
      : form.description.trim().length > HISTORY_LIMITS.milestoneDescription ? `The description can have at most ${HISTORY_LIMITS.milestoneDescription} characters`
      : null;
    setProblem(p);
    if (!p) onSubmit(form);
  };
  return (
    <Dialog open={open} onOpenChange={o => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add a milestone or task</DialogTitle>
          <DialogDescription>The title, description and deadline are fixed once added. You can assign it, mark it as started, and complete or cancel it.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <RadioGroup value={form.kind} onValueChange={v => set("kind", v as WorkInput["kind"])} className="flex gap-6">
            <div className="flex items-center gap-2"><RadioGroupItem value="milestone" id="work-kind-milestone" /><Label htmlFor="work-kind-milestone">Milestone</Label></div>
            <div className="flex items-center gap-2"><RadioGroupItem value="task" id="work-kind-task" /><Label htmlFor="work-kind-task">Task</Label></div>
          </RadioGroup>
          <div className="space-y-1.5">
            <Label htmlFor="work-title">Title</Label>
            <Input id="work-title" value={form.title} maxLength={HISTORY_LIMITS.title} onChange={e => set("title", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="work-description">Description (optional)</Label>
            <Textarea id="work-description" rows={3} value={form.description} maxLength={HISTORY_LIMITS.milestoneDescription} onChange={e => set("description", e.target.value)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="work-due">Deadline (optional)</Label>
              <Input id="work-due" type="date" value={form.dueDate} onChange={e => set("dueDate", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="work-assignee">Assigned to</Label>
              <AssigneeSelect id="work-assignee" team={team} value={form.assigneeId} onChange={v => set("assigneeId", v)} />
            </div>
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

export const AssignDialog = ({ item, team, busy, onSubmit, onClose }: {
  item: WorkItem | null;
  team: TeamMember[];
  busy: boolean;
  onSubmit: (assigneeId: string | null) => void;
  onClose: () => void;
}) => {
  const [assignee, setAssignee] = useState("");
  useEffect(() => { if (item) setAssignee(item.assigneeId ?? ""); }, [item]);
  return (
    <Dialog open={!!item} onOpenChange={o => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Assign "{item?.title}"</DialogTitle>
          <DialogDescription>The person you choose is told and sees it under My contributions.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="assign-to">Assigned to</Label>
          <AssigneeSelect id="assign-to" team={team} value={assignee} onChange={setAssignee} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={() => onSubmit(assignee || null)} disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
