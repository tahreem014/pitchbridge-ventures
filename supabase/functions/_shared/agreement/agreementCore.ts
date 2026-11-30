// The agreement model that does not depend on the browser or on Supabase: types, labels, formatting and the
// rules for signing. It is shared by the website (through src/lib/agreements.ts) and by the agreement-signing
// server function, so the signed PDF made on the server is built from exactly the same code as the preview.
// Keep this file free of imports from src/ and of anything that only exists in a browser or in Deno.

export type AgreementStatus = "draft" | "executed" | "cancelled" | "rejected" | "expired";
// The document type. equity, loan and other are the three kinds of investment agreement; every other participation
// type has a document of its own.
export type InvestmentType = "equity" | "loan" | "other";
export type AgreementType = InvestmentType | "co_founder" | "equity_holder" | "contractor";
// How a participant takes part in a startup. A kind of participation, never an account role: one person can be an
// investor in one startup and a contractor in another.
export type ParticipationType = "co_founder" | "equity_holder" | "investor" | "contractor";
export type Repayment = "monthly" | "quarterly" | "at_maturity";
// Who owns the work a contractor creates: the startup, the contractor with a licence to the startup, or the contractor.
export type IpOwnership = "startup" | "licensed" | "contractor";
// "investor" is the participant's side of an agreement (the name the database has always used), whatever the type.
export type PartyKey = "investor" | "entrepreneur";
// "confirm" is the old one-click confirmation; "typed_name_otp" is the electronic signature.
export type SignatureMethod = "confirm" | "typed_name_otp";

export const TEMPLATE_V1 = "agreement-template-v1";
export const TEMPLATE_V2 = "agreement-template-v2";
// v3 has a separate document for each participation type.
export const TEMPLATE_V3 = "agreement-template-v3";
// v4 is v3 plus the "Idea ownership and contribution protection" section. Every new agreement uses it, and so does
// any draft whose terms are saved again.
export const TEMPLATE_V4 = "agreement-template-v4";
export const CURRENT_TEMPLATE = TEMPLATE_V4;
// Agreements written on the v1 template were confirmed with one click. Their wording never changes.
export const isElectronicTemplate = (template: string) => template !== TEMPLATE_V1;
// Only v4 documents have the ownership section; older ones keep the wording they were written (or signed) on.
export const hasOwnershipSection = (template: string) => template === TEMPLATE_V4;

export const TYPE_LABELS: Record<AgreementType, string> = {
  equity: "Equity investment", loan: "Loan", other: "Other arrangement",
  co_founder: "Co-founder partnership", equity_holder: "Equity holding", contractor: "Contractor services",
};

export const PARTICIPATION_TYPES: ParticipationType[] = ["co_founder", "equity_holder", "investor", "contractor"];
export const PARTICIPATION_LABELS: Record<ParticipationType, string> = {
  co_founder: "Co-founder", equity_holder: "Equity holder", investor: "Investor", contractor: "Contractor",
};
// The participant's name in the document ("the Investor", "the Co-founder", ...).
export const PARTY_TITLES: Record<ParticipationType, string> = {
  co_founder: "Co-founder", equity_holder: "Equity Holder", investor: "Investor", contractor: "Contractor",
};
export const DOCUMENT_TITLES: Record<ParticipationType, string> = {
  co_founder: "Co-founder Agreement", equity_holder: "Equity Holder Agreement", investor: "Investment Agreement", contractor: "Contractor Agreement",
};
export const IP_LABELS: Record<IpOwnership, string> = {
  startup: "The startup owns the work",
  licensed: "The contractor owns it; the startup gets a licence",
  contractor: "The contractor owns the work",
};
export const IP_CHOICES: IpOwnership[] = ["startup", "licensed", "contractor"];
// The same choice for any participation type ("contractor" is the stored value for "the participant keeps it").
export const ipOwnershipLabel = (choice: IpOwnership, type: ParticipationType) => {
  if (choice === "startup") return IP_LABELS.startup;
  const role = PARTICIPATION_LABELS[type].toLowerCase();
  return choice === "licensed" ? `The ${role} owns it; the startup gets a licence` : `The ${role} owns the work`;
};

