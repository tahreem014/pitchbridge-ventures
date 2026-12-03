import { useCallback, useEffect, useRef, useState } from "react";
import { REGEXP_ONLY_DIGITS } from "input-otp";
import { FileSignature, Loader2, MailCheck, ShieldCheck } from "lucide-react";
import { AgreementDocument } from "@/components/agreements/AgreementDocument";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Label } from "@/components/ui/label";
import {
  AgreementItem, SIGNING, SigningError, consentStatement, firstName, normalizeLegalName, recordReview, sendSigningCode, signAgreement,
  summaryLine, validateLegalName, verifySigningCode,
} from "@/lib/agreements";
import { formatMoney } from "@/lib/portfolio";

type Step = "review" | "sign" | "verify";

const STEPS: { key: Step; label: string }[] = [
  { key: "review", label: "1. Read" },
  { key: "sign", label: "2. Your name" },
  { key: "verify", label: "3. Verify and sign" },
];

// Signing is four things, in this order, and the database refuses to skip any of them:
// read the whole agreement, type your full legal name and agree to sign electronically, confirm your registered
// email with a one-time code, then sign. Everything here is a convenience: the database checks it all again.
export const SignAgreementDialog = ({ agreement, otherName, onSigned, onClose }: {
  agreement: AgreementItem | null;
  otherName: string;
  onSigned: (result: "draft" | "executed") => void;
  onClose: () => void;
}) => {
  const [step, setStep] = useState<Step>("review");
  const [reachedEnd, setReachedEnd] = useState(false);
  const [read, setRead] = useState(false);
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [consent, setConsent] = useState(false);
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [testMode, setTestMode] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const agreementId = agreement?.id;
  const version = agreement?.version;

  // Everything belongs to one version of one agreement: a new version has to be read, agreed to and verified again.
  useEffect(() => {
    if (!agreementId) return;
    setStep("review"); setReachedEnd(false); setRead(false); setName(""); setNameTouched(false); setConsent(false);
    setCode(""); setSentTo(""); setTestMode(false); setCooldown(0); setVerified(false); setBusy(false); setError(null);
  }, [agreementId, version]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown(c => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const checkScroll = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 8) setReachedEnd(true);
  }, []);

  // The box is created a moment after the dialog opens (the dialog draws its content in a portal), so the check is made
  // when the box actually attaches. A short agreement that fits on screen has nothing left to scroll to.
  const attachScroller = useCallback((node: HTMLDivElement | null) => {
    scroller.current = node;
    if (node) checkScroll();
  }, [checkScroll]);

  const fail = (e: unknown) => {
    setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
  };

  const nameProblem = validateLegalName(name);
  const cleanName = normalizeLegalName(name);

  const onContinue = async () => {
    if (!agreement) return;
    setBusy(true); setError(null);
    try {
      await recordReview(agreement.id, agreement.version);
      setStep("sign");
    } catch (e) { fail(e); }
    setBusy(false);
  };

  const requestCode = async () => {
    if (!agreement) return;
    setBusy(true); setError(null);
    try {
      const sent = await sendSigningCode(agreement.id, agreement.version);
      setSentTo(sent.sentTo); setTestMode(sent.testMode === true); setCooldown(sent.resendAfterSeconds); setCode(""); setVerified(false);
      setStep("verify");
    } catch (e) { fail(e); }
    setBusy(false);
  };

  const finish = async () => {
    if (!agreement) return;
    setBusy(true); setError(null);
    try {
      if (!verified) {
        await verifySigningCode(agreement.id, agreement.version, code);
        setVerified(true);
      }
      const result = await signAgreement(agreement.id, agreement.version, cleanName, consent);
      onSigned(result);
    } catch (e) {
      if (e instanceof SigningError && (e.code === "locked" || e.code === "expired" || e.code === "no_code")) setCode("");
      if (e instanceof SigningError && e.code === "wrong_code") {
        setError(`${e.message}. ${e.attemptsLeft === 1 ? "1 try left" : `${e.attemptsLeft ?? 0} tries left`}.`);
        setCode("");
      } else {
        fail(e);
      }
    }
    setBusy(false);
  };

  const close = () => { if (!busy) onClose(); };

  return (
    <Dialog open={!!agreement} onOpenChange={open => { if (!open) close(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><FileSignature className="h-5 w-5 text-primary" /> Sign this agreement</DialogTitle>
          <DialogDescription>
            {agreement ? `${summaryLine(agreement)} for ${agreement.ideaTitle ?? "this idea"}. Version ${agreement.version}.` : ""}
          </DialogDescription>
        </DialogHeader>

        {agreement && (
          <div className="space-y-4 text-sm">
            <ol className="flex flex-wrap gap-2 text-xs" aria-label="Signing steps">
              {STEPS.map(s => (
                <li key={s.key} aria-current={s.key === step ? "step" : undefined}
                  className={`rounded-full px-3 py-1 ${s.key === step ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>
                  {s.label}
                </li>
              ))}
            </ol>

            {step === "review" && (
              <div className="space-y-3">
                <p className="text-muted-foreground">
                  {agreement.amount != null ? (
                    <>
                      Read the whole agreement, including the payment schedule and each side's responsibilities. {formatMoney(agreement.amount)} counts as raised
                      once you and {firstName(otherName)} have both signed the same version.
                    </>
                  ) : (
                    <>
                      Read the whole agreement, including each side's responsibilities and what it says about ownership. The participation starts
                      only once you and {firstName(otherName)} have both signed the same version.
                    </>
                  )}
                </p>
                <div
                  ref={attachScroller}
                  onScroll={checkScroll}
                  tabIndex={0}
                  role="region"
                  aria-label="The agreement"
                  data-testid="agreement-scroll"
                  className="max-h-[45vh] overflow-y-auto rounded-xl border border-border p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <AgreementDocument agreement={agreement} />
                </div>
                {!reachedEnd && <p className="text-xs text-muted-foreground" data-testid="scroll-hint">Scroll to the end of the agreement to continue.</p>}
                <div className="flex items-start gap-3 rounded-xl border border-border p-4">
                  <Checkbox id="read-agreement" checked={read} disabled={!reachedEnd} onCheckedChange={v => setRead(v === true)} className="mt-0.5" />
                  <Label htmlFor="read-agreement" className="font-normal leading-snug">
                    I have read the whole of version {agreement.version} of this agreement.
                  </Label>
                </div>
              </div>
            )}

            {step === "sign" && (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="legal-name">Your full legal name</Label>
                  <Input
                    id="legal-name" value={name} autoComplete="off" maxLength={120} placeholder="First and last name, as on your ID"
                    onChange={e => setName(e.target.value)} onBlur={() => setNameTouched(true)}
                    aria-invalid={nameTouched && !!nameProblem} aria-describedby="legal-name-help"
                  />
                  <p id="legal-name-help" className={`text-xs ${nameTouched && nameProblem ? "text-destructive" : "text-muted-foreground"}`}>
                    {nameTouched && nameProblem ? nameProblem : "Typing your name here is your electronic signature. Use letters of the Latin alphabet."}
                  </p>
                </div>
                <div className="flex items-start gap-3 rounded-xl border border-border p-4">
                  <Checkbox id="consent" checked={consent} onCheckedChange={v => setConsent(v === true)} className="mt-0.5" />
                  <Label htmlFor="consent" className="font-normal leading-snug">{consentStatement(agreement)}</Label>
                </div>
                <p className="text-xs text-muted-foreground">
                  Next we email a one-time code to the address registered on your account, to check it is you. Your signature is recorded with your name,
                  that email check and the time. It is an electronic signature, not a certificate-based digital signature.
                </p>
              </div>
            )}

            {step === "verify" && (
              <div className="space-y-4">
                <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/40 p-4">
                  <MailCheck className="mt-0.5 h-5 w-5 flex-shrink-0 text-primary" />
                  <p>
                    We emailed a {SIGNING.codeLength}-digit code to <span className="font-medium" data-testid="sent-to">{sentTo}</span>. It works for {SIGNING.codeMinutes} minutes
                    and only for signing this version.
                  </p>
                </div>
                {testMode && (
                  <div role="note" data-testid="test-mode" className="rounded-xl border border-amber-500/40 bg-amber-500/5 px-4 py-3 text-xs">
                    <p className="font-medium">Test mode: no email was sent.</p>
                    <p className="mt-1 text-muted-foreground">
                      In the Supabase dashboard open Edge Functions &gt; agreement-signing &gt; Logs and copy the {SIGNING.codeLength}-digit code from the newest
                      "SIGNING TEST MODE" line. The project owner switches test mode off by deleting the SIGNING_TEST_MODE secret.
                    </p>
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="signing-code">Code from the email</Label>
                  <InputOTP id="signing-code" maxLength={SIGNING.codeLength} pattern={REGEXP_ONLY_DIGITS} value={code} onChange={setCode} disabled={busy || verified} inputMode="numeric" autoComplete="one-time-code">
                    <InputOTPGroup>
                      {Array.from({ length: SIGNING.codeLength }, (_, i) => <InputOTPSlot key={i} index={i} />)}
                    </InputOTPGroup>
                  </InputOTP>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                  <Button type="button" variant="ghost" size="sm" disabled={busy || cooldown > 0 || verified} onClick={requestCode}>
                    {cooldown > 0 ? `Send a new code in ${cooldown}s` : "Send a new code"}
                  </Button>
                  <button type="button" className="underline-offset-2 hover:underline disabled:opacity-50" disabled={busy} onClick={() => { setStep("sign"); setError(null); }}>
                    Change my name
                  </button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Signing as <span className="font-medium text-foreground">{cleanName}</span>. After this, you cannot change what you signed; if anyone changes a term, a new version is made and
                  everyone signs again.
                </p>
              </div>
            )}

            {error && <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-3 text-destructive">{error}</p>}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={close} disabled={busy}>Cancel</Button>
          {step === "review" && (
            <Button className="bg-gradient-primary" disabled={!reachedEnd || !read || busy} onClick={onContinue}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Continue
            </Button>
          )}
          {step === "sign" && (
            <Button className="bg-gradient-primary" disabled={!!nameProblem || !consent || busy} onClick={requestCode}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Email me a code
            </Button>
          )}
          {step === "verify" && (
            <Button className="bg-gradient-primary" disabled={(!verified && code.length !== SIGNING.codeLength) || busy} onClick={finish}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-2 h-4 w-4" />}
              {verified ? "Sign version" : "Verify and sign version"} {agreement?.version}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
