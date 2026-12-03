import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import {
  AGREEMENT_COLUMNS, CONFIRMATION_COLUMNS, AgreementItem, AgreementRow, AgreementType, AgreementTerms, CURRENT_TEMPLATE, ConfirmationRow, DEFAULT_CREATOR_ROLE,
  ExistingIp, FinalPdf, InvestmentType, IpOwnership, PARTICIPATION_LABELS, ParticipationType, PartyKey, Party, ProfileRow, Repayment, confirmedNow,
  defaultExpectedContributions, formatDay, formatExactMoney, isElectronicTemplate, isExistingIp, isInvestmentType, participationOf, toAgreementItem,
} from "@/lib/agreementCore";
import { formatWhen } from "@/lib/pitchAccess";
import { formatMoney } from "@/lib/portfolio";

// The agreement model (types, labels, signing status, formatting) lives in agreementCore so the signing server
// function can use the very same code. Everything is re-exported here, so the rest of the app imports from one place.
export * from "@/lib/agreementCore";

// The three kinds of investment agreement. Agreements for the other participation types keep their one type.
export const AGREEMENT_TYPES: InvestmentType[] = ["equity", "loan", "other"];
export const TYPE_HELP: Record<InvestmentType, string> = {
  equity: "The investor receives a share of the company in exchange for the money.",
  loan: "The founder borrows the money and pays it back over time, usually with interest.",
  other: "Anything else, such as a revenue share. Describe it in your own words.",
};

export const MAX_PAYMENTS = 12;
export const LIMITS = {
  governingLaw: 120, responsibilities: 2000, additionalTerms: 3000, paymentNote: 120, title: 80, description: 3000, rejectionReason: 500,
  longText: 2000, returns: 1000, roleTitle: 120, timeCommitment: 200, vesting: 1000, timeline: 300, compensation: 1000,
};
// Note: LIMITS.roleTitle (120) is also the limit of the original creator's role.

// The participant's role in words ("investor", "co-founder", ...), as in "Describe the co-founder's responsibilities".
export const roleWord = (type: AgreementType) => PARTICIPATION_LABELS[isInvestmentType(type) ? "investor" : type].toLowerCase();

// True when the agreement moves money into the project (an investment, or equity bought for a price).
export const hasMoney = (a: Pick<AgreementItem, "amount">) => a.amount != null;
// What is lost when an agreement does not go ahead.
const lostLine = (a: Pick<AgreementItem, "amount">) => (hasMoney(a) ? "The money does not count." : "The participation does not start.");

export interface EventItem { id: string; actorId: string | null; event: string; version: number | null; details: unknown; createdAt: string }

// ---------- editing form ----------

export interface ScheduleRow { dueDate: string; amount: string; note: string }

// Everything is text while the person is typing; termsFromForm turns it into numbers.
export interface TermsForm {
  type: AgreementType;
  governingLaw: string;
  founderResponsibilities: string;
  investorResponsibilities: string;   // the participant's responsibilities, whatever the type
  additionalTerms: string;
  ipTerms: string;
  terminationTerms: string;
  contributionTerms: string;
  equityPercent: string;
  interestRate: string;
  termMonths: string;
  repayment: Repayment | "";
  arrangementTitle: string;
  arrangementDescription: string;
  expectedReturns: string;
  investmentConditions: string;
  roleTitle: string;
  decisionRights: string;
  timeCommitment: string;
  vesting: string;
  exitConditions: string;
  ownershipRights: string;
  equityConditions: string;
  services: string;
  deliverables: string;
  timeline: string;
  compensationTerms: string;
  compensationAmount: string;
  ipOwnership: IpOwnership | "";
  schedule: ScheduleRow[];
  // template v4: idea ownership and contribution protection
  creatorRole: string;
  existingIp: ExistingIp | "";
  existingIpDetails: string;
  expectedContributions: string;
  ownershipChangeTerms: string;
}

const text = (value: number | undefined) => (value == null ? "" : String(value));

