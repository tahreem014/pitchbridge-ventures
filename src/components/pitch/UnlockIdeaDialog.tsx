import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ArrowRight, KeyRound, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { ParticipationFields, ParticipationTypePicker } from "@/components/proposals/ParticipationFields";
import { ParticipationBadge } from "@/components/proposals/ParticipationBadge";
import {
  FormErrors, LIMITS, PARTICIPATION_HELP, ParticipationForm, ParticipationType, describeOffer, emptyParticipationForm, offerDetails,
} from "@/lib/participation";
import { PRIVACY_PATH, TERMS_PATH } from "@/lib/legal";
import {
  Acknowledgements, allAcknowledged, nextSteps, noAcknowledgements, unlockArgs, unlockOffer, validateUnlock,
} from "@/lib/unlock";

interface Template { version: string; title: string; body: string }

export interface UnlockIdea {
  id: string;
  title: string;
  funding_target?: number | null;
  equity_offered?: number | null;
}

// Step 1: how the participant wants to take part and on what terms. Step 2: the NDA, what happens next and the
// platform terms, all accepted before the request is sent. The founder then accepts, declines or counters it.
export const UnlockIdeaDialog = ({ open, onOpenChange, idea, onSent }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  idea: UnlockIdea;
  onSent: () => void;
}) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [form, setForm] = useState<ParticipationForm>(emptyParticipationForm("investor"));
  const [errors, setErrors] = useState<FormErrors>({});
  const [template, setTemplate] = useState<Template | null>(null);
  const [loadingTemplate, setLoadingTemplate] = useState(false);
  const [acks, setAcks] = useState<Acknowledgements>(noAcknowledgements());
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoadingTemplate(true);
    (async () => {
      const { data } = await supabase.from("nda_templates").select("version, title, body").order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (cancelled) return;
      setTemplate(data);
      setLoadingTemplate(false);
    })();
    return () => { cancelled = true; };
  }, [open]);

  const reset = () => { setStep(1); setForm(emptyParticipationForm("investor")); setErrors({}); setAcks(noAcknowledgements()); };
  const handleOpenChange = (next: boolean) => {
    if (submitting) return;
    if (!next) reset();
    onOpenChange(next);
  };
  const patch = (change: Partial<ParticipationForm>) => setForm(f => ({ ...f, ...change }));
  // Switching type keeps the message but starts the terms afresh, so nothing from another type is sent.
  const chooseType = (type: ParticipationType) => { setForm(f => ({ ...emptyParticipationForm(type), message: f.message })); setErrors({}); };
  const tick = (key: keyof Acknowledgements) => (value: boolean | "indeterminate") => setAcks(a => ({ ...a, [key]: value === true }));

  const toReview = (e: React.FormEvent) => {
    e.preventDefault();
    const problems = validateUnlock(form);
    setErrors(problems);
    if (Object.keys(problems).length === 0) setStep(2);
  };

  const send = async () => {
    if (!template || !allAcknowledged(acks)) return;
    setSubmitting(true);
    const { error } = await supabase.rpc("request_idea_unlock", unlockArgs(idea.id, form, template.version, acks));
    setSubmitting(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Unlock request sent to the founder");
    reset();
    onOpenChange(false);
    onSent();
  };

  const offer = unlockOffer(form);
  const details = step === 2 ? offerDetails(offer) : [];

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">Unlock {idea.title}</DialogTitle>
          <DialogDescription>
            {step === 1
              ? "Tell the founder how you want to take part and on what terms. You review the confidentiality terms next."
              : "Read and accept the terms below. The founder only sees your request once you send it."}
          </DialogDescription>
        </DialogHeader>

        <ol className="flex items-center gap-2 text-xs" aria-label="Steps">
          {["Your proposal", "Terms and NDA"].map((label, i) => (
            <li key={label} className={`flex items-center gap-2 ${step === i + 1 ? "font-medium text-foreground" : "text-muted-foreground"}`} aria-current={step === i + 1 ? "step" : undefined}>
              <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] ${step === i + 1 ? "bg-primary text-primary-foreground" : "bg-muted"}`}>{i + 1}</span>
              {label}
              {i === 0 && <span className="text-muted-foreground/60">→</span>}
            </li>
          ))}
        </ol>

        {step === 1 ? (
          <form onSubmit={toReview} className="space-y-4" noValidate>
            {(idea.funding_target != null || idea.equity_offered != null) && (
              <div className="flex flex-wrap gap-2 text-xs">
                {idea.funding_target != null && (
                  <span className="rounded-full bg-muted px-3 py-1 text-muted-foreground">
                    Funding goal <span className="font-semibold text-foreground">${Number(idea.funding_target).toLocaleString()}</span>
                  </span>
                )}
                {idea.equity_offered != null && (
                  <span className="rounded-full bg-muted px-3 py-1 text-muted-foreground">
                    Equity offered <span className="font-semibold text-foreground">{idea.equity_offered}%</span>
                  </span>
                )}
              </div>
            )}

            <div className="space-y-2">
              <p className="text-sm font-medium">How do you want to take part?</p>
              <ParticipationTypePicker value={form.type} onChange={chooseType} />
              <p className="text-xs text-muted-foreground">{PARTICIPATION_HELP[form.type].detail}</p>
            </div>

            <ParticipationFields form={form} errors={errors} onChange={patch} idPrefix="unlock" />

            <div>
              <Label htmlFor="unlock-message">Your contribution and expectations</Label>
              <Textarea
                id="unlock-message" rows={4} maxLength={LIMITS.message} className="mt-1.5" aria-invalid={!!errors.message}
                value={form.message} onChange={e => patch({ message: e.target.value })}
                placeholder="What you would bring (skills, experience, network, capital) and what you expect in return."
              />
              {errors.message
                ? <p className="mt-1 text-xs text-destructive">{errors.message}</p>
                : <p className="mt-1 text-xs text-muted-foreground">The founder reads this with your proposed terms.</p>}
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>Cancel</Button>
              <Button type="submit" className="bg-gradient-primary">Review terms <ArrowRight className="ml-1.5 h-4 w-4" /></Button>
            </DialogFooter>
          </form>
        ) : (
          <div className="space-y-5">
            <section aria-labelledby="unlock-summary" className="rounded-xl border border-border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 id="unlock-summary" className="text-sm font-semibold">Your proposal</h3>
                <ParticipationBadge type={form.type} />
              </div>
              <p className="mt-2 text-sm">{describeOffer(offer)}</p>
              {details.length > 0 && (
                <dl className="mt-2 grid gap-x-4 gap-y-1 text-xs sm:grid-cols-[auto_1fr]">
                  {details.map(d => (
                    <div key={d.label} className="contents">
                      <dt className="text-muted-foreground">{d.label}</dt>
                      <dd className="whitespace-pre-line break-words">{d.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              <p className="mt-2 whitespace-pre-line text-xs text-muted-foreground">&ldquo;{form.message.trim()}&rdquo;</p>
            </section>

            <section aria-labelledby="unlock-nda">
              <h3 id="unlock-nda" className="text-sm font-semibold">{template?.title ?? "Confidentiality Agreement"}</h3>
              {loadingTemplate ? (
                <Skeleton className="mt-2 h-48 w-full rounded-xl" />
              ) : !template ? (
                <p className="mt-2 text-sm text-muted-foreground">The confidentiality terms could not be loaded. Close this window and try again.</p>
              ) : (
                <div className="mt-2 max-h-56 overflow-y-auto whitespace-pre-line rounded-xl border border-border bg-muted/40 p-4 text-sm leading-relaxed" tabIndex={0} aria-label="Confidentiality terms">
                  {template.body}
                </div>
              )}
            </section>

            <section aria-labelledby="unlock-next">
              <h3 id="unlock-next" className="text-sm font-semibold">What happens next</h3>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                {nextSteps(form).map(line => <li key={line}>{line}</li>)}
              </ul>
            </section>

            <div className="space-y-3 rounded-xl bg-muted/50 p-4">
              <div className="flex items-start gap-3">
                <Checkbox id="unlock-ack-nda" checked={acks.nda} onCheckedChange={tick("nda")} className="mt-0.5" disabled={!template} />
                <Label htmlFor="unlock-ack-nda" className="text-sm font-normal leading-snug">
                  I have read and accept the confidentiality terms above. I understand PitchBridge records my name, email, the time and my IP address with them.
                </Label>
              </div>
              <div className="flex items-start gap-3">
                <Checkbox id="unlock-ack-binding" checked={acks.nonBinding} onCheckedChange={tick("nonBinding")} className="mt-0.5" />
                <Label htmlFor="unlock-ack-binding" className="text-sm font-normal leading-snug">
                  I understand that my proposal is not a binding agreement: no equity, ownership, payment or other obligation exists for either of us until we both sign the agreement.
                </Label>
              </div>
              <div className="flex items-start gap-3">
                <Checkbox id="unlock-ack-platform" checked={acks.platformTerms} onCheckedChange={tick("platformTerms")} className="mt-0.5" />
                <Label htmlFor="unlock-ack-platform" className="text-sm font-normal leading-snug">
                  I agree to follow the PitchBridge{" "}
                  <Link to={TERMS_PATH} target="_blank" rel="noopener" className="text-primary underline-offset-2 hover:underline">Terms of Service</Link>{" "}
                  and understand how my information is used in the{" "}
                  <Link to={PRIVACY_PATH} target="_blank" rel="noopener" className="text-primary underline-offset-2 hover:underline">Privacy Policy</Link>.
                </Label>
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" onClick={() => setStep(1)} disabled={submitting}><ArrowLeft className="mr-1.5 h-4 w-4" /> Back</Button>
              <Button type="button" onClick={send} disabled={!template || !allAcknowledged(acks) || submitting} className="bg-gradient-primary">
                {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <KeyRound className="mr-2 h-4 w-4" />}
                Send unlock request
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