// What happens to the original idea and the intellectual property that existed before the agreement (template v4).
// Nothing is transferred or licensed unless the parties choose so and write down the terms.
export type ExistingIp = "retained" | "licensed" | "transferred";
export const EXISTING_IP_CHOICES: ExistingIp[] = ["retained", "licensed", "transferred"];
export const EXISTING_IP_LABELS: Record<ExistingIp, string> = {
  retained: "Not transferred or licensed",
  licensed: "Licensed on written terms",
  transferred: "Transferred on written terms",
};
export const EXISTING_IP_HELP: Record<ExistingIp, string> = {
  retained: "The original idea and existing IP stay with their owner. The participant may only use them to carry out this agreement.",
  licensed: "The owner keeps them and gives the participant permission to use them on the terms you write.",
  transferred: "Some existing IP changes owner. Write exactly what is transferred and to whom.",
};
export const isExistingIp = (value: unknown): value is ExistingIp => (EXISTING_IP_CHOICES as unknown[]).includes(value);

// What a new agreement expects from the participant until the parties write their own (the database uses the same text).
export const defaultExpectedContributions = (type: ParticipationType, amount: number | null): string => {
  switch (type) {
    case "investor":
      return "Provide the funds set out in this agreement on the agreed schedule. Any advice, introductions or other help the Investor offers is voluntary unless this agreement says otherwise.";
    case "equity_holder":
      return amount == null
        ? "No work or money is expected in return for the equity, unless the conditions in this agreement say otherwise."
        : "Pay the agreed price for the equity on the agreed schedule. No work is expected unless the conditions in this agreement say otherwise.";
    case "co_founder":
      return "Work on the Project in the role and with the time commitment set out in this agreement, and carry out the responsibilities listed in it.";
    case "contractor":
      return "Deliver the services and deliverables set out in this agreement, to the agreed timeline.";
  }
};
export const DEFAULT_CREATOR_ROLE = "Founder";

// The original creator record, copied into a v4 agreement by the database from the idea's ownership history. People
// cannot edit it, and it is part of what each party signs.
export interface IdeaOrigin {
  creator_id: string | null;
  creator_name: string | null;
  idea_title: string | null;     // the title when the idea was first submitted
  submitted_at: string;          // ISO time, UTC
  pitch_version: number | null;  // the version of the pitch the record matches
  content_hash: string | null;   // fingerprint of the original pitch
  source: "submission" | "backfill" | "idea";
}

export const INVESTMENT_TYPES: InvestmentType[] = ["equity", "loan", "other"];
export const isInvestmentType = (type: string): type is InvestmentType => (INVESTMENT_TYPES as string[]).includes(type);
export const participationOf = (type: AgreementType): ParticipationType => (isInvestmentType(type) ? "investor" : type);
export const isParticipationType = (value: unknown): value is ParticipationType => (PARTICIPATION_TYPES as unknown[]).includes(value);

// The document's title and the participant's role in it.
export const documentTitle = (a: { participationType: ParticipationType }) => DOCUMENT_TITLES[a.participationType];
export const partyTitle = (a: { participationType: ParticipationType }) => PARTY_TITLES[a.participationType];
// "Investment agreement", "Co-founder agreement": the title in a sentence.
export const documentName = (a: { participationType: ParticipationType }) => {
  const title = documentTitle(a);
  return title.charAt(0) + title.slice(1).toLowerCase();
};
export const REPAYMENT_LABELS: Record<Repayment, string> = { monthly: "Monthly", quarterly: "Quarterly", at_maturity: "All at the end of the loan" };
export const STATUS_LABELS: Record<AgreementStatus, string> = {
  draft: "Pending signatures", executed: "Fully signed", cancelled: "Cancelled", rejected: "Rejected", expired: "Expired",
};

// The numbers the signing process runs on. The database and the server function enforce the same ones.
export const SIGNING = { codeLength: 6, codeMinutes: 10, maxAttempts: 5, resendSeconds: 60, windowDays: 14 } as const;

export interface ScheduleItem { due_date: string; amount: number; note?: string }

// What the agreement says, as stored in the database (only the fields of its type are present).
// `investor_responsibilities` holds the participant's responsibilities, whatever the participation type.
export interface AgreementTerms {
  governing_law: string;
  founder_responsibilities: string;
  investor_responsibilities: string;
  additional_terms: string;
  schedule: ScheduleItem[];      // empty when no money goes into the project
  ip_terms?: string;             // template v3, any type: extra intellectual property terms
  termination_terms?: string;    // template v3, any type: extra duration and termination terms
  contribution_terms?: string;   // template v3, any type: how contributions are recognised and what is agreed about the idea's ownership
                                 // (in v4: how future contributions are handled)
  // template v4, any type: idea ownership and contribution protection
  idea_origin?: IdeaOrigin;      // set by the database only
  creator_role?: string;         // the original creator's role in the startup
  existing_ip?: ExistingIp;      // what happens to the original idea and the existing IP
  existing_ip_details?: string;  // the licence or transfer terms (only when licensed or transferred)
  expected_contributions?: string;
  ownership_change_terms?: string;
  // investment (equity, loan, other)
  equity_percent?: number;       // also co-founder (optional) and equity holder
  interest_rate?: number;
  term_months?: number;
  repayment?: Repayment;
  arrangement_title?: string;
  arrangement_description?: string;
  expected_returns?: string;
  investment_conditions?: string;
  // co-founder
  role_title?: string;
  decision_rights?: string;
  time_commitment?: string;
  vesting?: string;
  exit_conditions?: string;
  // equity holder
  ownership_rights?: string;
  equity_conditions?: string;
  // contractor
  services?: string;
  deliverables?: string;
  timeline?: string;
  compensation_terms?: string;
  compensation_amount?: number;
  ip_ownership?: IpOwnership;
}

