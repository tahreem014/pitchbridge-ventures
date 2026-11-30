import { supabase } from "@/integrations/supabase/client";
import { PARTICIPATION_LABELS, isParticipationType, type IpOwnership, type ParticipationType } from "@/lib/agreementCore";
import { describeChanges } from "@/lib/pitchAccess";

// The contribution history of an idea: who created it, how it changed, who contributed what, and what each person
// agreed. Everything is read with one call (get_idea_history), which applies the access rules in the database:
// the founder and people with a fully signed agreement see it; confidential pitch text only with NDA access; agreed
// money, equity and rights only for the founder and the participant concerned. Writes go through checked functions
// and nothing is ever edited or deleted afterwards.

export const CONTRIBUTION_CATEGORIES = [
  "business_strategy", "product_development", "technical", "marketing", "research_planning", "task_milestone", "other",
] as const;
export type ContributionCategory = (typeof CONTRIBUTION_CATEGORIES)[number];
export const CATEGORY_LABELS: Record<ContributionCategory, string> = {
  business_strategy: "Business suggestion or strategy",
  product_development: "Product development",
  technical: "Technical work",
  marketing: "Marketing",
  research_planning: "Research and planning",
  task_milestone: "Completed task or milestone",
  other: "Other agreed contribution",
};

export type ContributionStatus = "pending" | "acknowledged" | "declined" | "withdrawn" | "recorded";
export const CONTRIBUTION_STATUS_LABELS: Record<ContributionStatus, string> = {
  pending: "Waiting for the founder's review",
  acknowledged: "Acknowledged by the founder",
  declined: "Declined by the founder",
  withdrawn: "Withdrawn",
  recorded: "Recorded by the founder",
};

export type ContributorRole = "founder" | ParticipationType;
export const roleLabel = (role: ContributorRole) => (role === "founder" ? "Founder" : PARTICIPATION_LABELS[role]);

export type MilestoneKind = "milestone" | "task";
export type MilestoneStatus = "planned" | "completed" | "cancelled";
export const MILESTONE_STATUS_LABELS: Record<MilestoneStatus, string> = { planned: "Planned", completed: "Completed", cancelled: "Cancelled" };

// The same limits the database enforces.
export const HISTORY_LIMITS = { title: 120, description: 4000, reviewNote: 1000, changeNote: 500, milestoneDescription: 2000, closingNote: 1000 } as const;

// Shown on the page, so nobody mistakes these records for a legal guarantee or for equity.
export const OWNERSHIP_NOTICE =
  "Being the original creator of an idea and owning equity in the company are different things. Equity, ownership and intellectual property come only from fully signed agreements. Contributions are recorded as evidence of who did what: recording or acknowledging one never changes anyone's ownership or rights, and none of this is a legal guarantee.";

export interface PitchSnapshot {
  public: Record<string, unknown> | null;
  details: Record<string, string | null> | null;   // null when there was none, or when the viewer may not see it
  documents: { title: string; sha256: string; size_bytes: number }[];
  restricted: boolean;                              // the confidential part was left out for this viewer
  hasDetails: boolean;
  documentCount: number;
}

export interface OriginRecord {
  creatorId: string | null;
  creatorName: string | null;
  creatorAvatarUrl: string | null;
  creatorIsFounder: boolean;
  pitchVersion: number;
  contentHash: string;
  submittedAt: string;
  recordedAt: string;
  source: "submission" | "backfill";
  stillOpen: boolean;
  snapshot: PitchSnapshot;
}

export interface HistoryVersion {
  version: number;
  createdAt: string;
  createdBy: string | null;
  authorName: string | null;
  changedFields: string[];
  changes: string[];
  contentHash: string;
  note: string | null;
  isMajor: boolean;
  snapshot: PitchSnapshot;
}

