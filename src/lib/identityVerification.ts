import { supabase } from "@/integrations/supabase/client";
import { UploadCancelledError, uploadWithProgress } from "@/lib/storageUpload";

// Entrepreneur identity verification (CNIC) and the public "Verified" badge.
//
// An entrepreneur submits their legal name, CNIC number and three photos. Photos go to the private bucket
// identity-documents (folder = their user id); the details go through submit_identity_verification(), which checks
// everything again on the server. A person authorised by the platform operator reviews each submission by hand in the
// Supabase dashboard (supabase/identity-review.md); nothing in the app can mark anyone verified, and no automated
// CNIC check is integrated. The app only ever reads the owner's own status, name and last four CNIC digits, and,
// for the badge, which user ids are verified (verified_entrepreneurs).

export const IDENTITY_BUCKET = "identity-documents";
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const PHOTO_ACCEPT = PHOTO_TYPES.join(",");

// Must stay word for word the same as the text stored by submit_identity_verification()
// (supabase/migrations/20261201090000_identity_verification.sql); a test compares them.
export const CONSENT_TEXT =
  "I confirm that this CNIC is mine and that the details I entered match it. I agree that PitchBridge may review these photos to verify my identity, and I understand that they are deleted after the review.";

export type VerificationStatus = "not_submitted" | "pending" | "verified" | "rejected";

export const STATUS_LABELS: Record<VerificationStatus, string> = {
  not_submitted: "Not submitted",
  pending: "Pending verification",
  verified: "Verified",
  rejected: "Rejected",
};

export type MyVerification = {
  status: VerificationStatus;
  legalName: string | null;
  cnicLast4: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  // The public profile name the reviewer approved; the badge shows only while the profile still has this name.
  verifiedName: string | null;
  rejectionReason: string | null;
};

export const NOT_SUBMITTED: MyVerification = {
  status: "not_submitted", legalName: null, cnicLast4: null, submittedAt: null, reviewedAt: null, verifiedName: null, rejectionReason: null,
};

// Publishing a new pitch needs a submitted identity: pending is enough, the badge waits for the review.
export const canPublishWith = (status: VerificationStatus) => status === "pending" || status === "verified";

// Same comparison as identity_review.name_key() in the database.
export const nameKey = (name: string | null | undefined) => (name ?? "").trim().replace(/\s+/g, " ").toLowerCase();

// Verified, and the profile still carries the approved name, so the badge is actually showing.
export const badgeShowing = (v: MyVerification, profileName: string | null | undefined) =>
  v.status === "verified" && !!v.verifiedName && nameKey(v.verifiedName) === nameKey(profileName);

// ---------- the form ----------

export const cnicDigits = (input: string) => input.replace(/\D/g, "").slice(0, 13);

// Formats as you type: 3520212345671 -> 35202-1234567-1.
export const formatCnic = (input: string) => {
  const d = cnicDigits(input);
  if (d.length <= 5) return d;
  if (d.length <= 12) return `${d.slice(0, 5)}-${d.slice(5)}`;
  return `${d.slice(0, 5)}-${d.slice(5, 12)}-${d.slice(12)}`;
};

export const validateCnic = (input: string): string | null => {
  if (/[^\d\s-]/.test(input)) return "A CNIC number has digits only, for example 35202-1234567-1.";
  if (input.replace(/\D/g, "").length !== 13) return "Enter your 13-digit CNIC number, for example 35202-1234567-1.";
  return null;
};

export const cleanLegalName = (name: string) => name.trim().replace(/\s+/g, " ");