// An agreement on an older template has no ownership terms yet: the form starts from the same defaults a new agreement
// gets, so saving it adds the section (as a new version).
export const formFromAgreement = (a: Pick<AgreementItem, "type" | "terms"> & { amount?: number | null }): TermsForm => ({
  type: a.type,
  governingLaw: a.terms.governing_law ?? "",
  founderResponsibilities: a.terms.founder_responsibilities ?? "",
  investorResponsibilities: a.terms.investor_responsibilities ?? "",
  additionalTerms: a.terms.additional_terms ?? "",
  ipTerms: a.terms.ip_terms ?? "",
  terminationTerms: a.terms.termination_terms ?? "",
  contributionTerms: a.terms.contribution_terms ?? "",
  equityPercent: text(a.terms.equity_percent),
  interestRate: text(a.terms.interest_rate),
  termMonths: text(a.terms.term_months),
  repayment: a.terms.repayment ?? "",
  arrangementTitle: a.terms.arrangement_title ?? "",
  arrangementDescription: a.terms.arrangement_description ?? "",
  expectedReturns: a.terms.expected_returns ?? "",
  investmentConditions: a.terms.investment_conditions ?? "",
  roleTitle: a.terms.role_title ?? "",
  decisionRights: a.terms.decision_rights ?? "",
  timeCommitment: a.terms.time_commitment ?? "",
  vesting: a.terms.vesting ?? "",
  exitConditions: a.terms.exit_conditions ?? "",
  ownershipRights: a.terms.ownership_rights ?? "",
  equityConditions: a.terms.equity_conditions ?? "",
  services: a.terms.services ?? "",
  deliverables: a.terms.deliverables ?? "",
  timeline: a.terms.timeline ?? "",
  compensationTerms: a.terms.compensation_terms ?? "",
  compensationAmount: text(a.terms.compensation_amount),
  ipOwnership: a.terms.ip_ownership ?? (a.type === "contractor" ? "" : "startup"),
  schedule: (a.terms.schedule ?? []).map(s => ({ dueDate: s.due_date, amount: String(s.amount), note: s.note ?? "" })),
  creatorRole: a.terms.creator_role ?? DEFAULT_CREATOR_ROLE,
  existingIp: a.terms.existing_ip ?? "retained",
  existingIpDetails: a.terms.existing_ip_details ?? "",
  expectedContributions: a.terms.expected_contributions ?? defaultExpectedContributions(participationOf(a.type), a.amount ?? null),
  ownershipChangeTerms: a.terms.ownership_change_terms ?? "",
});

const num = (value: string) => (value.trim() === "" ? NaN : Number(value));
// Optional text is sent only when it has something in it (the database leaves empty optional fields out too).
const optional = (key: keyof AgreementTerms, value: string): Partial<AgreementTerms> => (value.trim() ? { [key]: value.trim() } : {});

// Only the fields of the chosen type are sent, so switching type never leaves stray terms behind. The ownership terms
// are sent for every type; the creator record is never sent (the database copies it from the idea's history).
export const termsFromForm = (form: TermsForm): { type: AgreementType; terms: AgreementTerms } => {
  const base: AgreementTerms = {
    governing_law: form.governingLaw.trim(),
    founder_responsibilities: form.founderResponsibilities.trim(),
    investor_responsibilities: form.investorResponsibilities.trim(),
    additional_terms: form.additionalTerms.trim(),
    schedule: form.schedule.map(s => ({ due_date: s.dueDate, amount: num(s.amount), ...(s.note.trim() ? { note: s.note.trim() } : {}) })),
    ...optional("ip_terms", form.ipTerms),
    ...optional("termination_terms", form.terminationTerms),
    ...optional("contribution_terms", form.contributionTerms),
    creator_role: form.creatorRole.trim(),
    ...(form.existingIp ? { existing_ip: form.existingIp } : {}),
    ...(form.existingIp && form.existingIp !== "retained" ? optional("existing_ip_details", form.existingIpDetails) : {}),
    ...(form.ipOwnership ? { ip_ownership: form.ipOwnership } : {}),
    expected_contributions: form.expectedContributions.trim(),
    ...optional("ownership_change_terms", form.ownershipChangeTerms),
  };
  const investment = { ...optional("expected_returns", form.expectedReturns), ...optional("investment_conditions", form.investmentConditions) };
  switch (form.type) {
    case "equity":
      return { type: "equity", terms: { ...base, equity_percent: num(form.equityPercent), ...investment } };
    case "loan":
      return { type: "loan", terms: { ...base, interest_rate: num(form.interestRate), term_months: num(form.termMonths), ...(form.repayment ? { repayment: form.repayment } : {}), ...investment } };
    case "other":
      return { type: "other", terms: { ...base, arrangement_title: form.arrangementTitle.trim(), arrangement_description: form.arrangementDescription.trim(), ...investment } };
    case "co_founder":
      return {
        type: "co_founder",
        terms: {
          ...base, role_title: form.roleTitle.trim(), decision_rights: form.decisionRights.trim(), exit_conditions: form.exitConditions.trim(),
          ...optional("time_commitment", form.timeCommitment), ...optional("vesting", form.vesting),
          ...(form.equityPercent.trim() ? { equity_percent: num(form.equityPercent) } : {}),
        },
      };
    case "equity_holder":
      return {
        type: "equity_holder",
        terms: { ...base, equity_percent: num(form.equityPercent), ownership_rights: form.ownershipRights.trim(), ...optional("equity_conditions", form.equityConditions) },
      };
    case "contractor":
      return {
        type: "contractor",
        terms: {
          ...base, services: form.services.trim(), deliverables: form.deliverables.trim(), timeline: form.timeline.trim(),
          compensation_terms: form.compensationTerms.trim(),
          ...(form.compensationAmount.trim() ? { compensation_amount: num(form.compensationAmount) } : {}),
        },
      };
  }
};