export interface Party { id: string; name: string; email: string | null; avatar: string | null }

// One signature (or, for agreements confirmed before electronic signing existed, one confirmation).
export interface ConfirmationItem {
  id: string; userId: string; party: PartyKey; version: number; hash: string;
  name: string | null; email: string | null; ip: string | null; userAgent: string | null; confirmedAt: string;
  method: SignatureMethod;
  signatureName: string | null;     // the full legal name the person typed
  consentGiven: boolean;
  consentText: string | null;       // the exact statement they agreed to
  reviewedAt: string | null;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
}

export interface FinalPdf { path: string; sha256: string; createdAt: string }

export interface AgreementItem {
  id: string;
  proposalId: string;
  ideaId: string;
  ideaTitle: string | null;       // null when the idea is no longer visible to this person
  type: AgreementType;
  participationType: ParticipationType;
  amount: number | null;          // money the participant puts into the project; null when there is none
  terms: AgreementTerms;
  version: number;
  hash: string;
  status: AgreementStatus;
  templateVersion: string;
  executedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;       // the signing deadline of the current version
  rejectedAt: string | null;
  rejectedBy: string | null;
  rejectionReason: string | null;
  expiredAt: string | null;
  finalPdf: FinalPdf | null;      // the stored, signed PDF (only once both parties have signed)
  investor: Party;
  founder: Party;
  confirmations: ConfirmationItem[];
}

// ---------- formatting ----------

const exactMoney = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const formatExactMoney = (value: number) => exactMoney.format(value || 0);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// "2026-12-01" -> "Dec 1, 2026" (written by hand so the server needs no date library)
export const formatDay = (value: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const month = m ? MONTHS[Number(m[2]) - 1] : undefined;
  return m && month ? `${month} ${Number(m[3])}, ${m[1]}` : value;
};

export const impliedValuation = (amount: number, equityPercent: number) => (equityPercent > 0 ? amount / (equityPercent / 100) : null);

// ---------- who has signed ----------

// Who has signed the version that is currently on the table. Signatures on earlier versions no longer count.
export const confirmedNow = (a: Pick<AgreementItem, "version" | "confirmations">): Record<PartyKey, ConfirmationItem | null> => ({
  investor: a.confirmations.find(c => c.party === "investor" && c.version === a.version) ?? null,
  entrepreneur: a.confirmations.find(c => c.party === "entrepreneur" && c.version === a.version) ?? null,
});

export type SigningStatus = "pending" | "partial" | "signed" | "rejected" | "expired" | "cancelled";

export const SIGNING_LABELS: Record<SigningStatus, string> = {
  pending: "Pending signatures", partial: "Partially signed", signed: "Fully signed", rejected: "Rejected", expired: "Expired", cancelled: "Cancelled",
};

// The status people see: the stored status, with "pending" split into nobody signed yet / one party has signed.
export const signingStatus = (a: Pick<AgreementItem, "status" | "version" | "confirmations">): SigningStatus => {
  if (a.status === "executed") return "signed";
  if (a.status === "rejected" || a.status === "expired" || a.status === "cancelled") return a.status;
  const signed = confirmedNow(a);
  const count = Number(!!signed.investor) + Number(!!signed.entrepreneur);
  return count === 0 ? "pending" : count === 1 ? "partial" : "signed";
};

// ---------- the signature itself ----------

export const normalizeLegalName = (value: string) => value.replace(/\s+/g, " ").trim();

// Latin letters only: the signed PDF is drawn with a standard font that cannot show other scripts, and a name that
// printed as "????" would not be a usable record of who signed. The database applies the same rule.
export const LEGAL_NAME_PATTERN = /^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ .'’-]*$/;

