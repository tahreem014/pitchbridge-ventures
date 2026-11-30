// One startup with a founder and one participant of every type, as the database returns it to each of them.
// Mirrors the rules checked on PGlite: KPIs by audience, money for owners and investors, pitch interest for founders,
// every signed agreement for the founder but only their own for a participant.
export const IDEA = "aaaaaaaa-0000-4000-8000-000000000001";
export const FOUNDER = "11111111-1111-4111-8111-111111111111";
export const COFOUNDER = "22222222-2222-4222-8222-222222222222";
export const EQUITY = "33333333-3333-4333-8333-333333333333";
export const INVESTOR = "44444444-4444-4444-8444-444444444444";
export const CONTRACTOR = "55555555-5555-4555-8555-555555555555";

export type Viewer = "founder" | "co_founder" | "equity_holder" | "investor" | "contractor";
export const VIEWER_IDS: Record<Viewer, string> = {
  founder: FOUNDER, co_founder: COFOUNDER, equity_holder: EQUITY, investor: INVESTOR, contractor: CONTRACTOR,
};
const LEVEL: Record<Viewer, string> = { founder: "founder", co_founder: "co_founder", equity_holder: "stakeholder", investor: "stakeholder", contractor: "team" };

export const startupsFor = (viewer: Viewer) => [{
  idea_id: IDEA, title: "Clinic Queue", status: "published", company_name: null,
  is_founder: viewer === "founder", roles: viewer === "founder" ? [] : [viewer],
}];

export const performanceFor = (viewer: Viewer) => {
  const level = LEVEL[viewer];
  return {
    idea: { id: IDEA, title: "Clinic Queue", status: "published", stage: "mvp", created_at: "2026-01-10T10:00:00Z" },
    viewer: { level, is_founder: viewer === "founder", participation_types: viewer === "founder" ? [] : [viewer] },
    months: 24,
    generated_at: "2026-11-30T09:00:00Z",
    team: {
      members: 4,
      by_type: { co_founder: 1, equity_holder: 1, investor: 1, contractor: 1 },
      joined_by_month: [{ month: "2026-06", count: 1 }, { month: "2026-09", count: 1 }, { month: "2026-11", count: 2 }],
    },
    funding: level === "team" ? null : {
      funding_target: 100000, funding_raised: 35000, committed_total: 35000, committed_count: 2,
      committed_by_month: [{ month: "2026-09", amount: 10000, count: 1 }, { month: "2026-11", amount: 25000, count: 1 }],
    },
    interest: level === "founder" || level === "co_founder" ? {
      views: 340, saves: 12, proposals: 5,
      views_by_month: [{ month: "2026-10", count: 120 }, { month: "2026-11", count: 220 }],
      proposals_by_month: [{ month: "2026-11", count: 2 }],
    } : null,
  };
};

const KPI_TEAM = {
  id: "kpi-team", name: "Active clinics", category: "customers", unit: "count", audience: "team", description: null,
  target_value: 50, target_date: "2027-06-30", created_at: "2026-02-01T10:00:00Z", updated_at: "2026-02-01T10:00:00Z",
  startup_kpi_values: [
    { id: "v1", recorded_for: "2026-05-31", value: 8, note: null, updated_at: "2026-06-01T09:00:00Z" },
    { id: "v2", recorded_for: "2026-10-31", value: 15, note: null, updated_at: "2026-11-01T09:00:00Z" },
    { id: "v3", recorded_for: "2026-11-28", value: 21, note: "From the admin panel", updated_at: "2026-11-29T09:00:00Z" },
  ],
};
const KPI_STAKE = {
  id: "kpi-revenue", name: "Monthly revenue", category: "revenue", unit: "currency", audience: "stakeholders", description: null,
  target_value: 20000, target_date: null, created_at: "2026-02-01T10:00:00Z", updated_at: "2026-02-01T10:00:00Z",
  startup_kpi_values: [
    { id: "v4", recorded_for: "2026-10-31", value: 9000, note: null, updated_at: "2026-11-01T09:00:00Z" },
    { id: "v5", recorded_for: "2026-11-28", value: 12500, note: null, updated_at: "2026-11-28T09:00:00Z" },
  ],
};
const KPI_FOUNDERS = {
  id: "kpi-burn", name: "Burn rate", category: "other", unit: "currency", audience: "founders", description: null,
  target_value: null, target_date: null, created_at: "2026-02-01T10:00:00Z", updated_at: "2026-02-01T10:00:00Z",
  startup_kpi_values: [{ id: "v6", recorded_for: "2026-11-28", value: 4000, note: null, updated_at: "2026-11-28T09:00:00Z" }],
};
export const kpisFor = (viewer: Viewer) => {
  const level = LEVEL[viewer];
  return level === "founder" || level === "co_founder" ? [KPI_TEAM, KPI_STAKE, KPI_FOUNDERS] : level === "stakeholder" ? [KPI_TEAM, KPI_STAKE] : [KPI_TEAM];
};