const isRealDate = (value: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
};

export const scheduleTotal = (rows: ScheduleRow[]) => rows.reduce((total, r) => total + (Number.isFinite(num(r.amount)) ? num(r.amount) : 0), 0);

// The same checks the database makes (it is the real gatekeeper), so people see the problem before they press save.
// `complete` is false for saving a draft and true for signing. `amount` is null when no money goes into the project,
// and then there is no payment schedule. `ownership` checks the idea ownership terms: always when saving (a save puts
// the agreement on the current template), and for signing only when the agreement has that section.
export const validateTerms = (form: TermsForm, amount: number | null, complete: boolean, opts: { ownership?: boolean } = {}): string[] => {
  const problems: string[] = [];
  const add = (message: string) => { if (!problems.includes(message)) problems.push(message); };
  const long = (value: string, max: number) => value.trim().length > max;
  const short = (value: string, min: number) => value.trim().length < min;
  // A text field: too long is always a problem; too short only once it has to be complete.
  const field = (value: string, label: string, max: number, min = 0, missing = "") => {
    if (long(value, max)) add(`The ${label} can have at most ${max} characters`);
    else if (complete && min > 0 && short(value, min)) add(missing);
  };
  const percent = (value: string, required: boolean, missing: string) => {
    if (!value.trim()) { if (required) add(missing); return; }
    const equity = num(value);
    if (!Number.isFinite(equity)) add(missing);
    else if (equity <= 0 || equity > 100) add("Equity must be more than 0 and at most 100 percent");
  };
  const role = roleWord(form.type);

  if (long(form.governingLaw, LIMITS.governingLaw)) add(`The governing law can have at most ${LIMITS.governingLaw} characters`);
  if (complete && short(form.governingLaw, 3)) add("Say which law governs the agreement");
  if (long(form.founderResponsibilities, LIMITS.responsibilities)) add("The founder's responsibilities are too long");
  if (complete && short(form.founderResponsibilities, 10)) add("Describe the founder's responsibilities");
  if (long(form.investorResponsibilities, LIMITS.responsibilities)) add(`The ${role}'s responsibilities are too long`);
  if (complete && short(form.investorResponsibilities, 10)) add(`Describe the ${role}'s responsibilities`);
  if (long(form.additionalTerms, LIMITS.additionalTerms)) add("The additional terms are too long");
  field(form.ipTerms, "intellectual property terms", LIMITS.longText);
  field(form.terminationTerms, "duration and termination terms", LIMITS.longText);
  field(form.contributionTerms, "contribution and idea ownership terms", LIMITS.longText);

  if (form.type === "equity") {
    percent(form.equityPercent, true, "Enter the equity percentage");
  } else if (form.type === "loan") {
    const rate = num(form.interestRate);
    if (!Number.isFinite(rate)) add("Enter the yearly interest rate (0 for none)");
    else if (rate < 0 || rate > 100) add("The interest rate must be between 0 and 100 percent");
    const months = num(form.termMonths);
    if (!Number.isFinite(months)) add("Enter the length of the loan in months");
    else if (!Number.isInteger(months) || months < 1 || months > 120) add("The loan must last between 1 and 120 whole months");
    if (!form.repayment) add("Choose how the loan is repaid");
  } else if (form.type === "other") {
    if (long(form.arrangementTitle, LIMITS.title)) add(`The arrangement title can have at most ${LIMITS.title} characters`);
    if (complete && short(form.arrangementTitle, 3)) add("Give the arrangement a title");
    if (long(form.arrangementDescription, LIMITS.description)) add("The arrangement description is too long");
    if (complete && short(form.arrangementDescription, 10)) add("Describe the arrangement");
  } else if (form.type === "co_founder") {
    field(form.roleTitle, "co-founder role", LIMITS.roleTitle, 2, "Give the co-founder role a title");
    field(form.decisionRights, "decision-making rights", LIMITS.longText, 10, "Describe the co-founder's decision-making rights");
    field(form.timeCommitment, "time commitment", LIMITS.timeCommitment);
    field(form.vesting, "vesting terms", LIMITS.vesting);
    field(form.exitConditions, "exit conditions", LIMITS.longText, 10, "Describe the exit conditions");
    percent(form.equityPercent, false, "Enter a valid equity percentage, or leave it empty for none");
  } else if (form.type === "equity_holder") {
    percent(form.equityPercent, true, "Enter an equity percentage above 0 and at most 100");
    field(form.ownershipRights, "ownership rights", LIMITS.longText, 10, "Describe the equity holder's ownership rights");
    field(form.equityConditions, "conditions", LIMITS.longText);
  } else {
    field(form.services, "services", LIMITS.longText, 10, "Describe the services");
    field(form.deliverables, "deliverables", LIMITS.longText, 3, "List the deliverables");
    field(form.timeline, "timeline", LIMITS.timeline, 3, "Give the deadline or timeline");
    field(form.compensationTerms, "compensation terms", LIMITS.compensation, 3, "Describe the compensation");
    if (form.compensationAmount.trim()) {
      const pay = num(form.compensationAmount);
      if (!Number.isFinite(pay) || pay < 0 || pay > 999_999_999_999) add("Enter a valid compensation amount");
    }
    if (!form.ipOwnership) add("Choose who owns the work the contractor creates");
  }
  if (isInvestmentType(form.type)) {
    field(form.expectedReturns, "expected return", LIMITS.returns);
    field(form.investmentConditions, "investment conditions", LIMITS.longText);
  }
  if (opts.ownership ?? true) {
    field(form.creatorRole, "original creator's role", LIMITS.roleTitle, 2, "Say what the original creator's role in the startup is");
    if (!isExistingIp(form.existingIp)) {
      add("Choose what happens to the original idea and the existing intellectual property");
    } else if (form.existingIp === "licensed") {
      field(form.existingIpDetails, "licence terms", LIMITS.longText, 10, "Describe the licence to the existing intellectual property");
    } else if (form.existingIp === "transferred") {
      field(form.existingIpDetails, "transfer details", LIMITS.longText, 10, "Describe which existing intellectual property is transferred, and to whom");
    }
    if (!form.ipOwnership) add(`Choose who owns the work the ${role} creates`);
    field(form.expectedContributions, "expected contributions", LIMITS.longText, 10, `Describe the ${role}'s expected contributions`);
    field(form.ownershipChangeTerms, "conditions for ownership changes", LIMITS.longText);
  }

  if (amount == null) {
    if (form.schedule.length > 0) add("This agreement has no payment into the project, so it has no payment schedule");
    return problems;
  }
  if (form.schedule.length < 1 || form.schedule.length > MAX_PAYMENTS) {
    add(`The payment schedule needs between 1 and ${MAX_PAYMENTS} payments`);
  } else {
    for (const row of form.schedule) {
      const value = num(row.amount);
      if (!Number.isFinite(value) || value <= 0) add("Every payment needs an amount above zero");
      if (!row.dueDate) add("Every payment needs a due date");
      else if (!isRealDate(row.dueDate)) add("One of the due dates is not a real date");
      if (long(row.note, LIMITS.paymentNote)) add(`A payment note can have at most ${LIMITS.paymentNote} characters`);
    }
    const total = scheduleTotal(form.schedule);
    if (Math.abs(total - amount) > 0.005) add(`The payments add up to ${formatExactMoney(total)} but the agreed amount is ${formatExactMoney(amount)}`);
  }
  return problems;
};