export interface AgreedTerms {
  amount: number | null;
  equityPercent: number | null;
  ownershipRights: string | null;
  decisionRights: string | null;
  vesting: string | null;
  ipOwnership: IpOwnership | null;
  ipTerms: string | null;
  contributionTerms: string | null;
  founderResponsibilities: string | null;
}

export interface HistoryParticipant {
  agreementId: string | null;     // only for the founder and the participant themself
  userId: string;
  name: string;
  avatarUrl: string | null;
  participationType: ParticipationType;
  roleTitle: string | null;
  responsibilities: string | null;
  signedAt: string | null;
  isYou: boolean;
  terms: AgreedTerms | null;      // only for the founder and the participant themself
}

export interface HistoryContribution {
  id: string;
  contributorId: string | null;
  contributorName: string;
  contributorRole: ContributorRole;
  category: ContributionCategory;
  title: string;
  description: string;
  contributedOn: string;
  pitchVersion: number | null;
  milestoneId: string | null;
  status: ContributionStatus;
  reviewedByName: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  withdrawnAt: string | null;
  createdAt: string;
  isYours: boolean;
}

export interface HistoryMilestone {
  id: string;
  kind: MilestoneKind;
  title: string;
  description: string | null;
  dueDate: string | null;
  status: MilestoneStatus;
  createdAt: string;
  closedAt: string | null;
  closingNote: string | null;
  closedByName: string | null;
}

export interface IdeaHistory {
  idea: { id: string; title: string; status: string; visibility: string; createdAt: string };
  founder: { id: string; name: string; avatarUrl: string | null };
  viewer: { id: string; isFounder: boolean; isParticipant: boolean; canContribute: boolean; seesConfidential: boolean; participationTypes: ParticipationType[] };
  origin: OriginRecord | null;
  versions: HistoryVersion[];
  participants: HistoryParticipant[];
  contributions: HistoryContribution[];
  milestones: HistoryMilestone[];
}

// --- reading what the database returns, defensively ---
type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);

const snapshotOf = (raw: unknown): PitchSnapshot => {
  const s = obj(raw);
  const details = s.details && typeof s.details === "object" && !Array.isArray(s.details) ? (s.details as Record<string, string | null>) : null;
  const documents = arr(s.documents).map(d => obj(d)).map(d => ({ title: String(d.title ?? ""), sha256: String(d.sha256 ?? ""), size_bytes: num(d.size_bytes) ?? 0 }));
  return {
    public: s.public && typeof s.public === "object" ? (s.public as Record<string, unknown>) : null,
    details,
    documents,
    restricted: s.restricted === true,
    hasDetails: details != null || s.has_details === true,
    documentCount: documents.length || (num(s.document_count) ?? 0),
  };
};

const participationOrNull = (v: unknown): ParticipationType | null => (typeof v === "string" && isParticipationType(v) ? v : null);

