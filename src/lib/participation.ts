import {
  DOCUMENT_TITLES, IP_LABELS, IpOwnership, PARTICIPATION_LABELS, PARTICIPATION_TYPES, ParticipationType, REPAYMENT_LABELS, Repayment,
} from "@/lib/agreementCore";
import { formatMoney } from "@/lib/portfolio";

// How a participant takes part in a startup, and the terms they propose for it. The four types are kinds of
// participation, not account roles: anyone with the investor (participant) account can propose any of them, and can
// take part in different startups in different ways. The database (normalize_proposal_terms) checks the same rules.
export { DOCUMENT_TITLES, IP_LABELS, PARTICIPATION_LABELS, PARTICIPATION_TYPES };
export type { IpOwnership, ParticipationType };

export type InvestmentForm = "equity" | "loan" | "revenue_share";
export const INVESTMENT_FORMS: InvestmentForm[] = ["equity", "loan", "revenue_share"];
export const INVESTMENT_FORM_LABELS: Record<InvestmentForm, string> = { equity: "Equity investment", loan: "Loan", revenue_share: "Revenue share" };
export const IP_CHOICES: IpOwnership[] = ["startup", "licensed", "contractor"];

export const PARTICIPATION_HELP: Record<ParticipationType, { summary: string; detail: string }> = {
  co_founder: { summary: "Join as a business partner", detail: "A role, responsibilities, decision-making and exit terms. Equity only if you both agree to it." },
  equity_holder: { summary: "Hold a share of the company", detail: "A percentage of equity, the rights that come with it, and a price if there is one." },
  investor: { summary: "Invest money", detail: "An equity investment, a loan or a revenue share, with the amount, expected returns and conditions." },
  contractor: { summary: "Provide services", detail: "Development, design, marketing or consulting: deliverables, deadlines, pay and who owns the work." },
};

export const LIMITS = {
  amount: 999_999_999_999, message: 1000, returns: 1000, conditions: 2000, longText: 2000, roleTitle: 120,
  timeCommitment: 200, vesting: 1000, timeline: 300, compensation: 1000,
};

// The type-specific terms, as stored in proposals.terms and proposals.counter_terms.
export interface ProposalTerms {
  investment_form?: InvestmentForm;
  expected_returns?: string;
  conditions?: string;
  interest_rate?: number;
  term_months?: number;
  repayment?: Repayment;
  ownership_rights?: string;
  role_title?: string;
  responsibilities?: string;
  decision_rights?: string;
  time_commitment?: string;
  vesting?: string;
  exit_conditions?: string;
  services?: string;
  deliverables?: string;
  timeline?: string;
  compensation_terms?: string;
  compensation_amount?: number;
  ip_ownership?: IpOwnership;
}

const TEXT_KEYS = [
  "expected_returns", "conditions", "ownership_rights", "role_title", "responsibilities", "decision_rights", "time_commitment",
  "vesting", "exit_conditions", "services", "deliverables", "timeline", "compensation_terms",
] as const;