// ---------- reading an agreement ----------

export const myParty = (a: AgreementItem, userId: string): PartyKey => (a.investor.id === userId ? "investor" : "entrepreneur");
export const counterpartOf = (a: AgreementItem, userId: string): Party => (a.investor.id === userId ? a.founder : a.investor);

export type Turn = "you" | "them" | "none";

// Whose move it is: yours while you have not signed the current version, then theirs.
export const turnOf = (a: AgreementItem, userId: string): Turn => {
  if (a.status !== "draft") return "none";
  const confirmed = confirmedNow(a);
  const mine = myParty(a, userId);
  if (!confirmed[mine]) return "you";
  return confirmed[mine === "investor" ? "entrepreneur" : "investor"] ? "none" : "them";
};

export const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

// An agreement written on the old click-to-confirm template cannot be signed until someone saves its terms once,
// which moves it to the electronic-signature template as a new version.
export const needsTemplateUpgrade = (a: Pick<AgreementItem, "status" | "templateVersion">) => a.status === "draft" && !isElectronicTemplate(a.templateVersion);

// A draft written before the idea ownership section existed. It can still be signed as it is; saving its terms adds the
// section as a new version, which both parties then sign.
export const lacksOwnershipSection = (a: Pick<AgreementItem, "status" | "templateVersion">) => a.status === "draft" && a.templateVersion !== CURRENT_TEMPLATE;

