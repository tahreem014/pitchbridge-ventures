import {
  type AgreementItem, type IpOwnership, type Party, REPAYMENT_LABELS, type Repayment, TEMPLATE_V1, TEMPLATE_V2, TEMPLATE_V3, TYPE_LABELS,
  formatDay, formatExactMoney, impliedValuation, isElectronicTemplate, partyTitle,
} from "./agreementCore.ts";

// The wording of the agreement. The on-screen preview and the PDF both read from here, so they always say the same thing.
// It is a template for a student project: it has not been reviewed by a lawyer.
//
// Three templates exist, and an agreement keeps the wording of the template it was written on:
//   v1  click to confirm (investment only), kept word for word
//   v2  electronic signatures (investment only), kept word for word
//   v3  electronic signatures, with a separate document for each participation type (co-founder, equity holder,
//       investor, contractor). Every new agreement uses it.
export const TEMPLATE_VERSION = TEMPLATE_V3;
export { TEMPLATE_V1, TEMPLATE_V2, TEMPLATE_V3 };

export const DISCLAIMER =
  "This document was produced from a template by the PitchBridge platform for a student project. It has not been reviewed by a lawyer and may not be legally enforceable. " +
  "Both parties should get independent legal advice before relying on it.";

export const ESIGN_NOTICE =
  "These are electronic signatures recorded by PitchBridge: each signer typed their full legal name, agreed to sign electronically, and confirmed their registered email address with a one-time code. " +
  "They are not certificate-based digital signatures.";

export interface ClauseTable { head: string[]; rows: string[][]; foot?: string[] }
export interface Clause { heading: string; paragraphs: string[]; table?: ClauseTable }

const TO_COMPLETE = "[to be completed]";

const who = (p: Party) => (p.email ? `${p.name} (${p.email})` : p.name);

const REPAYMENT_PHRASE: Record<Repayment, string> = {
  monthly: "in monthly instalments",
  quarterly: "in quarterly instalments",
  at_maturity: "in one payment at the end of the loan",
};

// An investment agreement always has an amount (the database requires it).
const investmentClause = (a: AgreementItem): string[] => {
  const t = a.terms;
  const amount = formatExactMoney(a.amount ?? 0);
  if (a.type === "equity") {
    const lines = [`The Investor will invest ${amount} in the Project. In return, the Investor will receive ${t.equity_percent != null ? `${t.equity_percent}%` : TO_COMPLETE} of the equity of the Project.`];
    const valuation = t.equity_percent != null ? impliedValuation(a.amount ?? 0, t.equity_percent) : null;
    if (valuation != null) lines.push(`This values the Project at ${formatExactMoney(valuation)} after the investment.`);
    lines.push("The legal form of the shares, and any share certificate, will be documented separately by the parties.");
    return lines;
  }
  if (a.type === "loan") {
    const rate = t.interest_rate == null ? TO_COMPLETE : t.interest_rate > 0 ? `carries interest at ${t.interest_rate}% per year` : "carries no interest";
    const months = t.term_months != null ? `${t.term_months} month${t.term_months === 1 ? "" : "s"}` : TO_COMPLETE;
    return [
      `The Investor will lend ${amount} to the Founder.`,
      `The loan ${rate} and runs for ${months}. It is repaid ${t.repayment ? REPAYMENT_PHRASE[t.repayment] : TO_COMPLETE}.`,
    ];
  }
  return [t.arrangement_title || TO_COMPLETE, t.arrangement_description || TO_COMPLETE];
};

const SIGNING_CLAUSE = (a: AgreementItem): Clause => ({
  heading: "Signing this agreement electronically",
  paragraphs: [
    "Each party signs this agreement electronically on PitchBridge. To sign, a party reads the whole agreement, types their full legal name, confirms that they agree to sign electronically, and enters a one-time code sent to the email address registered on their PitchBridge account. The parties agree that this has the same effect as signing on paper.",
    `PitchBridge records each signature with the signer's account, the name they typed, the time, the version they signed and the fact that their email was verified. This document is version ${a.version} (template ${a.templateVersion}). Changing any term makes a new version, and signatures on earlier versions do not count for it.`,
    "Once both parties have signed, the agreement is final and cannot be changed. A change needs a new version that both parties read and sign again.",
    `Fingerprint of this version: ${a.hash}`,
  ],
});

const paragraphsOf = (value: string) => value.split(/\n{2,}/).map(p => p.trim()).filter(Boolean);