export const parseHistory = (raw: unknown): IdeaHistory => {
  const h = obj(raw);
  const idea = obj(h.idea), founder = obj(h.founder), viewer = obj(h.viewer), origin = h.origin ? obj(h.origin) : null;
  return {
    idea: { id: String(idea.id ?? ""), title: String(idea.title ?? "Untitled idea"), status: String(idea.status ?? ""), visibility: String(idea.visibility ?? ""), createdAt: String(idea.created_at ?? "") },
    founder: { id: String(founder.id ?? ""), name: str(founder.name) ?? "The founder", avatarUrl: str(founder.avatar_url) },
    viewer: {
      id: String(viewer.id ?? ""),
      isFounder: viewer.is_founder === true,
      isParticipant: viewer.is_participant === true,
      canContribute: viewer.can_contribute === true,
      seesConfidential: viewer.sees_confidential === true,
      participationTypes: arr(viewer.participation_types).map(participationOrNull).filter((t): t is ParticipationType => t != null),
    },
    origin: origin && {
      creatorId: str(origin.creator_id),
      creatorName: str(origin.creator_name),
      creatorAvatarUrl: str(origin.creator_avatar_url),
      creatorIsFounder: origin.creator_is_founder === true,
      pitchVersion: num(origin.pitch_version) ?? 1,
      contentHash: String(origin.content_hash ?? ""),
      submittedAt: String(origin.submitted_at ?? ""),
      recordedAt: String(origin.recorded_at ?? ""),
      source: origin.source === "backfill" ? "backfill" : "submission",
      stillOpen: origin.still_open === true,
      snapshot: snapshotOf(origin.snapshot),
    },
    versions: arr(h.versions).map(obj).map(v => {
      const changedFields = arr(v.changed_fields).filter((f): f is string => typeof f === "string");
      return {
        version: num(v.version) ?? 0,
        createdAt: String(v.created_at ?? ""),
        createdBy: str(v.created_by),
        authorName: str(v.author_name),
        changedFields,
        changes: describeChanges(changedFields),
        contentHash: String(v.content_hash ?? ""),
        note: str(v.change_note),
        isMajor: v.is_major === true,
        snapshot: snapshotOf(v.snapshot),
      };
    }),
    participants: arr(h.participants).map(obj).flatMap(p => {
      const type = participationOrNull(p.participation_type);
      if (!type) return [];
      const t = p.terms ? obj(p.terms) : null;
      const ip = str(t?.ip_ownership);
      return [{
        agreementId: str(p.agreement_id),
        userId: String(p.user_id ?? ""),
        name: str(p.name) ?? "A participant",
        avatarUrl: str(p.avatar_url),
        participationType: type,
        roleTitle: str(p.role_title),
        responsibilities: str(p.responsibilities),
        signedAt: str(p.signed_at),
        isYou: p.is_you === true,
        terms: t && {
          amount: num(t.amount),
          equityPercent: num(t.equity_percent),
          ownershipRights: str(t.ownership_rights),
          decisionRights: str(t.decision_rights),
          vesting: str(t.vesting),
          ipOwnership: ip === "startup" || ip === "licensed" || ip === "contractor" ? ip : null,
          ipTerms: str(t.ip_terms),
          contributionTerms: str(t.contribution_terms),
          founderResponsibilities: str(t.founder_responsibilities),
        },
      }];
    }),
    contributions: arr(h.contributions).map(obj).map(c => ({
      id: String(c.id ?? ""),
      contributorId: str(c.contributor_id),
      contributorName: str(c.contributor_name) ?? "A former participant",
      contributorRole: c.contributor_role === "founder" ? "founder" : participationOrNull(c.contributor_role) ?? "investor",
      category: oneOf(c.category, CONTRIBUTION_CATEGORIES, "other"),
      title: String(c.title ?? ""),
      description: String(c.description ?? ""),
      contributedOn: String(c.contributed_on ?? ""),
      pitchVersion: num(c.pitch_version),
      milestoneId: str(c.milestone_id),
      status: oneOf(c.status, ["pending", "acknowledged", "declined", "withdrawn", "recorded"] as const, "pending"),
      reviewedByName: str(c.reviewed_by_name),
      reviewedAt: str(c.reviewed_at),
      reviewNote: str(c.review_note),
      withdrawnAt: str(c.withdrawn_at),
      createdAt: String(c.created_at ?? ""),
      isYours: c.is_yours === true,
    })),
    milestones: arr(h.milestones).map(obj).map(m => ({
      id: String(m.id ?? ""),
      kind: m.kind === "task" ? "task" : "milestone",
      title: String(m.title ?? ""),
      description: str(m.description),
      dueDate: str(m.due_date),
      status: oneOf(m.status, ["planned", "completed", "cancelled"] as const, "planned"),
      createdAt: String(m.created_at ?? ""),
      closedAt: str(m.closed_at),
      closingNote: str(m.closing_note),
      closedByName: str(m.closed_by_name),
    })),
  };
};