export const isOpenForSigning = (a: Pick<AgreementItem, "status" | "templateVersion" | "expiresAt">, now: Date = new Date()) =>
  a.status === "draft" && isElectronicTemplate(a.templateVersion) && (a.expiresAt == null || new Date(a.expiresAt) > now);

// "Sign by Dec 8, 2026, 4:30 PM", or null once the agreement is no longer waiting for signatures.
export const signByLabel = (a: Pick<AgreementItem, "status" | "expiresAt">) => (a.status === "draft" && a.expiresAt ? formatWhen(a.expiresAt) : null);

export const nextStep = (a: AgreementItem, userId: string): string => {
  const other = firstName(counterpartOf(a, userId).name);
  const lost = lostLine(a);
  const lostLower = lost.charAt(0).toLowerCase() + lost.slice(1);
  if (a.status === "cancelled") return `This agreement was cancelled, so ${lostLower}`;
  if (a.status === "rejected") {
    const by = a.rejectedBy === userId ? "You" : a.rejectedBy ? other : "A party";
    return `${by} rejected this agreement${a.rejectionReason ? `: "${a.rejectionReason}"` : ""}. ${lost}`;
  }
  if (a.status === "expired") return `This agreement expired before both parties signed, so ${lostLower}`;
  if (a.status === "executed") {
    const done = a.amount != null ? `${formatMoney(a.amount)} counts as raised.` : `The ${PARTICIPATION_LABELS[a.participationType].toLowerCase()} participation is active.`;
    return `Fully signed${a.executedAt ? ` on ${formatWhen(a.executedAt)}` : ""}. ${done}`;
  }
  if (!isElectronicTemplate(a.templateVersion)) return "This agreement uses an older template. Save its terms once to move it to electronic signing, then sign.";
  const confirmed = confirmedNow(a);
  const theirs = confirmed[myParty(a, userId) === "investor" ? "entrepreneur" : "investor"];
  if (turnOf(a, userId) === "you") {
    return theirs
      ? `${other} signed version ${a.version}. Read it, and sign if you agree.`
      : "Read the terms, change anything you need, then sign.";
  }
  return `You signed version ${a.version}. Waiting for ${other} to sign.`;
};