const scheduleClause = (a: AgreementItem, payer: string): Clause => {
  const schedule = a.terms.schedule ?? [];
  const total = schedule.reduce((sum, s) => sum + Number(s.amount), 0);
  return {
    heading: "Payment schedule",
    paragraphs: [`The ${payer} will pay the amount in the following payments.`],
    table: {
      head: ["No.", "Due date", "Amount", "Note"],
      rows: schedule.map((s, i) => [String(i + 1), formatDay(s.due_date), formatExactMoney(s.amount), s.note ?? ""]),
      foot: ["", "Total", formatExactMoney(total), ""],
    },
  };
};

const CONTRACTOR_IP: Record<IpOwnership, string> = {
  startup: "All work the Contractor creates for the Project under this agreement, including the deliverables, belongs to the Project once it has been paid for. The Contractor transfers to the Project all intellectual property rights in that work and will sign any document reasonably needed to record this.",
  licensed: "The Contractor keeps the intellectual property in the work it creates under this agreement and gives the Project a permanent, worldwide, royalty-free licence to use, change and build on that work for the Project.",
  contractor: "The Contractor keeps the intellectual property in the work it creates under this agreement. The Project may use the deliverables only for the purposes described in this agreement, unless the parties agree otherwise in writing.",
};

// Template v3: the document for each participation type. Every document covers the parties and their roles, rights
// and responsibilities, the financial or ownership terms, intellectual property, confidentiality, duration and
// termination, disputes and the governing law. Nothing is given that the document does not say.
const roleClauses = (a: AgreementItem): Clause[] => {
  const t = a.terms;
  const role = partyTitle(a);
  const type = a.participationType;
  const pct = t.equity_percent != null ? `${t.equity_percent}%` : TO_COMPLETE;
  const hasMoney = a.amount != null || (type === "contractor" && t.compensation_amount != null);
  const clauses: Clause[] = [];

  const intro: Record<typeof type, string> = {
    investor: `The ${role} provides financial investment to the Project on the terms below.`,
    equity_holder: `The ${role} will hold equity in the Project on the terms below. The ${role} does not become an employee, manager or co-founder of the Project because of this agreement.`,
    co_founder: `The ${role} joins the Project as a co-founder and business partner, in the role of ${t.role_title || TO_COMPLETE}.`,
    contractor: `The ${role} provides professional services to the Project as an independent contractor, not as an employee, partner, co-founder or owner of the Project.`,
  };
  clauses.push({
    heading: "Parties and roles",
    paragraphs: [
      `This agreement is between ${who(a.founder)}, the "Founder", and ${who(a.investor)}, the "${role}", about the project "${a.ideaTitle ?? "to be named"}" (the "Project").`,
      intro[type],
      ...(hasMoney ? ["All amounts are in US dollars."] : []),
    ],
  });

  if (type === "investor") {
    clauses.push({ heading: `The investment (${TYPE_LABELS[a.type].toLowerCase()})`, paragraphs: investmentClause(a) });
    if (t.expected_returns) clauses.push({ heading: "Expected returns", paragraphs: [t.expected_returns, "Expected returns are what the parties hope for. They are not promised unless this agreement says so in plain words."] });
    if (t.investment_conditions) clauses.push({ heading: "Conditions of the investment", paragraphs: paragraphsOf(t.investment_conditions) });
    clauses.push(scheduleClause(a, role));
  } else if (type === "equity_holder") {
    const equity = [`The ${role} will hold ${pct} of the equity of the Project.`];
    if (a.amount != null) {
      equity.push(`The ${role} will pay ${formatExactMoney(a.amount)} for this equity, on the payment schedule below.`);
      const valuation = t.equity_percent != null ? impliedValuation(a.amount, t.equity_percent) : null;
      if (valuation != null) equity.push(`This values the Project at ${formatExactMoney(valuation)}.`);
    } else {
      equity.push(`The ${role} pays no price for this equity.`);
    }
    equity.push("The legal form of the shares, and any share certificate, will be documented separately by the parties. This agreement gives no equity or ownership other than this.");
    clauses.push({ heading: "Equity", paragraphs: equity });
    clauses.push({ heading: "Ownership rights", paragraphs: [t.ownership_rights || TO_COMPLETE] });
    if (t.equity_conditions) clauses.push({ heading: "Conditions", paragraphs: paragraphsOf(t.equity_conditions) });
    if (a.amount != null) clauses.push(scheduleClause(a, role));
  } else if (type === "co_founder") {
    clauses.push({
      heading: "Role and responsibilities",
      paragraphs: [
        `The ${role} will work on the Project as ${t.role_title || TO_COMPLETE}. The ${role}'s responsibilities are:`,
        t.investor_responsibilities || TO_COMPLETE,
        ...(t.time_commitment ? [`Time commitment: ${t.time_commitment}.`] : []),
      ],
    });
    clauses.push({ heading: "Decision-making", paragraphs: [t.decision_rights || TO_COMPLETE] });
    clauses.push({
      heading: "Ownership",
      paragraphs: t.equity_percent != null
        ? [
          `The ${role} will hold ${pct} of the equity of the Project${t.vesting ? `, vesting as follows: ${t.vesting}` : ""}.`,
          "The legal form of the shares will be documented separately by the parties. This agreement gives no equity or ownership other than this.",
        ]
        : [`This agreement gives the ${role} no equity or other ownership in the Project. Any ownership must be agreed separately in writing and documented before it exists.`],
    });
    clauses.push({ heading: "Expectations and exit", paragraphs: [t.exit_conditions || TO_COMPLETE] });
  } else {
    clauses.push({ heading: "Services", paragraphs: [t.services || TO_COMPLETE] });
    clauses.push({ heading: "Deliverables and timeline", paragraphs: [t.deliverables || TO_COMPLETE, `Deadline or timeline: ${t.timeline || TO_COMPLETE}.`] });
    clauses.push({
      heading: "Compensation",
      paragraphs: [
        ...(t.compensation_amount != null ? [`The Founder will pay the ${role} ${formatExactMoney(t.compensation_amount)} for the services.`] : []),
        t.compensation_terms || TO_COMPLETE,
        `This compensation is paid by the Project to the ${role}. It is not an investment in the Project, and it gives the ${role} no equity or ownership unless the compensation terms above say so in plain words.`,
      ],
    });
  }

  clauses.push({ heading: "Responsibilities of the Founder", paragraphs: [t.founder_responsibilities || TO_COMPLETE] });
  if (type !== "co_founder") clauses.push({ heading: `Responsibilities of the ${role}`, paragraphs: [t.investor_responsibilities || TO_COMPLETE] });

  const ip = type === "contractor"
    ? [CONTRACTOR_IP[t.ip_ownership ?? "startup"], `Each party keeps the tools, know-how and materials it owned before this agreement.`]
    : type === "co_founder"
      ? [`Intellectual property that the ${role} creates for the Project while this agreement is in force belongs to the Project. Each party keeps the intellectual property it owned before this agreement.`]
      : [`The Project's intellectual property stays with the Project. This agreement gives the ${role} no rights in it, other than those that come with any equity held under this agreement.`];
  clauses.push({ heading: "Intellectual property", paragraphs: [...ip, ...(t.ip_terms ? paragraphsOf(t.ip_terms) : [])] });

  // Only when the parties wrote contribution terms, so agreements without them read exactly as before.
  if (t.contribution_terms) {
    clauses.push({
      heading: "Contributions and idea ownership",
      paragraphs: [
        `The Founder remains recorded on PitchBridge as the original creator of the idea behind the Project. Contributions that either party records on PitchBridge are evidence of the work each of them did. Recording or acknowledging a contribution does not by itself give or transfer any ownership, equity or intellectual property; only this agreement, or another agreement signed by both parties, can do that.`,
        ...paragraphsOf(t.contribution_terms),
      ],
    });
  }

  clauses.push({
    heading: "Confidentiality",
    paragraphs: [
      `Each party will keep private all non-public information it receives from the other because of this agreement, including the detailed pitch and documents the ${role} read on PitchBridge under the confidentiality terms they accepted, if any. Those confidentiality terms continue to apply alongside this clause. This duty continues after this agreement ends.`,
    ],
  });

  const ending: Record<typeof type, string> = {
    investor: "This agreement starts when both parties have signed it on PitchBridge. It can be changed or ended early only if both parties agree in writing, or if one party seriously breaks it and does not put that right within 30 days of written notice from the other.",
    equity_holder: `This agreement starts when both parties have signed it on PitchBridge and lasts for as long as the ${role} holds the equity. It can be changed or ended early only if both parties agree in writing, or if one party seriously breaks it and does not put that right within 30 days of written notice from the other.`,
    co_founder: `This agreement starts when both parties have signed it on PitchBridge and continues until the ${role} leaves the Project under the exit terms above, or both parties agree in writing to end it. Either party may end it if the other seriously breaks it and does not put that right within 30 days of written notice.`,
    contractor: `This agreement starts when both parties have signed it on PitchBridge and ends when the services have been delivered and paid for. Either party may end it early with 14 days' written notice, and the ${role} is then paid for the work delivered up to that date. Either party may end it at once if the other seriously breaks it and does not put that right within 14 days of written notice.`,
  };
  clauses.push({ heading: "Duration and termination", paragraphs: [ending[type], ...(t.termination_terms ? paragraphsOf(t.termination_terms) : [])] });

  clauses.push({
    heading: "Disputes",
    paragraphs: ["The parties will first try to settle any dispute by talking in good faith for 30 days. If that does not work, the dispute will be decided by the courts that have jurisdiction under the governing law below."],
  });
  clauses.push({ heading: "Governing law", paragraphs: [`This agreement is governed by ${t.governing_law || TO_COMPLETE}.`] });
  clauses.push({
    heading: "Nothing else is given",
    paragraphs: ["This agreement gives no equity, ownership, share of profits, payment or right to take part in the Project other than what is written in it. Anything else must be agreed in writing and signed by both parties."],
  });
  if (t.additional_terms) clauses.push({ heading: "Additional terms", paragraphs: paragraphsOf(t.additional_terms) });
  clauses.push(SIGNING_CLAUSE(a));
  return clauses;
};