// Never trusts what is stored: unknown keys and wrong types are dropped.
export const readProposalTerms = (value: unknown): ProposalTerms => {
  const t = (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
  const out: ProposalTerms = {};
  for (const key of TEXT_KEYS) if (typeof t[key] === "string" && (t[key] as string).trim()) out[key] = (t[key] as string).trim();
  if (t.investment_form === "equity" || t.investment_form === "loan" || t.investment_form === "revenue_share") out.investment_form = t.investment_form;
  if (typeof t.interest_rate === "number") out.interest_rate = t.interest_rate;
  if (typeof t.term_months === "number") out.term_months = t.term_months;
  if (t.repayment === "monthly" || t.repayment === "quarterly" || t.repayment === "at_maturity") out.repayment = t.repayment;
  if (typeof t.compensation_amount === "number") out.compensation_amount = t.compensation_amount;
  if (t.ip_ownership === "startup" || t.ip_ownership === "licensed" || t.ip_ownership === "contractor") out.ip_ownership = t.ip_ownership;
  return out;
};

export const participationTypeOf = (value: unknown): ParticipationType =>
  (PARTICIPATION_TYPES as unknown[]).includes(value) ? (value as ParticipationType) : "investor";

// ---------- the form (everything is text while typing) ----------

export interface ParticipationForm {
  type: ParticipationType;
  amount: string;            // investor: the investment; equity holder: the price (optional)
  equity: string;            // investor (equity form, optional), equity holder (required), co-founder (optional)
  message: string;
  investmentForm: InvestmentForm;
  expectedReturns: string;
  conditions: string;
  interestRate: string;
  termMonths: string;
  repayment: Repayment | "";
  ownershipRights: string;
  roleTitle: string;
  responsibilities: string;
  decisionRights: string;
  timeCommitment: string;
  vesting: string;
  exitConditions: string;
  services: string;
  deliverables: string;
  timeline: string;
  compensationTerms: string;
  compensationAmount: string;
  ipOwnership: IpOwnership;
}

export type FormErrors = Partial<Record<keyof ParticipationForm, string>>;

export const emptyParticipationForm = (type: ParticipationType = "investor"): ParticipationForm => ({
  type, amount: "", equity: "", message: "", investmentForm: "equity", expectedReturns: "", conditions: "", interestRate: "",
  termMonths: "", repayment: "", ownershipRights: "", roleTitle: "", responsibilities: "", decisionRights: "", timeCommitment: "",
  vesting: "", exitConditions: "", services: "", deliverables: "", timeline: "", compensationTerms: "", compensationAmount: "",
  ipOwnership: "startup",
});

const str = (value: number | null | undefined) => (value == null ? "" : String(value));

// Starts a counter-proposal from what is on the table, so the founder only changes what they want to change.
export const formFromProposal = (p: { participationType: ParticipationType; amount: number | null; equity: number | null; terms: ProposalTerms }): ParticipationForm => {
  const t = p.terms;
  return {
    ...emptyParticipationForm(p.participationType),
    amount: str(p.amount), equity: str(p.equity),
    investmentForm: t.investment_form ?? "equity",
    expectedReturns: t.expected_returns ?? "", conditions: t.conditions ?? "",
    interestRate: str(t.interest_rate), termMonths: str(t.term_months), repayment: t.repayment ?? "",
    ownershipRights: t.ownership_rights ?? "",
    roleTitle: t.role_title ?? "", responsibilities: t.responsibilities ?? "", decisionRights: t.decision_rights ?? "",
    timeCommitment: t.time_commitment ?? "", vesting: t.vesting ?? "", exitConditions: t.exit_conditions ?? "",
    services: t.services ?? "", deliverables: t.deliverables ?? "", timeline: t.timeline ?? "",
    compensationTerms: t.compensation_terms ?? "", compensationAmount: str(t.compensation_amount), ipOwnership: t.ip_ownership ?? "startup",
  };
};

const num = (value: string) => (value.trim() === "" ? NaN : Number(value));

// Field by field, so each message can sit under its own input. Empty result: the form can be sent.
export const validateParticipation = (form: ParticipationForm): FormErrors => {
  const errors: FormErrors = {};
  const set = (key: keyof ParticipationForm, message: string) => { errors[key] ??= message; };
  const text = (key: keyof ParticipationForm, max: number, min = 0, missing = "") => {
    const value = String(form[key]).trim();
    if (value.length > max) set(key, `Keep this under ${max.toLocaleString()} characters`);
    else if (min > 0 && value.length < min) set(key, missing);
  };
  const money = (key: "amount" | "compensationAmount", required: boolean, allowZero = false) => {
    const raw = form[key].trim();
    if (!raw) { if (required) set(key, "Enter an amount"); return; }
    const value = num(raw);
    if (!Number.isFinite(value)) set(key, "Enter an amount");
    else if (allowZero ? value < 0 : value <= 0) set(key, allowZero ? "The amount cannot be negative" : "Amount must be greater than zero");
    else if (value > LIMITS.amount) set(key, "Amount is too large");
  };
  const percent = (required: boolean) => {
    const raw = form.equity.trim();
    if (!raw) { if (required) set("equity", "Enter the equity percentage"); return; }
    const value = num(raw);
    if (!Number.isFinite(value)) set("equity", "Enter a valid percentage");
    else if (value <= 0) set("equity", "Equity must be greater than zero");
    else if (value > 100) set("equity", "Equity cannot be more than 100%");
  };

  text("message", LIMITS.message);
  switch (form.type) {
    case "investor":
      money("amount", true);
      // Equity is optional, as it always was: without it, the agreement starts as a general investment arrangement.
      if (form.investmentForm === "equity") percent(false);
      if (form.investmentForm === "loan") {
        const rate = num(form.interestRate);
        if (!Number.isFinite(rate) || rate < 0 || rate > 100) set("interestRate", "Enter the yearly interest rate (0 for none)");
        const months = num(form.termMonths);
        if (!Number.isInteger(months) || months < 1 || months > 120) set("termMonths", "The loan must last between 1 and 120 whole months");
        if (!form.repayment) set("repayment", "Choose how the loan is repaid");
      }
      if (form.investmentForm === "revenue_share") text("expectedReturns", LIMITS.returns, 10, "Describe the revenue share, for example 5% of monthly revenue for 24 months");
      else text("expectedReturns", LIMITS.returns);
      text("conditions", LIMITS.conditions);
      break;
    case "equity_holder":
      percent(true);
      money("amount", false);
      text("ownershipRights", LIMITS.longText, 10, "Describe the ownership rights that come with the equity");
      text("conditions", LIMITS.conditions);
      break;
    case "co_founder":
      text("roleTitle", LIMITS.roleTitle, 2, "Give the co-founder role a title, for example CTO");
      text("responsibilities", LIMITS.longText, 10, "Describe the responsibilities you would take on");
      text("decisionRights", LIMITS.longText);
      text("timeCommitment", LIMITS.timeCommitment);
      percent(false);
      text("vesting", LIMITS.vesting);
      text("exitConditions", LIMITS.longText);
      break;
    case "contractor":
      text("services", LIMITS.longText, 10, "Describe the services you would provide");
      text("deliverables", LIMITS.longText, 3, "List the deliverables");
      text("timeline", LIMITS.timeline, 3, "Give the deadline or timeline");
      text("compensationTerms", LIMITS.compensation, 3, "Describe the compensation, for example a fixed fee paid on delivery");
      money("compensationAmount", false, true);
      break;
  }
  return errors;
};

const clean = (value: string) => value.trim() || undefined;
const drop = (t: ProposalTerms) => Object.fromEntries(Object.entries(t).filter(([, v]) => v !== undefined)) as ProposalTerms;

export interface ParticipationPayload {
  participation_type: ParticipationType;
  amount: number | null;
  equity: number | null;
  terms: ProposalTerms;
  message: string | null;
}

// What is stored: only the chosen type's fields. Money only where money goes into the startup.
export const participationPayload = (form: ParticipationForm): ParticipationPayload => {
  const amount = form.amount.trim() ? Number(form.amount) : null;
  const equity = form.equity.trim() ? Number(form.equity) : null;
  const message = form.message.trim() || null;
  switch (form.type) {
    case "investor":
      return {
        participation_type: "investor", amount, equity: form.investmentForm === "equity" ? equity : null, message,
        terms: drop({
          investment_form: form.investmentForm, expected_returns: clean(form.expectedReturns), conditions: clean(form.conditions),
          ...(form.investmentForm === "loan"
            ? { interest_rate: Number(form.interestRate), term_months: Number(form.termMonths), repayment: form.repayment || undefined }
            : {}),
        }),
      };
    case "equity_holder":
      return { participation_type: "equity_holder", amount, equity, message, terms: drop({ ownership_rights: clean(form.ownershipRights), conditions: clean(form.conditions) }) };
    case "co_founder":
      return {
        participation_type: "co_founder", amount: null, equity, message,
        terms: drop({
          role_title: clean(form.roleTitle), responsibilities: clean(form.responsibilities), decision_rights: clean(form.decisionRights),
          time_commitment: clean(form.timeCommitment), vesting: clean(form.vesting), exit_conditions: clean(form.exitConditions),
        }),
      };
    case "contractor":
      return {
        participation_type: "contractor", amount: null, equity: null, message,
        terms: drop({
          services: clean(form.services), deliverables: clean(form.deliverables), timeline: clean(form.timeline),
          compensation_terms: clean(form.compensationTerms), ip_ownership: form.ipOwnership,
          compensation_amount: form.compensationAmount.trim() ? Number(form.compensationAmount) : undefined,
        }),
      };
  }
};

// The terms of a counter-proposal. The database lays the counter over the original terms, so a field the founder
// emptied is sent as empty (and then removed) rather than left out, which would keep the original.
export const counterTermsPayload = (form: ParticipationForm): Record<string, string | number | null> => {
  const { terms } = participationPayload(form);
  const keys: Record<ParticipationType, (keyof ProposalTerms)[]> = {
    investor: ["investment_form", "expected_returns", "conditions"],
    equity_holder: ["ownership_rights", "conditions"],
    co_founder: ["role_title", "responsibilities", "decision_rights", "time_commitment", "vesting", "exit_conditions"],
    contractor: ["services", "deliverables", "timeline", "compensation_terms", "compensation_amount", "ip_ownership"],
  };
  const out: Record<string, string | number | null> = {};
  for (const key of keys[form.type]) {
    const value = terms[key];
    out[key] = value === undefined ? (key === "compensation_amount" ? null : "") : (value as string | number);
  }
  return out;
};

// ---------- showing a proposal ----------

export interface OfferView { participationType: ParticipationType; amount: number | null; equity: number | null; terms: ProposalTerms }

const pct = (value: number | null | undefined) => (value == null ? null : `${Number(value)}%`);

// The headline on a card: the money where there is some, otherwise what the participant is asking to be.
export const offerHeadline = (o: OfferView): string => {
  switch (o.participationType) {
    case "investor": return formatMoney(o.amount ?? 0);
    case "equity_holder": return `${pct(o.equity) ?? "?"} equity`;
    case "co_founder": return o.terms.role_title || "Co-founder";
    case "contractor": return o.terms.compensation_amount != null ? formatMoney(o.terms.compensation_amount) : "Services";
  }
};

// The line under the headline.
export const offerSubline = (o: OfferView): string => {
  switch (o.participationType) {
    case "investor":
      if (o.equity != null) return `${Number(o.equity)}% equity`;
      if (o.terms.investment_form === "loan") return o.terms.interest_rate != null ? `Loan at ${o.terms.interest_rate}% for ${o.terms.term_months ?? "?"} months` : "Loan";
      if (o.terms.investment_form === "revenue_share") return "Revenue share";
      return "No equity specified";
    case "equity_holder": return o.amount != null ? `for ${formatMoney(o.amount)}` : "No price paid";
    case "co_founder": return o.equity != null ? `Co-founder with ${pct(o.equity)} equity` : "Co-founder, no equity proposed";
    case "contractor": return o.terms.compensation_amount != null ? "Contractor compensation" : "Contractor, pay as described";
  }
};

// One-line summary, used in confirmations and counter-offers ("$50,000 for 10% equity", "CTO with 10% equity").
export const describeOffer = (o: OfferView): string => {
  switch (o.participationType) {
    case "investor":
      return `${formatMoney(o.amount ?? 0)}${o.equity != null ? ` for ${pct(o.equity)} equity`
        : o.terms.investment_form === "loan" ? " as a loan" : o.terms.investment_form === "revenue_share" ? " for a revenue share" : ""}`;
    case "equity_holder": return `${pct(o.equity)} equity${o.amount != null ? ` for ${formatMoney(o.amount)}` : " with no price"}`;
    case "co_founder": return `${o.terms.role_title || "Co-founder"}${o.equity != null ? ` with ${pct(o.equity)} equity` : ", no equity"}`;
    case "contractor": {
      const what = o.terms.services ? `${o.terms.services.slice(0, 60)}${o.terms.services.length > 60 ? "…" : ""}` : "Services";
      return `${what}${o.terms.compensation_amount != null ? ` for ${formatMoney(o.terms.compensation_amount)}` : ""}`;
    }
  }
};

// Every term beyond the headline, labelled, for the proposal card and the founder's review.
export const offerDetails = (o: OfferView): { label: string; value: string }[] => {
  const t = o.terms;
  const rows: { label: string; value: string | undefined | null }[] = [];
  switch (o.participationType) {
    case "investor":
      if (t.investment_form && t.investment_form !== "equity") rows.push({ label: "Investment", value: INVESTMENT_FORM_LABELS[t.investment_form] });
      rows.push(
        { label: "Repayment", value: t.repayment ? REPAYMENT_LABELS[t.repayment] : null },
        { label: t.investment_form === "revenue_share" ? "Revenue share" : "Expected returns", value: t.expected_returns },
        { label: "Conditions", value: t.conditions },
      );
      break;
    case "equity_holder":
      rows.push({ label: "Ownership rights", value: t.ownership_rights }, { label: "Conditions", value: t.conditions });
      break;
    case "co_founder":
      rows.push(
        { label: "Responsibilities", value: t.responsibilities },
        { label: "Decision-making", value: t.decision_rights },
        { label: "Time commitment", value: t.time_commitment },
        { label: "Vesting", value: t.vesting },
        { label: "Exit conditions", value: t.exit_conditions },
      );
      break;
    case "contractor":
      rows.push(
        { label: "Services", value: t.services },
        { label: "Deliverables", value: t.deliverables },
        { label: "Timeline", value: t.timeline },
        { label: "Compensation", value: t.compensation_terms },
        { label: "Work ownership", value: t.ip_ownership ? IP_LABELS[t.ip_ownership] : null },
      );
      break;
  }
  return rows.filter((r): r is { label: string; value: string } => !!r.value);
};