export const summaryLine = (a: Pick<AgreementItem, "type" | "amount" | "terms">): string => {
  const money = formatMoney(a.amount ?? 0);
  const pct = a.terms.equity_percent != null ? `${Number(a.terms.equity_percent)}%` : null;
  switch (a.type) {
    case "equity": return pct ? `${money} for ${pct} equity` : `${money} equity investment`;
    case "loan": {
      const rate = a.terms.interest_rate != null ? `${Number(a.terms.interest_rate)}% interest` : "interest to be set";
      return `${money} loan at ${rate}${a.terms.term_months != null ? ` for ${a.terms.term_months} months` : ""}`;
    }
    case "other": return a.terms.arrangement_title ? `${money}: ${a.terms.arrangement_title}` : `${money} other arrangement`;
    case "equity_holder": return `${pct ?? "Equity"} equity${a.amount != null ? ` for ${money}` : ", no price paid"}`;
    case "co_founder": return `${a.terms.role_title || "Co-founder"}${pct ? `, ${pct} equity` : ", no equity"}`;
    case "contractor": return a.terms.compensation_amount != null ? `Services for ${formatMoney(a.terms.compensation_amount)}` : "Services, compensation as agreed";
  }
};

// The big number on agreement cards: the money for investments and paid equity, otherwise the participation type.
export const headline = (a: Pick<AgreementItem, "amount" | "participationType">) =>
  a.amount != null ? formatMoney(a.amount) : PARTICIPATION_LABELS[a.participationType];

const CHANGE_LABELS: Record<string, string> = {
  agreement_type: "Type of agreement", governing_law: "Governing law", founder_responsibilities: "Founder's responsibilities",
  investor_responsibilities: "Participant's responsibilities", additional_terms: "Additional terms", schedule: "Payment schedule",
  equity_percent: "Equity", interest_rate: "Interest rate", term_months: "Loan length", repayment: "Repayment",
  arrangement_title: "Arrangement title", arrangement_description: "Arrangement description",
  ip_terms: "Intellectual property", termination_terms: "Duration and termination",
  contribution_terms: "Contributions and idea ownership", expected_returns: "Expected returns",
  investment_conditions: "Investment conditions", role_title: "Co-founder role", decision_rights: "Decision-making rights",
  time_commitment: "Time commitment", vesting: "Vesting", exit_conditions: "Exit conditions", ownership_rights: "Ownership rights",
  equity_conditions: "Equity conditions", services: "Services", deliverables: "Deliverables", timeline: "Timeline",
  compensation_terms: "Compensation terms", compensation_amount: "Compensation amount", ip_ownership: "Ownership of the work",
  idea_origin: "Original creator record", creator_role: "Original creator's role", existing_ip: "Original idea and existing IP",
  existing_ip_details: "Licence or transfer terms", expected_contributions: "Expected contributions", ownership_change_terms: "Conditions for ownership changes",
};

export const describeChanges = (fields: unknown): string[] =>
  Array.isArray(fields) ? fields.filter((f): f is string => typeof f === "string").map(f => CHANGE_LABELS[f] ?? f) : [];

// One line per timeline entry.
export const describeEvent = (e: EventItem, actor: string): string => {
  const details = (e.details ?? null) as { changed?: unknown; reason?: unknown; method?: unknown } | null;
  switch (e.event) {
    case "created": return `${actor} accepted the proposal, which started this agreement`;
    case "terms_updated": {
      const changed = describeChanges(details?.changed);
      return `${actor} changed the terms (now version ${e.version})${changed.length ? `: ${changed.join(", ")}` : ""}`;
    }
    case "template_upgraded": return `The agreement moved to electronic signing (now version ${e.version}). Earlier signatures no longer count`;
    case "reviewed": return `${actor} reviewed version ${e.version}`;
    case "signed": return `${actor} signed version ${e.version} electronically`;
    case "confirmed": return `${actor} confirmed version ${e.version}`;
    case "executed": return details?.method === "typed_name_otp"
      ? `Both parties signed version ${e.version}. The agreement is fully signed`
      : `Both parties confirmed version ${e.version}. The agreement is signed`;
    case "pdf_stored": return "The signed PDF was stored";
    case "rejected": return `${actor} rejected the agreement${typeof details?.reason === "string" && details.reason ? `: "${details.reason}"` : ""}`;
    case "expired": return "The agreement expired before both parties signed";
    case "cancelled": return `${actor} cancelled the agreement`;
    default: return `${actor}: ${e.event}`;
  }
};

