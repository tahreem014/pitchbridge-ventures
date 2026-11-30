// The Terms of Service and Privacy Policy: where they live, which version is current, and how acceptance is recorded.
// The versions must match public.current_policy_version() in the database. When a document changes, change its text
// (src/lib/legalContent.ts), its version here and in the database together; everyone is then asked to accept it once.

export type PolicyDocument = "terms_of_service" | "privacy_policy";

export const TERMS_PATH = "/terms";
export const PRIVACY_PATH = "/privacy";

export const POLICY_VERSIONS: Record<PolicyDocument, string> = {
  terms_of_service: "2026-11-30",
  privacy_policy: "2026-11-30",
};

export const POLICY_TITLES: Record<PolicyDocument, string> = {
  terms_of_service: "Terms of Service",
  privacy_policy: "Privacy Policy",
};

export const POLICY_PATHS: Record<PolicyDocument, string> = {
  terms_of_service: TERMS_PATH,
  privacy_policy: PRIVACY_PATH,
};

export const POLICY_DOCUMENTS: PolicyDocument[] = ["terms_of_service", "privacy_policy"];

// Shown on both documents: they are drafts and have not been reviewed by a lawyer.
export const DRAFT_NOTICE =
  "This is a draft platform policy written for PitchBridge. It has not yet been reviewed by a lawyer and should be reviewed by a qualified legal professional before PitchBridge is used in production.";

// The two separate signup / acceptance boxes.
export type PolicyConsent = Record<PolicyDocument, boolean>;
export const noConsent = (): PolicyConsent => ({ terms_of_service: false, privacy_policy: false });
export const fullConsent = (c: PolicyConsent) => c.terms_of_service && c.privacy_policy;

export interface PolicyAcceptance { document: string; version: string; accepted_at: string; source: string }

// True when the person has accepted the current version of both documents.
export const hasAcceptedCurrent = (rows: Pick<PolicyAcceptance, "document" | "version">[] | null | undefined) =>
  POLICY_DOCUMENTS.every(doc => (rows ?? []).some(r => r.document === doc && r.version === POLICY_VERSIONS[doc]));

// The newest acceptance of the current version of a document, if any.
export const currentAcceptance = (rows: PolicyAcceptance[] | null | undefined, doc: PolicyDocument) =>
  (rows ?? []).filter(r => r.document === doc && r.version === POLICY_VERSIONS[doc])
    .sort((a, b) => b.accepted_at.localeCompare(a.accepted_at))[0] ?? null;

// What the signup form sends with the new account, so the database records both acceptances when it is created.
export const signupConsentMetadata = () => ({
  terms_version: POLICY_VERSIONS.terms_of_service,
  privacy_version: POLICY_VERSIONS.privacy_policy,
});

// The arguments of accept_platform_policies().
export const acceptPoliciesArgs = () => ({
  _terms_version: POLICY_VERSIONS.terms_of_service,
  _privacy_version: POLICY_VERSIONS.privacy_policy,
});

export const formatPolicyDate = (version: string) => {
  const date = new Date(`${version}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? version : date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
};
