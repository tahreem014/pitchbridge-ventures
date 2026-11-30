import { useMemo, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  AGREEMENT_TYPES, AgreementItem, AgreementType, EXISTING_IP_CHOICES, EXISTING_IP_HELP, EXISTING_IP_LABELS, ExistingIp, IP_CHOICES, IpOwnership, LIMITS,
  MAX_PAYMENTS, REPAYMENT_LABELS, Repayment, TYPE_HELP, TYPE_LABELS, TermsForm, documentTitle, formFromAgreement, formatExactMoney, ipOwnershipLabel,
  isInvestmentType, participationOf, roleWord, scheduleTotal, termsFromForm, validateTerms,
} from "@/lib/agreements";
import { OriginFacts } from "@/components/agreements/OwnershipSummary";
import { cn } from "@/lib/utils";

const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

// Either party can edit a draft. The database checks everything again, so this only helps people fix problems early.
// An investment agreement can switch between equity, loan and other; the other documents keep their type, and only
// an agreement with an amount (an investment, or equity bought for a price) has a payment schedule.
// Every save puts the agreement on the current template, so the idea ownership terms are always part of the form.
// `addingSection`: the person opened the form to add the ownership section to an older draft, so saving is allowed
// even before they change anything (the section itself is the change).
export const AgreementTermsForm = ({ agreement, saving = false, addingSection = false, onSave, onCancel }: {
  agreement: AgreementItem;
  saving?: boolean;
  addingSection?: boolean;
  onSave: (form: TermsForm) => void;
  onCancel: () => void;
}) => {
  const initial = useMemo(() => formFromAgreement(agreement), [agreement]);
  const [form, setForm] = useState<TermsForm>(initial);
  const amount = agreement.amount;
  const investment = isInvestmentType(agreement.type);
  const role = capital(roleWord(form.type));
  const roleLower = roleWord(form.type);

  const set = <K extends keyof TermsForm>(key: K, value: TermsForm[K]) => setForm(f => ({ ...f, [key]: value }));
  const setRow = (index: number, patch: Partial<TermsForm["schedule"][number]>) =>
    setForm(f => ({ ...f, schedule: f.schedule.map((row, i) => (i === index ? { ...row, ...patch } : row)) }));
  const removeRow = (index: number) => setForm(f => ({ ...f, schedule: f.schedule.filter((_, i) => i !== index) }));
  const addRow = () => setForm(f => {
    const remaining = Math.max(0, (amount ?? 0) - scheduleTotal(f.schedule));
    return { ...f, schedule: [...f.schedule, { dueDate: "", amount: remaining > 0 ? String(Math.round(remaining * 100) / 100) : "", note: "" }] };
  });

  const total = scheduleTotal(form.schedule);
  const balanced = amount != null && Math.abs(total - amount) <= 0.005;
  const problems = validateTerms(form, amount, false);
  // Things that are fine in a draft but must be filled in before anyone can confirm.
  const toFill = validateTerms(form, amount, true).filter(p => !problems.includes(p));
  const changed = addingSection || JSON.stringify(termsFromForm(form)) !== JSON.stringify(termsFromForm(initial));

  const area = (key: keyof TermsForm, id: string, label: string, max: number, opts: { rows?: number; placeholder?: string; optional?: boolean; className?: string } = {}) => (
    <div className={opts.className}>
      <Label htmlFor={id}>{label}{opts.optional && <span className="font-normal text-muted-foreground"> (optional)</span>}</Label>
      <Textarea id={id} rows={opts.rows ?? 3} value={String(form[key])} maxLength={max} placeholder={opts.placeholder} onChange={e => set(key, e.target.value as TermsForm[typeof key])} />
    </div>
  );
  const line = (key: keyof TermsForm, id: string, label: string, max: number, opts: { placeholder?: string; optional?: boolean; className?: string } = {}) => (
    <div className={opts.className}>
      <Label htmlFor={id}>{label}{opts.optional && <span className="font-normal text-muted-foreground"> (optional)</span>}</Label>
      <Input id={id} value={String(form[key])} maxLength={max} placeholder={opts.placeholder} onChange={e => set(key, e.target.value as TermsForm[typeof key])} />
    </div>
  );

  return (
    <form
      className="space-y-6"
      onSubmit={e => { e.preventDefault(); if (problems.length === 0 && changed && !saving) onSave(form); }}
    >
      {investment ? (
        <fieldset className="space-y-3">
          <legend className="mb-1 font-display font-semibold">Type of agreement</legend>
          <RadioGroup value={form.type} onValueChange={v => set("type", v as AgreementType)} className="grid gap-3 md:grid-cols-3">
            {AGREEMENT_TYPES.map(type => (
              <Label
                key={type} htmlFor={`type-${type}`}
                className={cn("flex cursor-pointer items-start gap-3 rounded-xl border p-4 font-normal", form.type === type ? "border-primary bg-primary/5" : "border-border")}
              >
                <RadioGroupItem id={`type-${type}`} value={type} className="mt-0.5" />
                <span>
                  <span className="block font-medium">{TYPE_LABELS[type]}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{TYPE_HELP[type]}</span>
                </span>
              </Label>
            ))}
          </RadioGroup>
        </fieldset>
      ) : (
        <p className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm">
          <span className="font-medium">{documentTitle(agreement)}.</span>{" "}
          <span className="text-muted-foreground">The type of participation is fixed by the accepted proposal. Nothing beyond what these terms say is given.</span>
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {form.type === "equity" && (
          <div>
            <Label htmlFor="equity-percent">Equity the investor receives (%)</Label>
            <Input id="equity-percent" type="number" inputMode="decimal" min={0} max={100} step="0.01" value={form.equityPercent} onChange={e => set("equityPercent", e.target.value)} />
          </div>
        )}

        {form.type === "loan" && (
          <>
            <div>
              <Label htmlFor="interest-rate">Yearly interest rate (%)</Label>
              <Input id="interest-rate" type="number" inputMode="decimal" min={0} max={100} step="0.01" value={form.interestRate} onChange={e => set("interestRate", e.target.value)} />
            </div>
            <div>
              <Label htmlFor="term-months">Length of the loan (months)</Label>
              <Input id="term-months" type="number" inputMode="numeric" min={1} max={120} step={1} value={form.termMonths} onChange={e => set("termMonths", e.target.value)} />
            </div>
            <div>
              <Label htmlFor="repayment">How the loan is repaid</Label>
              <Select value={form.repayment || undefined} onValueChange={v => set("repayment", v as Repayment)}>
                <SelectTrigger id="repayment"><SelectValue placeholder="Choose" /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(REPAYMENT_LABELS) as Repayment[]).map(r => <SelectItem key={r} value={r}>{REPAYMENT_LABELS[r]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </>
        )}

        {form.type === "other" && (
          <>
            <div className="md:col-span-2">
              <Label htmlFor="arrangement-title">Arrangement title</Label>
              <Input id="arrangement-title" value={form.arrangementTitle} maxLength={LIMITS.title} placeholder="Revenue share" onChange={e => set("arrangementTitle", e.target.value)} />
            </div>
            <div className="md:col-span-2">
              <Label htmlFor="arrangement-description">Describe the arrangement</Label>
              <Textarea id="arrangement-description" rows={4} value={form.arrangementDescription} maxLength={LIMITS.description} placeholder="5% of monthly revenue for 24 months, paid on the 5th of each month." onChange={e => set("arrangementDescription", e.target.value)} />
            </div>
          </>
        )}

        {investment && (
          <>
            {form.type !== "other" && area("expectedReturns", "expected-returns", "Expected returns", LIMITS.returns, { rows: 2, optional: true })}
            {area("investmentConditions", "investment-conditions", "Conditions of the investment", LIMITS.longText, { rows: 2, optional: true, className: form.type === "other" ? "md:col-span-2" : undefined })}
          </>
        )}

        {form.type === "co_founder" && (
          <>
            {line("roleTitle", "role-title", "Co-founder role", LIMITS.roleTitle, { placeholder: "CTO" })}
            {line("timeCommitment", "time-commitment", "Time commitment", LIMITS.timeCommitment, { placeholder: "Full time", optional: true })}
            {area("decisionRights", "decision-rights", "Decision-making rights", LIMITS.longText, { className: "md:col-span-2" })}
            <div>
              <Label htmlFor="cofounder-equity">Equity (%) <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <Input id="cofounder-equity" type="number" inputMode="decimal" min={0} max={100} step="0.01" value={form.equityPercent} onChange={e => set("equityPercent", e.target.value)} />
              <p className="mt-1 text-xs text-muted-foreground">Leave empty if the co-founder receives no equity.</p>
            </div>
            {line("vesting", "vesting", "Vesting", LIMITS.vesting, { placeholder: "4 years, 1-year cliff", optional: true })}
            {area("exitConditions", "exit-conditions", "Expectations and exit conditions", LIMITS.longText, { className: "md:col-span-2" })}
          </>
        )}

        {form.type === "equity_holder" && (
          <>
            <div>
              <Label htmlFor="holder-equity">Equity the equity holder receives (%)</Label>
              <Input id="holder-equity" type="number" inputMode="decimal" min={0} max={100} step="0.01" value={form.equityPercent} onChange={e => set("equityPercent", e.target.value)} />
            </div>
            <p className="self-end pb-2 text-xs text-muted-foreground">{amount != null ? `Price fixed by the accepted proposal: ${formatExactMoney(amount)}.` : "No price is paid for this equity."}</p>
            {area("ownershipRights", "ownership-rights", "Ownership rights", LIMITS.longText, { className: "md:col-span-2" })}
            {area("equityConditions", "equity-conditions", "Conditions", LIMITS.longText, { rows: 2, optional: true, className: "md:col-span-2" })}
          </>
        )}

        {form.type === "contractor" && (
          <>
            {area("services", "services", "Services", LIMITS.longText, { className: "md:col-span-2" })}
            {area("deliverables", "deliverables", "Deliverables", LIMITS.longText, { rows: 2, className: "md:col-span-2" })}
            {line("timeline", "timeline", "Deadline or timeline", LIMITS.timeline, { placeholder: "6 weeks from signing" })}
            <div>
              <Label htmlFor="compensation-amount">Fee (USD) <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <Input id="compensation-amount" type="number" inputMode="decimal" min={0} step="0.01" value={form.compensationAmount} onChange={e => set("compensationAmount", e.target.value)} />
            </div>
            {area("compensationTerms", "compensation-terms", "Compensation terms", LIMITS.compensation, { rows: 2, className: "md:col-span-2" })}
          </>
        )}
      </div>

      {amount != null && (
      <fieldset className="space-y-3">
        <legend className="font-display font-semibold">Payment schedule</legend>
        <p className="text-xs text-muted-foreground">The agreed amount is {formatExactMoney(amount)}. The payments must add up to exactly that.</p>
        {form.schedule.map((row, i) => (
          <div key={i} className="grid grid-cols-2 items-end gap-2 rounded-xl border border-border p-3 md:grid-cols-[150px_150px_1fr]">
            <div>
              <Label htmlFor={`due-${i}`} className="text-xs">Due date</Label>
              <Input id={`due-${i}`} aria-label={`Payment ${i + 1} due date`} type="date" value={row.dueDate} onChange={e => setRow(i, { dueDate: e.target.value })} />
            </div>
            <div>
              <Label htmlFor={`amount-${i}`} className="text-xs">Amount (USD)</Label>
              <Input id={`amount-${i}`} aria-label={`Payment ${i + 1} amount`} type="number" inputMode="decimal" min={0} step="0.01" value={row.amount} onChange={e => setRow(i, { amount: e.target.value })} />
            </div>
            {/* The note and the remove button share a row, so the button never sits alone on a narrow screen. */}
            <div className="col-span-2 flex items-end gap-2 md:col-span-1">
              <div className="min-w-0 flex-1">
                <Label htmlFor={`note-${i}`} className="text-xs">Note (optional)</Label>
                <Input id={`note-${i}`} aria-label={`Payment ${i + 1} note`} value={row.note} maxLength={LIMITS.paymentNote} placeholder="First tranche" onChange={e => setRow(i, { note: e.target.value })} />
              </div>
              <Button type="button" size="icon" variant="ghost" className="flex-shrink-0" aria-label={`Remove payment ${i + 1}`} disabled={form.schedule.length <= 1} onClick={() => removeRow(i)}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          </div>
        ))}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button type="button" size="sm" variant="outline" disabled={form.schedule.length >= MAX_PAYMENTS} onClick={addRow}>
            <Plus className="mr-1.5 h-3.5 w-3.5" /> Add payment
          </Button>
          <p data-testid="payments-total" className={cn("text-sm font-medium", balanced ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400")}>
            Payments total {formatExactMoney(total)} of {formatExactMoney(amount)}
          </p>
        </div>
      </fieldset>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <Label htmlFor="founder-responsibilities">Founder's responsibilities</Label>
          <Textarea id="founder-responsibilities" rows={5} value={form.founderResponsibilities} maxLength={LIMITS.responsibilities} onChange={e => set("founderResponsibilities", e.target.value)} />
        </div>
        <div>
          <Label htmlFor="investor-responsibilities">{role}'s responsibilities</Label>
          <Textarea id="investor-responsibilities" rows={5} value={form.investorResponsibilities} maxLength={LIMITS.responsibilities} onChange={e => set("investorResponsibilities", e.target.value)} />
        </div>
        <div>
          <Label htmlFor="governing-law">Governing law</Label>
          <Input id="governing-law" value={form.governingLaw} maxLength={LIMITS.governingLaw} placeholder="The laws of Pakistan" onChange={e => set("governingLaw", e.target.value)} />
        </div>
        {area("terminationTerms", "termination-terms", "Duration and termination", LIMITS.longText, { rows: 2, optional: true, placeholder: "Anything to add to the standard duration and termination clause.", className: "md:col-span-2" })}
        <div className="md:col-span-2">
          <Label htmlFor="additional-terms">Additional terms (optional)</Label>
          <Textarea id="additional-terms" rows={4} value={form.additionalTerms} maxLength={LIMITS.additionalTerms} onChange={e => set("additionalTerms", e.target.value)} />
        </div>
      </div>

      <fieldset className="space-y-4 rounded-2xl border border-primary/30 bg-primary/5 p-4" data-testid="ownership-fields">
        <legend className="px-1 font-display font-semibold">Idea ownership and contribution protection</legend>
        <OriginFacts agreement={agreement} />
        <p className="text-xs text-muted-foreground">
          Being the original creator and owning equity are different things, and contributions never transfer ownership by themselves.
          Changing anything here makes a new version that both of you read and sign again.
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          {line("creatorRole", "creator-role", "Original creator's role in the startup", LIMITS.roleTitle, { placeholder: "Founder and CEO" })}
        </div>

        <fieldset>
          <legend className="text-sm font-medium">The original idea and existing intellectual property</legend>
          <RadioGroup value={form.existingIp || undefined} onValueChange={v => set("existingIp", v as ExistingIp)} className="mt-1.5 grid gap-2 md:grid-cols-3">
            {EXISTING_IP_CHOICES.map(choice => (
              <Label
                key={choice} htmlFor={`existing-ip-${choice}`}
                className={cn("flex cursor-pointer items-start gap-2 rounded-xl border bg-background p-3 text-sm font-normal", form.existingIp === choice ? "border-primary" : "border-border")}
              >
                <RadioGroupItem id={`existing-ip-${choice}`} value={choice} className="mt-0.5" />
                <span>
                  <span className="block font-medium">{EXISTING_IP_LABELS[choice]}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{EXISTING_IP_HELP[choice]}</span>
                </span>
              </Label>
            ))}
          </RadioGroup>
        </fieldset>
        {form.existingIp === "licensed" && area("existingIpDetails", "existing-ip-details", "Licence terms", LIMITS.longText, { rows: 3, placeholder: "What may be used, for what purpose, for how long, and whether the licence can be passed on." })}
        {form.existingIp === "transferred" && area("existingIpDetails", "existing-ip-details", "What is transferred, and to whom", LIMITS.longText, { rows: 3, placeholder: "For example: the founder transfers the app designs and source code written before this agreement to the Project." })}

        <fieldset>
          <legend className="text-sm font-medium">Who owns new work the {roleLower} creates</legend>
          <RadioGroup value={form.ipOwnership || undefined} onValueChange={v => set("ipOwnership", v as IpOwnership)} className="mt-1.5 space-y-1.5">
            {IP_CHOICES.map(choice => (
              <Label key={choice} htmlFor={`ip-${choice}`} className="flex cursor-pointer items-center gap-2 text-sm font-normal">
                <RadioGroupItem id={`ip-${choice}`} value={choice} /> {ipOwnershipLabel(choice, participationOf(form.type))}
              </Label>
            ))}
          </RadioGroup>
          <p className="mt-1 text-xs text-muted-foreground">Covers work, designs, documents, code and other materials the {roleLower} creates for the startup.</p>
        </fieldset>

        <div className="grid gap-4 md:grid-cols-2">
          {area("expectedContributions", "expected-contributions", `Expected contributions of the ${roleLower}`, LIMITS.longText, { rows: 3, className: "md:col-span-2" })}
          {area("contributionTerms", "contribution-terms", "Future contributions", LIMITS.longText, { rows: 2, optional: true, placeholder: "How later contributions are recorded and recognised. Recording a contribution never transfers ownership by itself." })}
          {area("ownershipChangeTerms", "ownership-change-terms", "Conditions for changing ownership or usage rights", LIMITS.longText, { rows: 2, optional: true, placeholder: "For example: unvested equity returns to the company if the co-founder leaves in the first year." })}
          {area("ipTerms", "ip-terms", "More intellectual property terms", LIMITS.longText, { rows: 2, optional: true, placeholder: "Anything to add to the standard intellectual property clauses.", className: "md:col-span-2" })}
        </div>
      </fieldset>

      {problems.length > 0 && (
        <ul role="alert" className="list-disc space-y-1 rounded-xl border border-destructive/40 bg-destructive/5 py-3 pl-8 pr-4 text-sm text-destructive">
          {problems.map(p => <li key={p}>{p}</li>)}
        </ul>
      )}
      {problems.length === 0 && toFill.length > 0 && (
        <div className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          <p className="font-medium text-foreground">Still to fill in before anyone can confirm:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">{toFill.map(p => <li key={p}>{p}</li>)}</ul>
        </div>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>Cancel</Button>
        <Button type="submit" className="bg-gradient-primary" disabled={saving || problems.length > 0 || !changed}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Save as a new version
        </Button>
      </div>
    </form>
  );
};