// Agreements waiting on you first, then ones waiting on the other person, then signed (newest first), then the rest.
export const sortAgreements = (items: AgreementItem[], userId: string) => {
  const rank = (a: AgreementItem) => {
    if (a.status === "draft") return turnOf(a, userId) === "you" ? 0 : 1;
    return a.status === "executed" ? 2 : 3;
  };
  return [...items].sort((a, b) => rank(a) - rank(b) || b.createdAt.localeCompare(a.createdAt));
};

export const summarizeAgreements = (items: AgreementItem[], userId: string) => {
  const signed = items.filter(a => a.status === "executed");
  return {
    needsYou: items.filter(a => turnOf(a, userId) === "you").length,
    waiting: items.filter(a => turnOf(a, userId) === "them").length,
    signedCount: signed.length,
    signedAmount: signed.reduce((total, a) => total + Number(a.amount ?? 0), 0),
  };
};

// ---------- participations ----------

// A participation is active only once its agreement is fully signed by both parties.
export const isActiveParticipation = (a: Pick<AgreementItem, "status">) => a.status === "executed";

// Active participations, counted by type, for the dashboards.
export const countParticipations = (items: AgreementItem[]): Record<ParticipationType, number> => {
  const counts: Record<ParticipationType, number> = { co_founder: 0, equity_holder: 0, investor: 0, contractor: 0 };
  for (const a of items) if (isActiveParticipation(a)) counts[a.participationType] += 1;
  return counts;
};

// ---------- loading and acting ----------

export { formatDay };

async function hydrate(rows: AgreementRow[]): Promise<AgreementItem[]> {
  if (rows.length === 0) return [];
  const ideaIds = [...new Set(rows.map(r => r.idea_id))];
  const userIds = [...new Set(rows.flatMap(r => [r.investor_id, r.entrepreneur_id]))];
  const [ideas, profiles, confirmations] = await Promise.all([
    supabase.from("ideas").select("id, title").in("id", ideaIds),
    supabase.from("profiles").select("id, full_name, avatar_url").in("id", userIds),
    supabase.from("agreement_confirmations").select(CONFIRMATION_COLUMNS).in("agreement_id", rows.map(r => r.id)).order("confirmed_at", { ascending: true }),
  ]);
  const failed = ideas.error ?? profiles.error ?? confirmations.error;
  if (failed) throw new Error(failed.message);

  const title = new Map((ideas.data ?? []).map(i => [i.id, i.title]));
  const profile = new Map(((profiles.data ?? []) as ProfileRow[]).map(p => [p.id, p]));
  const signatures = (confirmations.data ?? []) as unknown as ConfirmationRow[];

  return rows.map(row => toAgreementItem(row, {
    ideaTitle: title.get(row.idea_id) ?? null,
    profiles: profile,
    confirmations: signatures.filter(c => c.agreement_id === row.id),
  }));
}

// Row-level security means this only ever returns the signed-in person's own agreements.
export async function fetchAgreements(): Promise<AgreementItem[]> {
  const { data, error } = await supabase.from("agreements").select(AGREEMENT_COLUMNS).order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return hydrate((data ?? []) as unknown as AgreementRow[]);
}

