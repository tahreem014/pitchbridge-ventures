// What get_idea_history returns (the database's JSON), for the contribution history tests. Times are fixed.
export const FOUNDER = "11111111-1111-4111-8111-111111111111";
export const PARTNER = "22222222-2222-4222-8222-222222222222";
export const INVESTOR = "33333333-3333-4333-8333-333333333333";
export const IDEA = "aaaaaaaa-0000-4000-8000-000000000001";

const publicPart = (description: string) => ({
  title: "Clinic Queue", tagline: "No more waiting rooms", description, category: "HealthTech", stage: "early_revenue", funding_target: 100000, equity_offered: 10,
});

export const fullSnapshot = (description: string, businessModel: string) => ({
  public: publicPart(description),
  details: { business_model: businessModel, target_customers: null, market_research: "Interviews with 12 clinics", financial_estimates: null },
  documents: [{ title: "Pitch deck", sha256: "c".repeat(64), size_bytes: 2048 }],
});
export const restrictedSnapshot = (description: string) => ({ public: publicPart(description), has_details: true, document_count: 1, restricted: true });

const terms = {
  equity_percent: 10, decision_rights: "Joint decisions on hiring", vesting: "Four years with a one-year cliff",
  contribution_terms: "Code written for the project belongs to the project.", founder_responsibilities: "Run the business side",
};

// As the founder sees it: every participant's terms and the confidential pitch.
export const founderHistory = () => ({
  idea: { id: IDEA, title: "Clinic Queue", status: "published", visibility: "public", created_at: "2026-10-01T09:00:00Z" },
  founder: { id: FOUNDER, name: "Fiza Founder", avatar_url: null },
  viewer: { id: FOUNDER, is_founder: true, is_participant: false, can_contribute: true, sees_confidential: true, participation_types: [] },
  origin: {
    creator_id: FOUNDER, creator_name: "Fiza Founder", creator_avatar_url: null, creator_is_founder: true, pitch_version: 2,
    content_hash: "a".repeat(64), submitted_at: "2026-10-01T09:00:00Z", recorded_at: "2026-10-01T09:05:00Z", source: "submission", still_open: false,
    snapshot: fullSnapshot("A queue app for clinics.", "Per-clinic subscription"),
  },
  versions: [
    { version: 3, created_at: "2026-11-02T10:00:00Z", created_by: FOUNDER, author_name: "Fiza Founder", changed_fields: ["details.business_model"],
      content_hash: "b".repeat(64), change_note: "Moved from subscriptions to pay per booking", is_major: true, noted_at: "2026-11-02T10:01:00Z",
      snapshot: fullSnapshot("A queue app for clinics.", "Pay per booking") },
    { version: 2, created_at: "2026-10-01T09:05:00Z", created_by: FOUNDER, author_name: "Fiza Founder", changed_fields: ["details.business_model", "details.market_research"],
      content_hash: "a".repeat(64), change_note: null, is_major: false, noted_at: null, snapshot: fullSnapshot("A queue app for clinics.", "Per-clinic subscription") },
    { version: 1, created_at: "2026-10-01T09:00:00Z", created_by: FOUNDER, author_name: "Fiza Founder", changed_fields: [],
      content_hash: "d".repeat(64), change_note: null, is_major: false, noted_at: null, snapshot: { public: publicPart("A queue app for clinics.") } },
  ],
  participants: [
    { agreement_id: "agr-partner", user_id: PARTNER, name: "Parvez Partner", avatar_url: null, participation_type: "co_founder", agreement_type: "co_founder",
      role_title: "CTO", responsibilities: "Build and run the product", signed_at: "2026-10-10T12:00:00Z", is_you: false, terms },
    { agreement_id: "agr-investor", user_id: INVESTOR, name: "Iqra Investor", avatar_url: null, participation_type: "investor", agreement_type: "equity",
      role_title: null, responsibilities: "Provide the funds", signed_at: "2026-10-20T12:00:00Z", is_you: false,
      terms: { amount: 25000, equity_percent: 5, ip_terms: "No IP rights.", founder_responsibilities: "Report monthly" } },
  ],
  contributions: [
    { id: "c-pending", contributor_id: PARTNER, contributor_name: "Parvez Partner", contributor_role: "co_founder", category: "technical",
      title: "Built the booking API", description: "Designed and built the REST API for bookings.", contributed_on: "2026-11-05", pitch_version: 3,
      milestone_id: "m-pilot", status: "pending", reviewed_by_name: null, reviewed_at: null, review_note: null, withdrawn_at: null,
      created_at: "2026-11-06T08:00:00Z", is_yours: false },
    { id: "c-ack", contributor_id: INVESTOR, contributor_name: "Iqra Investor", contributor_role: "investor", category: "business_strategy",
      title: "Introduced two NGO partners", description: "Connected us with two NGOs that host the pilot.", contributed_on: "2026-10-25", pitch_version: null,
      milestone_id: "m-pilot", status: "acknowledged", reviewed_by_name: "Fiza Founder", reviewed_at: "2026-10-27T09:00:00Z", review_note: "Both joined",
      withdrawn_at: null, created_at: "2026-10-26T08:00:00Z", is_yours: false },
    { id: "c-mine", contributor_id: FOUNDER, contributor_name: "Fiza Founder", contributor_role: "founder", category: "research_planning",
      title: "Wrote the triage protocol", description: "Turned the guidance into twelve questions.", contributed_on: "2026-10-02", pitch_version: null,
      milestone_id: null, status: "recorded", reviewed_by_name: null, reviewed_at: null, review_note: null, withdrawn_at: null,
      created_at: "2026-10-02T08:00:00Z", is_yours: true },
    { id: "c-withdrawn", contributor_id: INVESTOR, contributor_name: "Iqra Investor", contributor_role: "investor", category: "marketing",
      title: "Ran a social campaign", description: "Posted about the pilot on three channels.", contributed_on: "2026-10-28", pitch_version: null,
      milestone_id: null, status: "withdrawn", reviewed_by_name: null, reviewed_at: null, review_note: null, withdrawn_at: "2026-10-29T08:00:00Z",
      created_at: "2026-10-28T08:00:00Z", is_yours: false },
  ],
  milestones: [
    { id: "m-pilot", kind: "milestone", title: "Pilot with three clinics", description: "Four weeks in three clinics", due_date: "2026-11-01",
      status: "completed", created_at: "2026-10-05T08:00:00Z", closed_at: "2026-11-01T17:00:00Z", closing_note: "Urgent patients first in 92% of cases",
      closed_by_name: "Fiza Founder" },
    { id: "m-offline", kind: "task", title: "Offline mode", description: null, due_date: "2026-12-20", status: "planned",
      created_at: "2026-11-03T08:00:00Z", closed_at: null, closing_note: null, closed_by_name: null },
  ],
});

// As the co-founder (no NDA access) sees it: only their own terms, and no confidential pitch text.
export const partnerHistory = () => {
  const h = founderHistory();
  return {
    ...h,
    viewer: { id: PARTNER, is_founder: false, is_participant: true, can_contribute: true, sees_confidential: false, participation_types: ["co_founder"] },
    origin: { ...h.origin, snapshot: restrictedSnapshot("A queue app for clinics.") },
    versions: h.versions.map(v => ({ ...v, snapshot: restrictedSnapshot("A queue app for clinics.") })),
    participants: [
      { ...h.participants[0], is_you: true },
      { ...h.participants[1], agreement_id: null, terms: null },
    ],
    contributions: h.contributions.map(c => ({ ...c, is_yours: c.contributor_id === PARTNER })),
  };
};