export const buildClauses = (a: AgreementItem): Clause[] => {
  if (a.templateVersion === TEMPLATE_V3) return roleClauses(a);
  const t = a.terms;
  const schedule = t.schedule ?? [];
  const total = schedule.reduce((sum, s) => sum + Number(s.amount), 0);
  const electronic = isElectronicTemplate(a.templateVersion);

  const clauses: Clause[] = [
    {
      heading: "Parties and project",
      paragraphs: [
        `This agreement is between ${who(a.investor)}, the "Investor", and ${who(a.founder)}, the "Founder", about the project "${a.ideaTitle ?? "to be named"}" (the "Project").`,
        "All amounts are in US dollars.",
      ],
    },
    { heading: `The investment (${TYPE_LABELS[a.type].toLowerCase()})`, paragraphs: investmentClause(a) },
    {
      heading: "Payment schedule",
      paragraphs: ["The Investor will pay the amount in the following payments."],
      table: {
        head: ["No.", "Due date", "Amount", "Note"],
        rows: schedule.map((s, i) => [String(i + 1), formatDay(s.due_date), formatExactMoney(s.amount), s.note ?? ""]),
        foot: ["", "Total", formatExactMoney(total), ""],
      },
    },
    { heading: "Responsibilities of the Founder", paragraphs: [t.founder_responsibilities || TO_COMPLETE] },
    { heading: "Responsibilities of the Investor", paragraphs: [t.investor_responsibilities || TO_COMPLETE] },
    {
      heading: "Confidentiality",
      paragraphs: [
        "Each party will keep private all non-public information it receives from the other because of this agreement, including the detailed pitch and documents the Investor read on PitchBridge under the confidentiality terms the Investor accepted. This duty continues after this agreement ends.",
      ],
    },
    {
      heading: "Term and ending the agreement",
      paragraphs: [
        `This agreement starts when both parties have ${electronic ? "signed" : "confirmed"} it on PitchBridge. It can be changed or ended early only if both parties agree in writing, or if one party seriously breaks it and does not put that right within 30 days of written notice from the other.`,
      ],
    },
    {
      heading: "Disputes",
      paragraphs: [
        "The parties will first try to settle any dispute by talking in good faith for 30 days. If that does not work, the dispute will be decided by the courts that have jurisdiction under the governing law below.",
      ],
    },
    { heading: "Governing law", paragraphs: [`This agreement is governed by ${t.governing_law || TO_COMPLETE}.`] },
  ];

  if (t.additional_terms) clauses.push({ heading: "Additional terms", paragraphs: t.additional_terms.split(/\n{2,}/).map(p => p.trim()).filter(Boolean) });

  if (!electronic) {
    clauses.push({
      heading: "Confirming this agreement",
      paragraphs: [
        "Each party confirms this agreement by pressing Confirm on PitchBridge after reading it. The parties agree that this has the same effect as signing it.",
        `PitchBridge records each confirmation with the person's name, email and the time, and with the version of the terms they confirmed. This document is version ${a.version} (template ${a.templateVersion}). Changing any term makes a new version, and confirmations of earlier versions do not count for it.`,
        `Fingerprint of this version: ${a.hash}`,
      ],
    });
    return clauses;
  }

  clauses.push(SIGNING_CLAUSE(a));
  return clauses;
};
