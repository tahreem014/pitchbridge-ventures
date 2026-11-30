import { KeyboardEvent, ReactNode } from "react";
import { toast } from "sonner";
import { Plus, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  AchievementItem, cleanSkills, EducationItem, emptyAchievement, emptyEducation, emptyExperience, ExperienceItem,
  MAX_ACHIEVEMENTS, MAX_EDUCATION, MAX_EXPERIENCE, MAX_SKILLS, MAX_SKILL_LENGTH,
} from "@/lib/microsite";

// Form pieces shared by the microsite editor and the pitch form's presenter section, so a person's
// skills, experience, education and achievements are entered the same way everywhere.

export const Field = ({ id, label, hint, className, children }: { id: string; label: string; hint?: string; className?: string; children: ReactNode }) => (
  <div className={className}>
    <Label htmlFor={id}>{label}</Label>
    <div className="mt-1.5">{children}</div>
    {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
  </div>
);

// A list of entries (jobs, degrees, achievements, team members) that can be added to and removed from.
export function EntryList<T>({ items, max, addLabel, makeEmpty, onChange, render }: {
  items: T[]; max: number; addLabel: string; makeEmpty: () => T; onChange: (next: T[]) => void;
  render: (item: T, index: number, patch: (change: Partial<T>) => void) => ReactNode;
}) {
  return (
    <>
      {items.map((item, index) => (
        <div key={index} className="rounded-xl border border-border p-4 space-y-3 bg-background/50">
          {render(item, index, change => onChange(items.map((it, i) => (i === index ? { ...it, ...change } : it))))}
          <div className="flex justify-end">
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange(items.filter((_, i) => i !== index))}>
              <Trash2 className="h-3.5 w-3.5 mr-1.5" /> Remove
            </Button>
          </div>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" disabled={items.length >= max} onClick={() => onChange([...items, makeEmpty()])}>
        <Plus className="h-3.5 w-3.5 mr-1.5" /> {addLabel}
      </Button>
      {items.length >= max && <p className="text-xs text-muted-foreground">You can add up to {max}.</p>}
    </>
  );
}

// Skills as removable tags. The half-typed skill is owned by the parent, so a save can still include it.
export const SkillsEditor = ({ skills, onChange, draft, onDraftChange }: {
  skills: string[]; onChange: (next: string[]) => void; draft: string; onDraftChange: (value: string) => void;
}) => {
  const add = () => {
    const next = cleanSkills([...skills, draft]);
    if (next.length === skills.length && draft.trim()) {
      toast.error(skills.length >= MAX_SKILLS ? `You can list up to ${MAX_SKILLS} skills.` : "That skill is already on your list.");
      return;
    }
    onChange(next);
    onDraftChange("");
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); }
  };
  return (
    <>
      <div className="flex gap-2">
        <Input
          aria-label="Add a skill" value={draft} maxLength={MAX_SKILL_LENGTH} placeholder="e.g. Product strategy"
          onChange={e => onDraftChange(e.target.value)} onKeyDown={onKey}
        />
        <Button type="button" variant="outline" onClick={add} disabled={!draft.trim()}><Plus className="h-4 w-4 mr-1" /> Add</Button>
      </div>
      {skills.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Your skills">
          {skills.map(skill => (
            <li key={skill}>
              <Badge variant="secondary" className="gap-1 pr-1 font-medium">
                {skill}
                <button type="button" aria-label={`Remove ${skill}`} className="rounded-full p-0.5 hover:bg-foreground/10" onClick={() => onChange(skills.filter(s => s !== skill))}>
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </>
  );
};

const digits = (value: string) => value.replace(/\D/g, "");

export const ExperienceEditor = ({ items, onChange, idPrefix = "" }: { items: ExperienceItem[]; onChange: (next: ExperienceItem[]) => void; idPrefix?: string }) => (
  <EntryList<ExperienceItem>
    items={items} max={MAX_EXPERIENCE} addLabel="Add experience" makeEmpty={emptyExperience} onChange={onChange}
    render={(item, i, change) => (
      <div className="grid sm:grid-cols-2 gap-3">
        <Field id={`${idPrefix}exp-role-${i}`} label="Role"><Input id={`${idPrefix}exp-role-${i}`} maxLength={120} value={item.role} onChange={e => change({ role: e.target.value })} /></Field>
        <Field id={`${idPrefix}exp-org-${i}`} label="Organization"><Input id={`${idPrefix}exp-org-${i}`} maxLength={120} value={item.organization} onChange={e => change({ organization: e.target.value })} /></Field>
        <Field id={`${idPrefix}exp-start-${i}`} label="From (year)"><Input id={`${idPrefix}exp-start-${i}`} inputMode="numeric" maxLength={4} placeholder="2019" value={item.start_year} onChange={e => change({ start_year: digits(e.target.value) })} /></Field>
        <Field id={`${idPrefix}exp-end-${i}`} label="To (year)" hint="Leave empty if this is your current role."><Input id={`${idPrefix}exp-end-${i}`} inputMode="numeric" maxLength={4} placeholder="Present" value={item.end_year} onChange={e => change({ end_year: digits(e.target.value) })} /></Field>
        <Field id={`${idPrefix}exp-desc-${i}`} label="What you did" className="sm:col-span-2"><Textarea id={`${idPrefix}exp-desc-${i}`} rows={3} maxLength={600} value={item.description} onChange={e => change({ description: e.target.value })} /></Field>
      </div>
    )}
  />
);

export const EducationEditor = ({ items, onChange, idPrefix = "" }: { items: EducationItem[]; onChange: (next: EducationItem[]) => void; idPrefix?: string }) => (
  <EntryList<EducationItem>
    items={items} max={MAX_EDUCATION} addLabel="Add education" makeEmpty={emptyEducation} onChange={onChange}
    render={(item, i, change) => (
      <div className="grid sm:grid-cols-2 gap-3">
        <Field id={`${idPrefix}edu-school-${i}`} label="School or university" className="sm:col-span-2"><Input id={`${idPrefix}edu-school-${i}`} maxLength={160} value={item.school} onChange={e => change({ school: e.target.value })} /></Field>
        <Field id={`${idPrefix}edu-degree-${i}`} label="Degree"><Input id={`${idPrefix}edu-degree-${i}`} maxLength={120} placeholder="BSc" value={item.degree} onChange={e => change({ degree: e.target.value })} /></Field>
        <Field id={`${idPrefix}edu-field-${i}`} label="Field of study"><Input id={`${idPrefix}edu-field-${i}`} maxLength={120} placeholder="Computer Science" value={item.field} onChange={e => change({ field: e.target.value })} /></Field>
        <Field id={`${idPrefix}edu-start-${i}`} label="From (year)"><Input id={`${idPrefix}edu-start-${i}`} inputMode="numeric" maxLength={4} placeholder="2016" value={item.start_year} onChange={e => change({ start_year: digits(e.target.value) })} /></Field>
        <Field id={`${idPrefix}edu-end-${i}`} label="To (year)"><Input id={`${idPrefix}edu-end-${i}`} inputMode="numeric" maxLength={4} placeholder="2020" value={item.end_year} onChange={e => change({ end_year: digits(e.target.value) })} /></Field>
      </div>
    )}
  />
);

export const AchievementsEditor = ({ items, onChange, idPrefix = "", addLabel = "Add achievement", titlePlaceholder }: {
  items: AchievementItem[]; onChange: (next: AchievementItem[]) => void; idPrefix?: string; addLabel?: string; titlePlaceholder?: string;
}) => (
  <EntryList<AchievementItem>
    items={items} max={MAX_ACHIEVEMENTS} addLabel={addLabel} makeEmpty={emptyAchievement} onChange={onChange}
    render={(item, i, change) => (
      <div className="space-y-3">
        <Field id={`${idPrefix}ach-title-${i}`} label="Title"><Input id={`${idPrefix}ach-title-${i}`} maxLength={160} placeholder={titlePlaceholder} value={item.title} onChange={e => change({ title: e.target.value })} /></Field>
        <Field id={`${idPrefix}ach-desc-${i}`} label="Details"><Textarea id={`${idPrefix}ach-desc-${i}`} rows={2} maxLength={600} value={item.description} onChange={e => change({ description: e.target.value })} /></Field>
      </div>
    )}
  />
);