export const validateLegalName = (name: string): string | null => {
  const n = cleanLegalName(name);
  if (n.length < 3) return "Enter your full legal name exactly as it is printed on your CNIC.";
  if (n.length > 100) return "The name can have at most 100 characters.";
  if (!/^\p{L}[\p{L}\p{M} .'-]*$/u.test(n)) return "Use letters, spaces, dots, apostrophes and hyphens only, as on your CNIC.";
  return null;
};

export type PhotoKind = "front" | "back" | "selfie";
export const PHOTO_KINDS: PhotoKind[] = ["front", "back", "selfie"];

export const PHOTO_FIELDS: Record<PhotoKind, { label: string; hint: string; missing: string }> = {
  front: {
    label: "Front of your CNIC",
    hint: "The side with your photo, name and CNIC number. All four corners visible, no glare.",
    missing: "Add a photo of the front of your CNIC.",
  },
  back: {
    label: "Back of your CNIC",
    hint: "The side with the barcode. All four corners visible.",
    missing: "Add a photo of the back of your CNIC.",
  },
  selfie: {
    label: "You holding your CNIC",
    hint: "A clear photo of your face with the front of the CNIC held next to it, so the reviewer can see the card is yours.",
    missing: "Add a photo of yourself holding your CNIC.",
  },
};

export const validatePhoto = (file: File | null | undefined, kind: PhotoKind): string | null => {
  if (!file) return PHOTO_FIELDS[kind].missing;
  if (!(PHOTO_TYPES as readonly string[]).includes(file.type)) return "Use a JPG, PNG or WebP photo.";
  if (file.size <= 0) return "This file is empty. Choose the photo again.";
  if (file.size > MAX_PHOTO_BYTES) return "Each photo can be at most 5 MB.";
  return null;
};

const EXTENSIONS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
export const photoPath = (userId: string, folder: string, kind: PhotoKind, type: string) =>
  `${userId}/${folder}/${kind}.${EXTENSIONS[type] ?? "jpg"}`;

export type IdentityForm = { legalName: string; cnic: string; photos: Partial<Record<PhotoKind, File | null>>; consent: boolean };
export type IdentityFormErrors = Partial<Record<"legalName" | "cnic" | "consent" | PhotoKind, string>>;

export const validateIdentityForm = (form: IdentityForm): IdentityFormErrors => {
  const errors: IdentityFormErrors = {};
  const name = validateLegalName(form.legalName);
  if (name) errors.legalName = name;
  const cnic = validateCnic(form.cnic);
  if (cnic) errors.cnic = cnic;
  for (const kind of PHOTO_KINDS) {
    const problem = validatePhoto(form.photos[kind], kind);
    if (problem) errors[kind] = problem;
  }
  if (!form.consent) errors.consent = "Confirm that the CNIC is yours and that you agree to the review.";
  return errors;
};

// ---------- errors ----------

const messageOf = (err: unknown) =>
  err instanceof Error ? err.message
    : typeof err === "object" && err && "message" in err ? String((err as { message: unknown }).message)
    : typeof err === "string" ? err : "";

// The database guard that stops publishing before the profile & identity form is complete
// (supabase/migrations/20261203090000_entrepreneur_profile_gate.sql).
export const isPublishBlockedError = (err: unknown) => messageOf(err).includes("PBID20");

export const PUBLISH_BLOCKED_MESSAGE = "Complete your profile and identity form before publishing a pitch.";

export const identityErrorMessage = (err: unknown): string => {
  const raw = messageOf(err);
  const coded = raw.match(/PBID\d+:\s*([\s\S]*)$/);
  if (coded) return coded[1].trim();
  // storageUpload's messages are worded for pitch materials.
  if (/larger than storage allows/i.test(raw)) return "Each photo can be at most 5 MB.";
  if (/does not accept this type/i.test(raw)) return "Use a JPG, PNG or WebP photo.";
  if (/only upload files to your own/i.test(raw)) return "Only entrepreneur accounts can upload identity photos. Try signing in again.";
  if (/already exists/i.test(raw)) return "The upload clashed with an earlier one. Please submit again.";
  return raw || "Something went wrong. Please try again.";
};

// ---------- reading your own status ----------

const OWNER_COLUMNS = "status, legal_name, cnic_last4, submitted_at, reviewed_at, verified_name, rejection_reason";

type OwnerRow = {
  status: string; legal_name: string | null; cnic_last4: string | null; submitted_at: string | null;
  reviewed_at: string | null; verified_name: string | null; rejection_reason: string | null;
};

const toStatus = (value: string): VerificationStatus =>
  value === "pending" || value === "verified" || value === "rejected" ? value : "not_submitted";

// The latest submission decides the status (a verified account cannot submit again, so it is always the newest).
export async function loadMyVerification(userId: string): Promise<MyVerification> {
  const { data, error } = await supabase
    .from("identity_verifications").select(OWNER_COLUMNS).eq("user_id", userId)
    .order("submitted_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  const row = data as OwnerRow | null;
  if (!row) return NOT_SUBMITTED;
  return {
    status: toStatus(row.status),
    legalName: row.legal_name, cnicLast4: row.cnic_last4, submittedAt: row.submitted_at, reviewedAt: row.reviewed_at,
    verifiedName: row.verified_name, rejectionReason: row.rejection_reason,
  };
}

// ---------- submitting ----------

export type SubmitIdentityInput = {
  userId: string;
  form: IdentityForm;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
};

// Uploads the three photos into a new folder of their own, then records the submission. Throws an Error with a
// message ready to show. Uploaded photos of a submission that then fails stay private and are cleaned up by the reviewer.
export async function submitIdentityVerification({ userId, form, onProgress, signal }: SubmitIdentityInput): Promise<void> {
  const problems = validateIdentityForm(form);
  const first = Object.values(problems)[0];
  if (first) throw new Error(first);

  const folder = crypto.randomUUID();
  const files = PHOTO_KINDS.map(kind => ({ kind, file: form.photos[kind] as File }));
  const total = files.reduce((sum, f) => sum + f.file.size, 0) || 1;
  let done = 0;
  const paths = {} as Record<PhotoKind, string>;
  for (const { kind, file } of files) {
    const path = photoPath(userId, folder, kind, file.type);
    try {
      await uploadWithProgress({
        bucket: IDENTITY_BUCKET, path, file, contentType: file.type, signal,
        onProgress: f => onProgress?.(Math.min(0.95, ((done + f * file.size) / total) * 0.95)),
      });
    } catch (err) {
      if (err instanceof UploadCancelledError) throw err;
      throw new Error(`${PHOTO_FIELDS[kind].label}: ${identityErrorMessage(err)}`);
    }
    done += file.size;
    paths[kind] = path;
  }

  const { error } = await supabase.rpc("submit_identity_verification", {
    _legal_name: cleanLegalName(form.legalName),
    _cnic: cnicDigits(form.cnic),
    _front_path: paths.front,
    _back_path: paths.back,
    _selfie_path: paths.selfie,
    _consent: form.consent,
  });
  if (error) throw new Error(identityErrorMessage(error));
  onProgress?.(1);
}

// ---------- the badge ----------

// Badges are asked for in batches: every card on a page asks for its founder, and one request answers them all.
// Answers are remembered for the session; a failed request is forgotten so a later page can try again.
const known = new Map<string, Promise<boolean>>();
let waiting: { id: string; resolve: (verified: boolean) => void }[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
const BATCH = 200;

const flush = async () => {
  const batch = waiting;
  waiting = [];
  timer = null;
  const ids = [...new Set(batch.map(b => b.id))];
  const verified = new Set<string>();
  const failed = new Set<string>();
  for (let i = 0; i < ids.length; i += BATCH) {
    const chunk = ids.slice(i, i + BATCH);
    try {
      const { data, error } = await supabase.rpc("verified_entrepreneurs", { _user_ids: chunk });
      if (error || !Array.isArray(data)) throw error ?? new Error("no answer");
      for (const row of data as { user_id: string }[]) verified.add(row.user_id);
    } catch {
      chunk.forEach(id => failed.add(id));
    }
  }
  for (const id of failed) known.delete(id);
  batch.forEach(b => b.resolve(verified.has(b.id)));
};

export function isVerifiedEntrepreneur(userId: string): Promise<boolean> {
  const cached = known.get(userId);
  if (cached) return cached;
  const answer = new Promise<boolean>(resolve => {
    waiting.push({ id: userId, resolve });
    if (!timer) timer = setTimeout(() => { void flush(); }, 0);
  });
  known.set(userId, answer);
  return answer;
}

// After your own status changes, or between tests.
export const forgetVerifiedEntrepreneurs = (userId?: string) => {
  if (userId) known.delete(userId);
  else known.clear();
};