export async function fetchAgreement(id: string): Promise<{ agreement: AgreementItem; events: EventItem[] } | null> {
  const { data, error } = await supabase.from("agreements").select(AGREEMENT_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const [items, events] = await Promise.all([
    hydrate([data as unknown as AgreementRow]),
    supabase.from("agreement_events").select("id, actor_id, event, version, details, created_at").eq("agreement_id", id).order("created_at", { ascending: true }),
  ]);
  if (events.error) throw new Error(events.error.message);
  return {
    agreement: items[0],
    events: (events.data ?? []).map(e => ({ id: e.id, actorId: e.actor_id, event: e.event, version: e.version, details: e.details, createdAt: e.created_at })),
  };
}

export async function saveTerms(id: string, form: TermsForm): Promise<number> {
  const { type, terms } = termsFromForm(form);
  const { data, error } = await supabase.rpc("save_agreement_terms", { _agreement_id: id, _type: type, _terms: terms as unknown as Json });
  if (error) throw new Error(error.message);
  return data;
}

export async function cancelAgreement(id: string): Promise<void> {
  const { error } = await supabase.rpc("cancel_agreement", { _agreement_id: id });
  if (error) throw new Error(error.message);
}

// ---------- electronic signing ----------

// Agreements nobody signed in time are closed the next time anyone looks (there is no scheduler). Best effort: a
// failure here must never stop the page from loading.
export async function expireOverdueAgreements(): Promise<void> {
  try { await supabase.rpc("expire_overdue_agreements"); } catch { /* the pages still load */ }
}

// Says that this person opened and read this version. The database refuses to send a code, or accept a signature, without it.
export async function recordReview(id: string, version: number): Promise<void> {
  const { error } = await supabase.rpc("record_agreement_review", { _agreement_id: id, _version: version });
  if (error) throw new Error(error.message);
}

export class SigningError extends Error {
  constructor(message: string, readonly code?: string, readonly attemptsLeft?: number) {
    super(message);
  }
}

const failureFrom = async (error: unknown): Promise<SigningError> => {
  const context = (error as { context?: unknown } | null)?.context;
  if (context instanceof Response) {
    try {
      const body = await context.json();
      if (typeof body?.error === "string") return new SigningError(body.error, typeof body.code === "string" ? body.code : undefined, typeof body.attempts_left === "number" ? body.attempts_left : undefined);
    } catch { /* fall through */ }
  }
  return new SigningError("Something went wrong. Please try again.");
};

async function callSigningFunction<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("agreement-signing", { body });
  if (error) throw await failureFrom(error);
  return data as T;
}

// testMode is only ever present (and true) when the server is in its opt-in test mode: no email was sent, and the code
// is in the server function's logs instead.
export interface CodeSent { sentTo: string; expiresInSeconds: number; resendAfterSeconds: number; testMode?: true }

// Emails a one-time code to the address registered on the account. The code never comes back to the browser.
export async function sendSigningCode(id: string, version: number): Promise<CodeSent> {
  const data = await callSigningFunction<{ sent_to: string; expires_in: number; resend_after: number; test_mode?: boolean }>({ action: "send_code", agreement_id: id, version });
  return { sentTo: data.sent_to, expiresInSeconds: data.expires_in, resendAfterSeconds: data.resend_after, ...(data.test_mode === true ? { testMode: true as const } : {}) };
}

export async function verifySigningCode(id: string, version: number, code: string): Promise<void> {
  await callSigningFunction<{ verified: true }>({ action: "verify_code", agreement_id: id, version, code });
}

// The last step: records the signature. The database checks the review, the verified email, the name and the consent again.
export async function signAgreement(id: string, version: number, legalName: string, consent: boolean): Promise<"draft" | "executed"> {
  const { data, error } = await supabase.rpc("sign_agreement", { _agreement_id: id, _version: version, _legal_name: legalName, _consent: consent });
  if (error) throw new Error(error.message);
  return data === "executed" ? "executed" : "draft";
}

export async function rejectAgreement(id: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc("reject_agreement", { _agreement_id: id, _reason: reason.trim() });
  if (error) throw new Error(error.message);
}

// ---------- the signed PDF ----------

export const SIGNED_BUCKET = "signed-agreements";

// Makes (or finds) the stored signed PDF of a fully signed agreement. Safe to call again: it never replaces a stored file.
export async function ensureSignedPdf(id: string): Promise<FinalPdf> {
  const data = await callSigningFunction<{ path: string; sha256: string; created_at: string }>({ action: "finalize", agreement_id: id });
  return { path: data.path, sha256: data.sha256, createdAt: data.created_at };
}

export const sha256Hex = async (blob: Blob) => {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
};

// Opens the stored file as the signed-in party (storage rules allow only the two parties) and checks it still
// matches the fingerprint recorded when it was made.
export async function downloadSignedPdf(file: FinalPdf): Promise<{ blob: Blob; intact: boolean }> {
  const { data, error } = await supabase.storage.from(SIGNED_BUCKET).download(file.path);
  if (error || !data) throw new Error("The signed PDF could not be opened. Please try again.");
  const blob = new Blob([data], { type: "application/pdf" });
  return { blob, intact: (await sha256Hex(blob)) === file.sha256 };
}