export const validateLegalName = (value: string): string | null => {
  const name = normalizeLegalName(value);
  if (name.length === 0) return "Type your full legal name";
  if (name.length > 120) return "Your name can have at most 120 characters";
  if (!LEGAL_NAME_PATTERN.test(name)) return "Use the letters of your name only (A to Z, with accents), plus spaces, dots, hyphens and apostrophes";
  if (name.length < 3 || name.split(" ").length < 2) return "Type your full legal name: first and last name";
  return null;
};

// What the person agrees to when they tick the box. The database stores the same sentence with each signature.
export const consentStatement = (a: { version: number; ideaTitle: string | null }) =>
  `I have read version ${a.version} of the agreement for "${a.ideaTitle ?? "this project"}" in full and I agree to sign it electronically. ` +
  "I understand that typing my full legal name and confirming my email with a one-time code has the same effect as signing on paper.";

export const maskEmail = (email: string) => {
  const [name = "", domain = ""] = email.split("@");
  if (!domain) return "your registered email";
  return `${name.slice(0, 2)}${"*".repeat(Math.max(1, Math.min(name.length - 2, 6)))}@${domain}`;
};

// ---------- reading rows from the database ----------

export interface AgreementRow {
  id: string; proposal_id: string; idea_id: string; investor_id: string; entrepreneur_id: string; agreement_type: string; amount: number | string | null;
  participation_type?: string | null;
  terms: unknown; version: number; terms_hash: string; status: string; template_version: string; parties: unknown;
  executed_at: string | null; cancelled_at: string | null; created_at: string; updated_at: string;
  expires_at: string | null; rejected_at: string | null; rejected_by: string | null; rejection_reason: string | null; expired_at: string | null;
  final_pdf_path: string | null; final_pdf_sha256: string | null; final_pdf_at: string | null;
}

export interface ConfirmationRow {
  id: string; agreement_id: string; user_id: string; party: string; version: number; terms_hash: string;
  name: string | null; email: string | null; ip_address: string | null; user_agent: string | null; confirmed_at: string;
  signature_method: string; signature_name: string | null; consent_given: boolean; consent_text: string | null;
  reviewed_at: string | null; email_verified: boolean; email_verified_at: string | null;
}

export interface ProfileRow { id: string; full_name: string | null; avatar_url: string | null }

export const AGREEMENT_COLUMNS =
  "id, proposal_id, idea_id, investor_id, entrepreneur_id, agreement_type, participation_type, amount, terms, version, terms_hash, status, template_version, parties, " +
  "executed_at, cancelled_at, created_at, updated_at, expires_at, rejected_at, rejected_by, rejection_reason, expired_at, final_pdf_path, final_pdf_sha256, final_pdf_at";
export const CONFIRMATION_COLUMNS =
  "id, agreement_id, user_id, party, version, terms_hash, name, email, ip_address, user_agent, confirmed_at, " +
  "signature_method, signature_name, consent_given, consent_text, reviewed_at, email_verified, email_verified_at";

export const toTerms = (value: unknown): AgreementTerms => {
  const t = (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
  const str = (key: string) => (typeof t[key] === "string" ? (t[key] as string) : "");
  const numeric = (key: string) => (typeof t[key] === "number" ? (t[key] as number) : undefined);
  const optional = (key: string) => (typeof t[key] === "string" ? (t[key] as string) : undefined);
  const schedule = Array.isArray(t.schedule) ? (t.schedule as Record<string, unknown>[]) : [];
  const ip = optional("ip_ownership");
  const terms: AgreementTerms = {
    governing_law: str("governing_law"),
    founder_responsibilities: str("founder_responsibilities"),
    investor_responsibilities: str("investor_responsibilities"),
    additional_terms: str("additional_terms"),
    schedule: schedule.map(s => ({ due_date: String(s.due_date ?? ""), amount: Number(s.amount ?? 0), ...(typeof s.note === "string" && s.note ? { note: s.note } : {}) })),
    equity_percent: numeric("equity_percent"),
    interest_rate: numeric("interest_rate"),
    term_months: numeric("term_months"),
    repayment: typeof t.repayment === "string" ? (t.repayment as Repayment) : undefined,
    arrangement_title: optional("arrangement_title"),
    arrangement_description: optional("arrangement_description"),
  };
  // Template v3 fields, only when stored, so an older agreement reads exactly as it did.
  const extra: Partial<AgreementTerms> = {
    ip_terms: optional("ip_terms"), termination_terms: optional("termination_terms"), contribution_terms: optional("contribution_terms"),
    expected_returns: optional("expected_returns"), investment_conditions: optional("investment_conditions"),
    role_title: optional("role_title"), decision_rights: optional("decision_rights"), time_commitment: optional("time_commitment"),
    vesting: optional("vesting"), exit_conditions: optional("exit_conditions"),
    ownership_rights: optional("ownership_rights"), equity_conditions: optional("equity_conditions"),
    services: optional("services"), deliverables: optional("deliverables"), timeline: optional("timeline"),
    compensation_terms: optional("compensation_terms"), compensation_amount: numeric("compensation_amount"),
    ip_ownership: ip === "startup" || ip === "licensed" || ip === "contractor" ? ip : undefined,
    // template v4
    idea_origin: toIdeaOrigin(t.idea_origin), creator_role: optional("creator_role"),
    existing_ip: isExistingIp(t.existing_ip) ? t.existing_ip : undefined, existing_ip_details: optional("existing_ip_details"),
    expected_contributions: optional("expected_contributions"), ownership_change_terms: optional("ownership_change_terms"),
  };
  for (const [key, value] of Object.entries(extra)) if (value !== undefined) (terms as unknown as Record<string, unknown>)[key] = value;
  return terms;
};

function toIdeaOrigin(value: unknown): IdeaOrigin | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const o = value as Record<string, unknown>;
  if (typeof o.submitted_at !== "string") return undefined;
  const text = (key: string) => (typeof o[key] === "string" && (o[key] as string).trim() ? (o[key] as string) : null);
  return {
    creator_id: text("creator_id"), creator_name: text("creator_name"), idea_title: text("idea_title"), submitted_at: o.submitted_at,
    pitch_version: typeof o.pitch_version === "number" ? o.pitch_version : null, content_hash: text("content_hash"),
    source: o.source === "submission" || o.source === "backfill" ? o.source : "idea",
  };
}

