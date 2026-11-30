import { useEffect, useState } from "react";
import { Loader2, Reply } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { ParticipationFields } from "@/components/proposals/ParticipationFields";
import { ProposalItem, firstName, offerOf } from "@/lib/proposals";
import { formatMoney } from "@/lib/portfolio";
import {
  FormErrors, LIMITS, PARTICIPATION_LABELS, ParticipationForm, counterTermsPayload, describeOffer, formFromProposal, participationPayload, validateParticipation,
} from "@/lib/participation";

const schema = z.object({
  amount: z.number({ invalid_type_error: "Enter an amount" })
    .positive("Amount must be greater than zero")
    .max(999_999_999_999, "Amount is too large"),
  equity: z.number({ invalid_type_error: "Enter a valid percentage" })
    .gt(0, "Equity must be greater than zero")
    .max(100, "Equity cannot be more than 100%")
    .optional(),
  message: z.string().trim().max(1000, "Keep the note under 1,000 characters"),
});

type Errors = Partial<Record<"amount" | "equity" | "message", string>>;

// What the founder sends back. `terms` is present for the co-founder, equity holder and contractor types.
export interface CounterTerms { amount: number | null; equity: number | null; message: string; terms?: Record<string, string | number | null> }

// An investor's offer is countered with an amount and equity, exactly as before participation types existed.
const InvestorCounter = ({ proposal, onClose, onSubmit }: {
  proposal: ProposalItem; onClose: () => void; onSubmit: (proposal: ProposalItem, terms: CounterTerms) => Promise<boolean>;
}) => {
  const [amount, setAmount] = useState("");
  const [equity, setEquity] = useState("");
  const [message, setMessage] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [submitting, setSubmitting] = useState(false);

  // Start from the investor's own offer, so the founder only changes what they want to change.
  useEffect(() => {
    setAmount(String(proposal.amount ?? ""));
    setEquity(proposal.equity != null ? String(proposal.equity) : "");
    setMessage("");
    setErrors({});
  }, [proposal]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = schema.safeParse({
      amount: amount.trim() === "" ? undefined : Number(amount),
      equity: equity.trim() === "" ? undefined : Number(equity),
      message,
    });
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as keyof Errors;
        next[field] ??= amount.trim() === "" && field === "amount" ? "Enter an amount" : issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    setSubmitting(true);
    const sent = await onSubmit(proposal, { amount: parsed.data.amount, equity: parsed.data.equity ?? null, message: parsed.data.message });
    setSubmitting(false);
    if (sent) onClose();
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle className="font-display text-xl">Send a counter-offer</DialogTitle>
        <DialogDescription>
          {firstName(proposal.counterpart.name)} offered <span className="font-medium text-foreground">{formatMoney(proposal.amount ?? 0)}</span>
          {proposal.equity != null && <> for {Number(proposal.equity)}%</>}. Suggest the terms you would accept instead.
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={submit} className="space-y-4" noValidate>
        <div>
          <Label htmlFor="counter-amount">Amount you would accept (USD)</Label>
          <div className="relative mt-1.5">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">$</span>
            <Input id="counter-amount" type="number" inputMode="decimal" min="0" step="any" autoFocus
              value={amount} onChange={e => setAmount(e.target.value)} className="pl-7" aria-invalid={!!errors.amount} />
          </div>
          {errors.amount && <p className="mt-1 text-xs text-destructive">{errors.amount}</p>}
        </div>

        <div>
          <Label htmlFor="counter-equity">Equity you would give <span className="text-muted-foreground font-normal">(optional)</span></Label>
          <div className="relative mt-1.5">
            <Input id="counter-equity" type="number" inputMode="decimal" min="0" max="100" step="any"
              value={equity} onChange={e => setEquity(e.target.value)} className="pr-8" aria-invalid={!!errors.equity} />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">%</span>
          </div>
          {errors.equity && <p className="mt-1 text-xs text-destructive">{errors.equity}</p>}
        </div>

        <div>
          <Label htmlFor="counter-message">Note <span className="text-muted-foreground font-normal">(optional)</span></Label>
          <Textarea id="counter-message" rows={3} maxLength={1000} className="mt-1.5" value={message} onChange={e => setMessage(e.target.value)}
            placeholder="Explain the change, for example what the extra money will be used for." />
          {errors.message && <p className="mt-1 text-xs text-destructive">{errors.message}</p>}
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button type="submit" disabled={submitting} className="bg-gradient-primary">
            {submitting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Reply className="h-4 w-4 mr-2" />}
            Send counter-offer
          </Button>
        </DialogFooter>
      </form>
    </>
  );
};

// A co-founder, equity holder or contractor proposal is countered with the same fields the participant filled in.
const TermsCounter = ({ proposal, onClose, onSubmit }: {
  proposal: ProposalItem; onClose: () => void; onSubmit: (proposal: ProposalItem, terms: CounterTerms) => Promise<boolean>;
}) => {
  const [form, setForm] = useState<ParticipationForm>(() => formFromProposal(proposal));
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => { setForm(formFromProposal(proposal)); setErrors({}); }, [proposal]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problems = validateParticipation(form);
    if (Object.keys(problems).length > 0) { setErrors(problems); return; }
    setErrors({});
    setSubmitting(true);
    const payload = participationPayload(form);
    const sent = await onSubmit(proposal, { amount: payload.amount, equity: payload.equity, message: form.message.trim(), terms: counterTermsPayload(form) });
    setSubmitting(false);
    if (sent) onClose();
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle className="font-display text-xl">Send a counter-proposal</DialogTitle>
        <DialogDescription>
          {firstName(proposal.counterpart.name)} proposed to join as {PARTICIPATION_LABELS[proposal.participationType].toLowerCase()}:{" "}
          <span className="font-medium text-foreground">{describeOffer(offerOf(proposal))}</span>. Change the terms you would accept instead.
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <ParticipationFields form={form} errors={errors} onChange={change => setForm(f => ({ ...f, ...change }))} idPrefix="counter" />
        <div>
          <Label htmlFor="counter-message">Note <span className="text-muted-foreground font-normal">(optional)</span></Label>
          <Textarea id="counter-message" rows={2} maxLength={LIMITS.message} className="mt-1.5" value={form.message} onChange={e => setForm(f => ({ ...f, message: e.target.value }))}
            placeholder="Explain what you changed and why." />
          {errors.message && <p className="mt-1 text-xs text-destructive">{errors.message}</p>}
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button type="submit" disabled={submitting} className="bg-gradient-primary">
            {submitting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Reply className="h-4 w-4 mr-2" />}
            Send counter-proposal
          </Button>
        </DialogFooter>
      </form>
    </>
  );
};

export const CounterDialog = ({ proposal, onClose, onSubmit }: {
  proposal: ProposalItem | null;
  onClose: () => void;
  // resolves true when the counter-offer was sent, so the dialog can close
  onSubmit: (proposal: ProposalItem, terms: CounterTerms) => Promise<boolean>;
}) => (
  <Dialog open={!!proposal} onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className={proposal?.participationType === "investor" ? "sm:max-w-md" : "max-h-[92vh] overflow-y-auto sm:max-w-lg"}>
      {proposal && (proposal.participationType === "investor"
        ? <InvestorCounter proposal={proposal} onClose={onClose} onSubmit={onSubmit} />
        : <TermsCounter proposal={proposal} onClose={onClose} onSubmit={onSubmit} />)}
    </DialogContent>
  </Dialog>
);
