import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Camera, Eye, ImagePlus, Loader2, LockKeyhole, ShieldCheck, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { VerificationStatusCard } from "@/components/identity/VerificationStatus";
import type { MyVerificationState } from "@/hooks/useIdentityVerification";
import {
  CONSENT_TEXT, forgetVerifiedEntrepreneurs, formatCnic, IdentityForm, IdentityFormErrors, identityErrorMessage,
  PHOTO_ACCEPT, PHOTO_FIELDS, PHOTO_KINDS, PhotoKind, submitIdentityVerification, validateIdentityForm, validatePhoto,
} from "@/lib/identityVerification";
import { UploadCancelledError } from "@/lib/storageUpload";

// The identity part of the entrepreneur profile form: the status, and the CNIC submission while one can be made.
// The legal name is not typed again here: it is the name saved in the personal section (the database checks they match).

const PhotoField = ({ kind, file, error, disabled, onChange }: {
  kind: PhotoKind; file: File | null; error?: string; disabled: boolean; onChange: (file: File | null) => void;
}) => {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!file || typeof URL.createObjectURL !== "function") { setPreview(null); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const field = PHOTO_FIELDS[kind];
  const id = `identity-${kind}`;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{field.label} *</Label>
      <div className={`flex flex-wrap sm:flex-nowrap items-center gap-4 rounded-xl border border-dashed p-3 ${error ? "border-destructive" : "border-border"}`}>
        <div className="h-16 w-24 flex-shrink-0 overflow-hidden rounded-lg bg-muted flex items-center justify-center">
          {preview
            ? <img src={preview} alt={`${field.label} (preview, only on your device)`} className="h-full w-full object-cover" />
            : kind === "selfie" ? <Camera className="h-5 w-5 text-muted-foreground" aria-hidden="true" /> : <ImagePlus className="h-5 w-5 text-muted-foreground" aria-hidden="true" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted-foreground">{field.hint}</p>
          {file && <p className="mt-1 truncate text-xs font-medium">{file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB</p>}
        </div>
        <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => input.current?.click()}>
          {file ? "Change" : "Choose photo"}
        </Button>
        <input
          ref={input} id={id} type="file" accept={PHOTO_ACCEPT} className="sr-only" disabled={disabled}
          aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined}
          onChange={e => { onChange(e.target.files?.[0] ?? null); e.target.value = ""; }}
        />
      </div>
      {error && <p id={`${id}-error`} className="text-xs text-destructive">{error}</p>}
    </div>
  );
};