type Snapshot = { name?: string | null; email?: string | null } | undefined;

const memberName = (name?: string | null) => name?.trim() || "PitchBridge member";

export const toConfirmation = (c: ConfirmationRow): ConfirmationItem => ({
  id: c.id, userId: c.user_id, party: c.party as PartyKey, version: c.version, hash: c.terms_hash, name: c.name, email: c.email,
  ip: c.ip_address, userAgent: c.user_agent, confirmedAt: c.confirmed_at,
  method: c.signature_method === "typed_name_otp" ? "typed_name_otp" : "confirm",
  signatureName: c.signature_name, consentGiven: !!c.consent_given, consentText: c.consent_text, reviewedAt: c.reviewed_at,
  emailVerified: !!c.email_verified, emailVerifiedAt: c.email_verified_at,
});

// Builds the agreement the pages and the PDF work from. `confirmations` are the rows of THIS agreement only.
export function toAgreementItem(row: AgreementRow, ctx: { ideaTitle: string | null; profiles: Map<string, ProfileRow>; confirmations: ConfirmationRow[] }): AgreementItem {
  const snapshot = (row.parties ?? {}) as { investor?: Snapshot; entrepreneur?: Snapshot };
  // Names and emails come from what the document recorded when it was signed, else from the profile and the signatures.
  const party = (id: string, key: PartyKey): Party => {
    const signed = ctx.confirmations.find(c => c.party === key);
    const snap = snapshot[key];
    return {
      id,
      name: memberName(snap?.name ?? ctx.profiles.get(id)?.full_name),
      email: snap?.email ?? signed?.email ?? null,
      avatar: ctx.profiles.get(id)?.avatar_url ?? null,
    };
  };
  const type = row.agreement_type as AgreementType;
  return {
    id: row.id, proposalId: row.proposal_id, ideaId: row.idea_id, ideaTitle: ctx.ideaTitle,
    type, participationType: isParticipationType(row.participation_type) ? row.participation_type : participationOf(type),
    amount: row.amount == null ? null : Number(row.amount), terms: toTerms(row.terms), version: row.version,
    hash: row.terms_hash, status: row.status as AgreementStatus, templateVersion: row.template_version,
    executedAt: row.executed_at, cancelledAt: row.cancelled_at, createdAt: row.created_at, updatedAt: row.updated_at,
    expiresAt: row.expires_at ?? null, rejectedAt: row.rejected_at ?? null, rejectedBy: row.rejected_by ?? null,
    rejectionReason: row.rejection_reason ?? null, expiredAt: row.expired_at ?? null,
    finalPdf: row.final_pdf_path && row.final_pdf_sha256 ? { path: row.final_pdf_path, sha256: row.final_pdf_sha256, createdAt: row.final_pdf_at ?? row.executed_at ?? row.updated_at } : null,
    investor: party(row.investor_id, "investor"), founder: party(row.entrepreneur_id, "entrepreneur"),
    confirmations: ctx.confirmations.map(toConfirmation),
  };
}
