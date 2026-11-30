import { ReactNode } from "react";
import { PARTICIPATION_ICONS } from "@/components/proposals/ParticipationBadge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { REPAYMENT_LABELS, Repayment } from "@/lib/agreementCore";
import {
  FormErrors, INVESTMENT_FORMS, INVESTMENT_FORM_LABELS, IP_CHOICES, IP_LABELS, InvestmentForm, IpOwnership, LIMITS, PARTICIPATION_HELP,
  PARTICIPATION_LABELS, PARTICIPATION_TYPES, ParticipationForm, ParticipationType,
} from "@/lib/participation";
import { cn } from "@/lib/utils";

// The four ways to take part. Shown first in the proposal dialog.
export const ParticipationTypePicker = ({ value, onChange }: { value: ParticipationType; onChange: (type: ParticipationType) => void }) => (
  <RadioGroup value={value} onValueChange={v => onChange(v as ParticipationType)} aria-label="How do you want to take part?" className="grid grid-cols-2 gap-2">
    {PARTICIPATION_TYPES.map(type => {
      const Icon = PARTICIPATION_ICONS[type];
      const selected = value === type;
      return (
        <Label
          key={type} htmlFor={`participation-${type}`}
          className={cn("flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 font-normal transition-colors", selected ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-border hover:bg-muted/50")}
        >
          <RadioGroupItem id={`participation-${type}`} value={type} className="mt-0.5" />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 font-semibold text-foreground"><Icon className="h-3.5 w-3.5 text-primary" />{PARTICIPATION_LABELS[type]}</span>
            <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{PARTICIPATION_HELP[type].summary}</span>
          </span>
        </Label>
      );
    })}
  </RadioGroup>
);

const Field = ({ id, label, optional, hint, error, children }: { id: string; label: string; optional?: boolean; hint?: string; error?: string; children: ReactNode }) => (
  <div>
    <Label htmlFor={id}>{label}{optional && <span className="font-normal text-muted-foreground"> (optional)</span>}</Label>
    <div className="mt-1.5">{children}</div>
    {hint && !error && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
  </div>
);

const MoneyInput = ({ id, value, onChange, invalid, placeholder }: { id: string; value: string; onChange: (v: string) => void; invalid: boolean; placeholder?: string }) => (
  <div className="relative">
    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">$</span>
    <Input id={id} type="number" inputMode="decimal" min="0" step="any" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} className="pl-7" aria-invalid={invalid} />
  </div>
);

const PercentInput = ({ id, value, onChange, invalid, placeholder }: { id: string; value: string; onChange: (v: string) => void; invalid: boolean; placeholder?: string }) => (
  <div className="relative">
    <Input id={id} type="number" inputMode="decimal" min="0" max="100" step="any" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} className="pr-8" aria-invalid={invalid} />
    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">%</span>
  </div>
);

// The terms for one participation type. Labels never change between proposing and countering, so both people read
// the same words. `idPrefix` keeps ids unique when two forms could be on screen.
export const ParticipationFields = ({ form, errors, onChange, idPrefix = "proposal" }: {
  form: ParticipationForm;
  errors: FormErrors;
  onChange: (patch: Partial<ParticipationForm>) => void;
  idPrefix?: string;
}) => {
  const id = (name: string) => `${idPrefix}-${name}`;
  const area = (key: keyof ParticipationForm, name: string, max: number, placeholder?: string, rows = 3) => (
    <Textarea id={id(name)} rows={rows} maxLength={max} value={String(form[key])} placeholder={placeholder} aria-invalid={!!errors[key]}
      onChange={e => onChange({ [key]: e.target.value } as Partial<ParticipationForm>)} />
  );

  if (form.type === "investor") {
    return (
      <div className="space-y-4">
        <fieldset>
          <legend className="text-sm font-medium">Form of investment</legend>
          <RadioGroup value={form.investmentForm} onValueChange={v => onChange({ investmentForm: v as InvestmentForm })} className="mt-1.5 grid grid-cols-3 gap-2">
            {INVESTMENT_FORMS.map(f => (
              <Label key={f} htmlFor={id(`form-${f}`)} className={cn("flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs font-normal", form.investmentForm === f ? "border-primary bg-primary/5" : "border-border")}>
                <RadioGroupItem id={id(`form-${f}`)} value={f} /> {INVESTMENT_FORM_LABELS[f]}
              </Label>
            ))}
          </RadioGroup>
        </fieldset>
        <Field id={id("amount")} label="Investment amount (USD)" error={errors.amount}>
          <MoneyInput id={id("amount")} value={form.amount} onChange={amount => onChange({ amount })} invalid={!!errors.amount} placeholder="50,000" />
        </Field>
        {form.investmentForm === "equity" && (
          <Field id={id("equity")} label="Equity requested" optional error={errors.equity}>
            <PercentInput id={id("equity")} value={form.equity} onChange={equity => onChange({ equity })} invalid={!!errors.equity} placeholder="8" />
          </Field>
        )}
        {form.investmentForm === "loan" && (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field id={id("interest")} label="Interest (% a year)" error={errors.interestRate}>
              <Input id={id("interest")} type="number" inputMode="decimal" min={0} max={100} step="any" value={form.interestRate} onChange={e => onChange({ interestRate: e.target.value })} aria-invalid={!!errors.interestRate} />
            </Field>
            <Field id={id("months")} label="Length (months)" error={errors.termMonths}>
              <Input id={id("months")} type="number" inputMode="numeric" min={1} max={120} step={1} value={form.termMonths} onChange={e => onChange({ termMonths: e.target.value })} aria-invalid={!!errors.termMonths} />
            </Field>
            <Field id={id("repayment")} label="Repayment" error={errors.repayment}>
              <Select value={form.repayment || undefined} onValueChange={v => onChange({ repayment: v as Repayment })}>
                <SelectTrigger id={id("repayment")}><SelectValue placeholder="Choose" /></SelectTrigger>
                <SelectContent>{(Object.keys(REPAYMENT_LABELS) as Repayment[]).map(r => <SelectItem key={r} value={r}>{REPAYMENT_LABELS[r]}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
          </div>
        )}
        {form.investmentForm === "revenue_share"
          ? <Field id={id("returns")} label="Revenue share terms" error={errors.expectedReturns}>{area("expectedReturns", "returns", LIMITS.returns, "5% of monthly revenue for 24 months, paid on the 5th of each month.")}</Field>
          : <Field id={id("returns")} label="Expected returns" optional error={errors.expectedReturns}>{area("expectedReturns", "returns", LIMITS.returns, "For example, a 3x return within five years.", 2)}</Field>}
        <Field id={id("conditions")} label="Conditions" optional error={errors.conditions}>{area("conditions", "conditions", LIMITS.conditions, "Reporting, board seat, milestones…", 2)}</Field>
      </div>
    );
  }

  if (form.type === "equity_holder") {
    return (
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id={id("equity")} label="Equity percentage" error={errors.equity}>
            <PercentInput id={id("equity")} value={form.equity} onChange={equity => onChange({ equity })} invalid={!!errors.equity} placeholder="5" />
          </Field>
          <Field id={id("amount")} label="Price (USD)" optional hint="Leave empty if no price is paid." error={errors.amount}>
            <MoneyInput id={id("amount")} value={form.amount} onChange={amount => onChange({ amount })} invalid={!!errors.amount} />
          </Field>
        </div>
        <Field id={id("rights")} label="Ownership rights" error={errors.ownershipRights}>{area("ownershipRights", "rights", LIMITS.longText, "Ordinary shares with voting rights on major decisions…")}</Field>
        <Field id={id("conditions")} label="Conditions" optional error={errors.conditions}>{area("conditions", "conditions", LIMITS.conditions, "Lock-up period, right of first refusal…", 2)}</Field>
      </div>
    );
  }

  if (form.type === "co_founder") {
    return (
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id={id("role")} label="Role title" error={errors.roleTitle}>
            <Input id={id("role")} maxLength={LIMITS.roleTitle} value={form.roleTitle} onChange={e => onChange({ roleTitle: e.target.value })} placeholder="CTO" aria-invalid={!!errors.roleTitle} />
          </Field>
          <Field id={id("time")} label="Time commitment" optional error={errors.timeCommitment}>
            <Input id={id("time")} maxLength={LIMITS.timeCommitment} value={form.timeCommitment} onChange={e => onChange({ timeCommitment: e.target.value })} placeholder="Full time" />
          </Field>
        </div>
        <Field id={id("responsibilities")} label="Responsibilities" error={errors.responsibilities}>{area("responsibilities", "responsibilities", LIMITS.longText, "Build and run the product and the engineering team…")}</Field>
        <Field id={id("decisions")} label="Decision-making rights" optional error={errors.decisionRights}>{area("decisionRights", "decisions", LIMITS.longText, "Final say on technology; joint decisions on hiring and fundraising…", 2)}</Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id={id("equity")} label="Equity" optional hint="Only if you both agree. Nothing is given automatically." error={errors.equity}>
            <PercentInput id={id("equity")} value={form.equity} onChange={equity => onChange({ equity })} invalid={!!errors.equity} />
          </Field>
          <Field id={id("vesting")} label="Vesting" optional error={errors.vesting}>
            <Input id={id("vesting")} maxLength={LIMITS.vesting} value={form.vesting} onChange={e => onChange({ vesting: e.target.value })} placeholder="4 years, 1-year cliff" />
          </Field>
        </div>
        <Field id={id("exit")} label="Expectations and exit conditions" optional error={errors.exitConditions}>{area("exitConditions", "exit", LIMITS.longText, "What happens to equity and responsibilities if a co-founder leaves…", 2)}</Field>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Field id={id("services")} label="Services" error={errors.services}>{area("services", "services", LIMITS.longText, "Design and build the Android app…")}</Field>
      <Field id={id("deliverables")} label="Deliverables" error={errors.deliverables}>{area("deliverables", "deliverables", LIMITS.longText, "Figma designs, source code, a test build…", 2)}</Field>
      <Field id={id("timeline")} label="Deadline or timeline" error={errors.timeline}>
        <Input id={id("timeline")} maxLength={LIMITS.timeline} value={form.timeline} onChange={e => onChange({ timeline: e.target.value })} placeholder="6 weeks from signing" aria-invalid={!!errors.timeline} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
        <Field id={id("pay")} label="Fee (USD)" optional error={errors.compensationAmount}>
          <MoneyInput id={id("pay")} value={form.compensationAmount} onChange={compensationAmount => onChange({ compensationAmount })} invalid={!!errors.compensationAmount} />
        </Field>
        <Field id={id("compensation")} label="Compensation terms" error={errors.compensationTerms}>
          <Input id={id("compensation")} maxLength={LIMITS.compensation} value={form.compensationTerms} onChange={e => onChange({ compensationTerms: e.target.value })} placeholder="Half on start, half on delivery" aria-invalid={!!errors.compensationTerms} />
        </Field>
      </div>
      <fieldset>
        <legend className="text-sm font-medium">Who owns the work</legend>
        <RadioGroup value={form.ipOwnership} onValueChange={v => onChange({ ipOwnership: v as IpOwnership })} className="mt-1.5 space-y-1.5">
          {IP_CHOICES.map(choice => (
            <Label key={choice} htmlFor={id(`ip-${choice}`)} className="flex cursor-pointer items-center gap-2 text-sm font-normal">
              <RadioGroupItem id={id(`ip-${choice}`)} value={choice} /> {IP_LABELS[choice]}
            </Label>
          ))}
        </RadioGroup>
      </fieldset>
      <p className="text-xs text-muted-foreground">A contractor's pay is compensation for services. It is never counted as an investment and gives no equity unless the terms say so.</p>
    </div>
  );
};