export const IdentitySubmission = ({ userId, legalName, nameProblem, profileName, state, onSubmitted }: {
  userId: string;
  // The full legal name as saved on the profile; it is what gets submitted.
  legalName: string;
  // Why the saved name cannot be submitted yet (empty, invalid or not saved), or null.
  nameProblem: string | null;
  // The public profile name, for explaining a hidden badge.
  profileName: string | null;
  state: MyVerificationState;
  onSubmitted?: () => void;
}) => {
  const [form, setForm] = useState<Omit<IdentityForm, "legalName">>({ cnic: "", photos: {}, consent: false });
  const [errors, setErrors] = useState<IdentityFormErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState(0);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);

  const { verification } = state;
  const canSubmit = !state.loading && !state.error && (verification.status === "not_submitted" || verification.status === "rejected");

  const setPhoto = (kind: PhotoKind, file: File | null) => {
    setForm(f => ({ ...f, photos: { ...f.photos, [kind]: file } }));
    setErrors(e => ({ ...e, [kind]: file ? validatePhoto(file, kind) ?? undefined : undefined }));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (nameProblem) { toast.error(nameProblem); return; }
    const full: IdentityForm = { ...form, legalName };
    const problems = validateIdentityForm(full);
    setErrors(problems);
    if (Object.keys(problems).length) {
      toast.error(problems.legalName ?? "Please fix the highlighted fields.");
      return;
    }
    setSubmitting(true);
    setProgress(0);
    abort.current = new AbortController();
    try {
      await submitIdentityVerification({ userId, form: full, onProgress: setProgress, signal: abort.current.signal });
      forgetVerifiedEntrepreneurs(userId);
      setForm({ cnic: "", photos: {}, consent: false });
      toast.success("Submitted for verification", { description: "Your status is now Pending verification. The Verified badge appears only after a reviewer approves it." });
      await state.reload();
      onSubmitted?.();
    } catch (err) {
      if (!(err instanceof UploadCancelledError)) toast.error(identityErrorMessage(err));
    } finally {
      setSubmitting(false);
      abort.current = null;
    }
  };

  return (
    <div className="space-y-5">
      {state.loading ? (
        <Card className="p-5 text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Loading your status…</Card>
      ) : state.error ? (
        <Card className="p-5 text-sm">
          Your verification status could not be loaded: {state.error}
          <Button variant="outline" size="sm" className="ml-3" onClick={() => void state.reload()}>Try again</Button>
        </Card>
      ) : (
        <VerificationStatusCard verification={verification} profileName={profileName} />
      )}

      {canSubmit && (
        <form onSubmit={submit} className="space-y-5" noValidate aria-label="Identity verification">
          <h3 className="font-display font-semibold">{verification.status === "rejected" ? "Submit again" : "Your CNIC"}</h3>

          <div className="rounded-xl border border-border bg-muted/40 p-4 text-sm">
            <div className="text-xs text-muted-foreground">Full legal name (from Personal information)</div>
            <div className="mt-0.5 font-medium" data-testid="identity-legal-name">{legalName || "Not added yet"}</div>
            <p className={`mt-1 text-xs ${nameProblem ? "text-destructive" : "text-muted-foreground"}`}>
              {nameProblem ?? "It must be exactly as printed on your CNIC. It is locked while your verification is pending or verified."}
            </p>
          </div>

          <div>
            <Label htmlFor="cnic-number">CNIC number *</Label>
            <Input
              id="cnic-number" value={form.cnic} inputMode="numeric" autoComplete="off" placeholder="35202-1234567-1" maxLength={15} disabled={submitting}
              aria-invalid={!!errors.cnic} aria-describedby="cnic-help"
              onChange={e => { setForm({ ...form, cnic: formatCnic(e.target.value) }); setErrors({ ...errors, cnic: undefined }); }}
            />
            <p id="cnic-help" className={`mt-1 text-xs ${errors.cnic ? "text-destructive" : "text-muted-foreground"}`}>
              {errors.cnic ?? "13 digits. After the review only the last four digits are kept."}
            </p>
          </div>

          <div className="space-y-4">
            {PHOTO_KINDS.map(kind => (
              <PhotoField key={kind} kind={kind} file={form.photos[kind] ?? null} error={errors[kind]} disabled={submitting} onChange={file => setPhoto(kind, file)} />
            ))}
            <p className="text-xs text-muted-foreground">JPG, PNG or WebP, up to 5 MB each.</p>
          </div>

          <div className="flex items-start gap-3 rounded-xl border border-border p-4">
            <Checkbox
              id="identity-consent" checked={form.consent} disabled={submitting} aria-invalid={!!errors.consent}
              onCheckedChange={v => { setForm({ ...form, consent: v === true }); setErrors({ ...errors, consent: undefined }); }}
            />
            <div>
              <Label htmlFor="identity-consent" className="font-normal leading-relaxed">{CONSENT_TEXT}</Label>
              {errors.consent && <p className="mt-1 text-xs text-destructive">{errors.consent}</p>}
            </div>
          </div>

          {submitting && (
            <div className="space-y-1.5" aria-live="polite">
              <Progress value={Math.round(progress * 100)} className="h-2" aria-label="Upload progress" />
              <p className="text-xs text-muted-foreground">Uploading your photos securely… {Math.round(progress * 100)}%</p>
            </div>
          )}

          <div className="flex justify-end gap-2">
            {submitting && <Button type="button" variant="outline" onClick={() => abort.current?.abort()}>Cancel</Button>}
            <Button type="submit" disabled={submitting || !!nameProblem} className="bg-gradient-primary">
              {submitting && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              {submitting ? "Submitting…" : "Submit for verification"}
            </Button>
          </div>
        </form>
      )}

      <div className="grid md:grid-cols-2 gap-4">
        <div className="rounded-xl border border-border p-4">
          <div className="flex items-center gap-2"><UserCheck className="h-4 w-4 text-primary" aria-hidden="true" /><h4 className="font-semibold text-sm">How verification works</h4></div>
          <ol className="mt-2 space-y-1.5 text-sm text-muted-foreground list-decimal pl-5">
            <li>You submit your CNIC number and three photos. Your status becomes <span className="font-medium text-foreground">Pending verification</span> and, once the rest of your profile is complete, you can publish pitches.</li>
            <li>A PitchBridge reviewer compares the photos with your name and number, by hand. There is no automated check against NADRA records.</li>
            <li>You get a notification. <span className="font-medium text-foreground">Verified</span>: the badge appears next to your name. <span className="font-medium text-foreground">Rejected</span>: you see the reason and can submit again.</li>
          </ol>
        </div>
        <div className="rounded-xl border border-border p-4">
          <div className="flex items-center gap-2"><LockKeyhole className="h-4 w-4 text-primary" aria-hidden="true" /><h4 className="font-semibold text-sm">Your privacy</h4></div>
          <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
            <li className="flex gap-2"><Eye className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />Your CNIC number and photos are never shown on your microsite, your pitches or to investors. Only the badge is public.</li>
            <li className="flex gap-2"><LockKeyhole className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />Photos are kept in private storage that only authorised reviewers can open, and are deleted after the review.</li>
            <li className="flex gap-2"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />After the review the full CNIC number is erased; only its last four digits are kept.</li>
          </ul>
        </div>
      </div>
    </div>
  );
};