// --- talking to the database ---
// A readable message from a failed call (the database's own wording when it has one).
export const historyError = (error: unknown): string => {
  const message = error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message ?? "") : "";
  return message || "Something went wrong. Please try again.";
};
export const isNoAccess = (error: unknown) =>
  !!error && typeof error === "object" && ((error as { code?: string }).code === "PB001" || /Only the founder and people with a signed agreement|Idea not found/.test(historyError(error)));

export const fetchIdeaHistory = async (ideaId: string): Promise<IdeaHistory> => {
  const { data, error } = await supabase.rpc("get_idea_history", { _idea_id: ideaId });
  if (error) throw error;
  return parseHistory(data);
};

// Whether the signed-in person may open an idea's history (the founder, or someone with a fully signed agreement).
export const canViewHistory = async (ideaId: string): Promise<boolean> => {
  try {
    const { data, error } = await supabase.rpc("can_view_idea_history", { _idea_id: ideaId });
    return !error && data === true;
  } catch {
    return false;
  }
};

export interface ContributionInput {
  category: ContributionCategory | "";
  title: string;
  description: string;
  contributedOn: string;      // yyyy-mm-dd, empty for today
  pitchVersion: string;       // version number, empty for none
  milestoneId: string;        // empty for none
}
export const emptyContribution = (): ContributionInput => ({ category: "", title: "", description: "", contributedOn: "", pitchVersion: "", milestoneId: "" });

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// The first problem with a contribution, or null. The database checks the same things.
export const validateContribution = (f: ContributionInput, today = todayIso()): string | null => {
  if (!f.category) return "Choose a category for the contribution";
  const title = f.title.trim().replace(/\s+/g, " ");
  if (title.length < 3 || title.length > HISTORY_LIMITS.title) return `Give the contribution a title of 3 to ${HISTORY_LIMITS.title} characters`;
  const description = f.description.trim();
  if (description.length < 10) return "Describe the contribution in at least 10 characters";
  if (description.length > HISTORY_LIMITS.description) return `The description can have at most ${HISTORY_LIMITS.description} characters`;
  if (f.contributedOn && !/^\d{4}-\d{2}-\d{2}$/.test(f.contributedOn)) return "Choose a valid date";
  if (f.contributedOn && f.contributedOn > today) return "The date of the contribution cannot be in the future";
  return null;
};

export const recordContribution = async (ideaId: string, f: ContributionInput) => {
  const { data, error } = await supabase.rpc("record_contribution", {
    _idea_id: ideaId,
    _category: f.category,
    _title: f.title.trim(),
    _description: f.description.trim(),
    _contributed_on: f.contributedOn || null,
    _pitch_version: f.pitchVersion ? Number(f.pitchVersion) : null,
    _milestone_id: f.milestoneId || null,
  });
  if (error) throw error;
  return data as string;
};

export const reviewContribution = async (id: string, decision: "acknowledge" | "decline", note: string) => {
  const { error } = await supabase.rpc("review_contribution", { _contribution_id: id, _decision: decision, _note: note.trim() || null });
  if (error) throw error;
};

export const withdrawContribution = async (id: string) => {
  const { error } = await supabase.rpc("withdraw_contribution", { _contribution_id: id });
  if (error) throw error;
};

export interface MilestoneInput { kind: MilestoneKind; title: string; description: string; dueDate: string }
export const emptyMilestone = (): MilestoneInput => ({ kind: "milestone", title: "", description: "", dueDate: "" });

export const validateMilestone = (f: MilestoneInput): string | null => {
  const title = f.title.trim().replace(/\s+/g, " ");
  if (title.length < 3 || title.length > HISTORY_LIMITS.title) return `Give it a title of 3 to ${HISTORY_LIMITS.title} characters`;
  if (f.description.trim().length > HISTORY_LIMITS.milestoneDescription) return `The description can have at most ${HISTORY_LIMITS.milestoneDescription} characters`;
  if (f.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(f.dueDate)) return "Choose a valid due date";
  return null;
};