export const MILESTONES = [
  { id: "m-pilot", kind: "milestone", title: "Pilot with 3 clinics", description: null, due_date: "2026-10-15", status: "completed", created_at: "2026-03-01T10:00:00Z", closed_at: "2026-10-12T10:00:00Z", closing_note: "Three clinics live", assignee_id: COFOUNDER, started_at: "2026-08-01T10:00:00Z" },
  { id: "m-launch", kind: "milestone", title: "Public launch", description: "Open sign-ups", due_date: "2027-01-31", status: "planned", created_at: "2026-09-01T10:00:00Z", closed_at: null, closing_note: null, assignee_id: COFOUNDER, started_at: "2026-11-01T10:00:00Z" },
  { id: "t-logo", kind: "task", title: "Design the logo", description: null, due_date: "2026-11-20", status: "completed", created_at: "2026-11-01T10:00:00Z", closed_at: "2026-11-18T10:00:00Z", closing_note: null, assignee_id: CONTRACTOR, started_at: "2026-11-02T10:00:00Z" },
  { id: "t-site", kind: "task", title: "Build the website", description: null, due_date: "2026-11-25", status: "planned", created_at: "2026-11-01T10:00:00Z", closed_at: null, closing_note: null, assignee_id: CONTRACTOR, started_at: null },
  { id: "t-deck", kind: "task", title: "Investor update deck", description: null, due_date: "2026-12-15", status: "planned", created_at: "2026-11-05T10:00:00Z", closed_at: null, closing_note: null, assignee_id: null, started_at: null },
];

export const CONTRIBUTIONS = [
  { id: "c-strategy", contributor_id: COFOUNDER, contributor_name: "Cyrus Cofounder", contributor_role: "co_founder", category: "business_strategy", title: "Pricing model for clinics", description: "Worked out per-clinic pricing.", contributed_on: "2026-09-20", milestone_id: "m-pilot", status: "acknowledged", created_at: "2026-09-20T10:00:00Z", reviewed_at: "2026-09-21T10:00:00Z", review_note: null },
  { id: "c-intro", contributor_id: INVESTOR, contributor_name: "Iqra Investor", contributor_role: "investor", category: "business_strategy", title: "Introduced two hospital buyers", description: "Two warm introductions.", contributed_on: "2026-11-10", milestone_id: null, status: "acknowledged", created_at: "2026-11-10T10:00:00Z", reviewed_at: "2026-11-11T10:00:00Z", review_note: "Very helpful" },
  { id: "c-logo", contributor_id: CONTRACTOR, contributor_name: "Kamal Contractor", contributor_role: "contractor", category: "product_development", title: "Logo files delivered", description: "Three logo options and the final files.", contributed_on: "2026-11-17", milestone_id: "t-logo", status: "acknowledged", created_at: "2026-11-17T10:00:00Z", reviewed_at: "2026-11-18T10:00:00Z", review_note: null },
  { id: "c-wire", contributor_id: CONTRACTOR, contributor_name: "Kamal Contractor", contributor_role: "contractor", category: "technical", title: "Website wireframes", description: "Wireframes for five pages.", contributed_on: "2026-11-26", milestone_id: "t-site", status: "pending", created_at: "2026-11-26T10:00:00Z", reviewed_at: null, review_note: null },
  { id: "c-founder", contributor_id: FOUNDER, contributor_name: "Fiza Founder", contributor_role: "founder", category: "research_planning", title: "Clinic interviews", description: "Interviewed twelve clinics.", contributed_on: "2026-07-01", milestone_id: null, status: "recorded", created_at: "2026-07-01T10:00:00Z", reviewed_at: null, review_note: null },
];

const AGREEMENTS = [
  { id: "a-cof", investor_id: COFOUNDER, participation_type: "co_founder", agreement_type: "co_founder", amount: null, executed_at: "2026-06-01T10:00:00Z", parties: { investor: { name: "Cyrus Cofounder" } },
    terms: { role_title: "CTO", investor_responsibilities: "Build and run the product", decision_rights: "Joint decisions on hiring", time_commitment: "Full time", equity_percent: 10, vesting: "Four years, one-year cliff" } },
  { id: "a-eq", investor_id: EQUITY, participation_type: "equity_holder", agreement_type: "equity_holder", amount: 10000, executed_at: "2026-09-01T10:00:00Z", parties: { investor: { name: "Esha Equity" } },
    terms: { equity_percent: 4, ownership_rights: "Votes on major decisions", investor_responsibilities: "Quarterly advice" } },
  { id: "a-inv", investor_id: INVESTOR, participation_type: "investor", agreement_type: "equity", amount: 25000, executed_at: "2026-11-02T10:00:00Z", parties: { investor: { name: "Iqra Investor" } },
    terms: { equity_percent: 5, investor_responsibilities: "Provide the funds and introductions", schedule: [{ due_date: "2026-11-15", amount: 10000 }, { due_date: "2027-02-15", amount: 15000 }] } },
  { id: "a-con", investor_id: CONTRACTOR, participation_type: "contractor", agreement_type: "contractor", amount: null, executed_at: "2026-11-01T10:00:00Z", parties: { investor: { name: "Kamal Contractor" } },
    terms: { services: "Brand and website design", deliverables: "Logo, website", timeline: "Six weeks", compensation_terms: "Fixed fee in two parts", compensation_amount: 3000, ip_ownership: "startup" } },
];
export const agreementsFor = (viewer: Viewer) => (viewer === "founder" ? AGREEMENTS : AGREEMENTS.filter(a => a.investor_id === VIEWER_IDS[viewer]));

export const PROFILES = [
  { id: FOUNDER, full_name: "Fiza Founder" },
  { id: COFOUNDER, full_name: "Cyrus Cofounder" },
  { id: EQUITY, full_name: "Esha Equity" },
  { id: INVESTOR, full_name: "Iqra Investor" },
  { id: CONTRACTOR, full_name: "Kamal Contractor" },
];

export const tablesFor = (viewer: Viewer): Record<string, unknown[]> => ({
  startup_kpis: kpisFor(viewer),
  idea_milestones: MILESTONES,
  idea_contributions: CONTRIBUTIONS,
  agreements: agreementsFor(viewer),
  profiles: PROFILES,
});
