import { useState } from "react";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { ParticipationFields, ParticipationTypePicker } from "@/components/proposals/ParticipationFields";
import {
  FormErrors, LIMITS, PARTICIPATION_HELP, ParticipationForm, ParticipationType, emptyParticipationForm, participationPayload, validateParticipation,
} from "@/lib/participation";

export interface ProposalIdea {
  id: string;
  user_id: string;
  title: string;
  funding_target: number;
  equity_offered?: number | null;
}

// A participant proposes how they want to take part in a startup (co-founder, equity holder, investor or contractor)
// and the terms. The founder then accepts, declines or counters it on the Proposals page.
export const SendProposalDialog = ({
  open, onOpenChange, idea, investorId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  idea: ProposalIdea;
  investorId: string;
}) => {
  const [form, setForm] = useState<ParticipationForm>(emptyParticipationForm("investor"));
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitting, setSubmitting] = useState(false);

  const reset = () => { setForm(emptyParticipationForm("investor")); setErrors({}); };
  const handleOpenChange = (next: boolean) => {
    if (submitting) return;
    if (!next) reset();
    onOpenChange(next);
  };
  const patch = (change: Partial<ParticipationForm>) => setForm(f => ({ ...f, ...change }));
  // Switching type keeps the message but starts the terms afresh, so nothing from another type is sent.
  const chooseType = (type: ParticipationType) => { setForm(f => ({ ...emptyParticipationForm(type), message: f.message })); setErrors({}); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problems = validateParticipation(form);
    if (Object.keys(problems).length > 0) { setErrors(problems); return; }
    setErrors({});
    setSubmitting(true);
    const payload = participationPayload(form);
    const { error } = await supabase.from("proposals").insert({
      idea_id: idea.id,
      investor_id: investorId,
      entrepreneur_id: idea.user_id,
      participation_type: payload.participation_type,
      amount: payload.amount,
      equity: payload.equity,
      terms: payload.terms as unknown as Json,
      message: payload.message,
    });
    setSubmitting(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Proposal sent");
    reset();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">Send a proposal</DialogTitle>
          <DialogDescription>
            Choose how you want to take part in <span className="font-medium text-foreground">{idea.title}</span>, then propose your terms.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-2 text-xs">
          <span className="rounded-full bg-muted px-3 py-1 text-muted-foreground">
            Funding goal <span className="font-semibold text-foreground">${Number(idea.funding_target).toLocaleString()}</span>
          </span>
          {idea.equity_offered != null && (
            <span className="rounded-full bg-muted px-3 py-1 text-muted-foreground">
              Equity offered <span className="font-semibold text-foreground">{idea.equity_offered}%</span>
            </span>
          )}
        </div>

        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="space-y-2">
            <p className="text-sm font-medium">How do you want to take part?</p>
            <ParticipationTypePicker value={form.type} onChange={chooseType} />
            <p className="text-xs text-muted-foreground">{PARTICIPATION_HELP[form.type].detail}</p>
          </div>

          <ParticipationFields form={form} errors={errors} onChange={patch} idPrefix="proposal" />

          <div>
            <Label htmlFor="proposal-message">Message <span className="text-muted-foreground font-normal">(optional)</span></Label>
            <Textarea
              id="proposal-message" rows={3} maxLength={LIMITS.message} className="mt-1.5"
              value={form.message} onChange={e => patch({ message: e.target.value })}
              placeholder="Introduce yourself and say why this venture interests you."
            />
            {errors.message && <p className="mt-1 text-xs text-destructive">{errors.message}</p>}
          </div>

          <p className="text-xs text-muted-foreground">
            Nothing is agreed until the founder accepts and you both sign the agreement. Equity, ownership and pay are only what the signed agreement says.
          </p>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={submitting}>Cancel</Button>
            <Button type="submit" disabled={submitting} className="bg-gradient-primary">
              {submitting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Send className="h-4 w-4 mr-2" />}
              Send proposal
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