export const addMilestone = async (ideaId: string, f: MilestoneInput) => {
  const { data, error } = await supabase.rpc("add_idea_milestone", {
    _idea_id: ideaId, _kind: f.kind, _title: f.title.trim(), _description: f.description.trim() || null, _due_date: f.dueDate || null,
  });
  if (error) throw error;
  return data as string;
};

export const closeMilestone = async (id: string, outcome: "completed" | "cancelled", note: string) => {
  const { error } = await supabase.rpc("close_idea_milestone", { _milestone_id: id, _outcome: outcome, _note: note.trim() || null });
  if (error) throw error;
};

// After the founder saves an edit: describes the change in the version it made. Returns the version described, or null
// when the save made no new version (nothing really changed).
export const notePitchChange = async (ideaId: string, note: string, major: boolean, afterVersion: number | null) => {
  const { data, error } = await supabase.rpc("note_pitch_change", { _idea_id: ideaId, _note: note.trim(), _major: major, _after_version: afterVersion });
  if (error) throw error;
  return typeof data === "number" ? data : null;
};

// The newest version number of the founder's own idea (pitch_versions can be read by the founder only).
export const latestVersion = async (ideaId: string): Promise<number | null> => {
  const { data } = await supabase.from("pitch_versions").select("version").eq("idea_id", ideaId).order("version", { ascending: false }).limit(1).maybeSingle();
  return typeof data?.version === "number" ? data.version : null;
};

// --- the timeline ---
export type TimelineEntry =
  | { kind: "origin"; at: string; origin: OriginRecord }
  | { kind: "version"; at: string; version: HistoryVersion }
  | { kind: "milestone"; at: string; milestone: HistoryMilestone }
  | { kind: "contribution"; at: string; contribution: HistoryContribution };

// How the idea developed, newest first: its versions (the first one is the original submission), completed
// milestones, and the contributions that count (acknowledged, or recorded by the founder). With `importantOnly`,
// only the original record, changes marked important and completed milestones.
export const buildTimeline = (h: IdeaHistory, importantOnly = false): TimelineEntry[] => {
  const entries: TimelineEntry[] = [];
  if (h.origin) entries.push({ kind: "origin", at: h.origin.submittedAt, origin: h.origin });
  for (const v of h.versions) {
    if (v.version === 1 && h.origin) continue;   // the original record already stands for version 1
    if (importantOnly && !v.isMajor) continue;
    entries.push({ kind: "version", at: v.createdAt, version: v });
  }
  for (const m of h.milestones) if (m.status === "completed" && m.closedAt) entries.push({ kind: "milestone", at: m.closedAt, milestone: m });
  if (!importantOnly) {
    for (const c of h.contributions) {
      if (c.status === "acknowledged" || c.status === "recorded") entries.push({ kind: "contribution", at: c.reviewedAt ?? c.createdAt, contribution: c });
    }
  }
  return entries.sort((a, b) => b.at.localeCompare(a.at));
};

export const summarizeHistory = (h: IdeaHistory) => ({
  versions: h.versions.length,
  important: h.versions.filter(v => v.isMajor).length,
  contributions: h.contributions.filter(c => c.status === "acknowledged" || c.status === "recorded").length,
  waiting: h.contributions.filter(c => c.status === "pending").length,
  milestonesDone: h.milestones.filter(m => m.status === "completed").length,
  milestonesOpen: h.milestones.filter(m => m.status === "planned").length,
  participants: new Set(h.participants.map(p => p.userId)).size,
});

// Contributions that need something from the viewer first (a review for the founder), then newest first.
export const sortContributions = (items: HistoryContribution[], isFounder: boolean) => {
  const rank = (c: HistoryContribution) => (c.status === "pending" && (isFounder ? !c.isYours : c.isYours) ? 0 : c.status === "withdrawn" ? 2 : 1);
  return [...items].sort((a, b) => rank(a) - rank(b) || b.createdAt.localeCompare(a.createdAt));
};
