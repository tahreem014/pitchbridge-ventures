import { format, startOfMonth, subMonths } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import {
  IP_LABELS, PARTICIPATION_LABELS, REPAYMENT_LABELS, TYPE_LABELS, formatDay, isParticipationType,
  type IpOwnership, type ParticipationType, type Repayment,
} from "@/lib/agreementCore";
import {
  CATEGORY_LABELS, CONTRIBUTION_CATEGORIES, type ContributionCategory, type ContributionStatus, type ContributorRole,
  type MilestoneKind, type MilestoneStatus,
} from "@/lib/contributions";
import { STAGE_LABELS, STAGE_ORDER, formatMoney } from "@/lib/portfolio";

// Growth & Performance: how a startup is doing (Startup overview) and what each person contributes (My contributions).
//
// Where the numbers come from:
//   * Manual: startup_kpis / startup_kpi_values, the business figures the founder enters (customers, revenue, ...).
//     Shown with the date they were last updated. Nothing is estimated or filled in.
//   * Calculated: everything else, from records that already exist: milestones and tasks (idea_milestones),
//     contributions (idea_contributions), signed agreements, pitch views/saves/proposals and the idea's funding.
// The database decides what each person may see (RLS and get_startup_performance); this file only does arithmetic.

// --- vocabulary ---
export const KPI_CATEGORIES = ["customers", "revenue", "product", "market", "acquisition", "other"] as const;
export type KpiCategory = (typeof KPI_CATEGORIES)[number];
export const KPI_CATEGORY_LABELS: Record<KpiCategory, string> = {
  customers: "Customers or users",
  revenue: "Revenue",
  product: "Product development",
  market: "Market reach",
  acquisition: "Customer acquisition",
  other: "Other",
};

export const KPI_UNITS = ["count", "currency", "percent"] as const;
export type KpiUnit = (typeof KPI_UNITS)[number];
export const KPI_UNIT_LABELS: Record<KpiUnit, string> = { count: "Number", currency: "Amount (USD)", percent: "Percentage" };

export const KPI_AUDIENCES = ["team", "stakeholders", "founders"] as const;
export type KpiAudience = (typeof KPI_AUDIENCES)[number];
export const KPI_AUDIENCE_LABELS: Record<KpiAudience, string> = {
  team: "Whole team",
  stakeholders: "Owners & investors",
  founders: "Founders only",
};
export const KPI_AUDIENCE_HELP: Record<KpiAudience, string> = {
  team: "Everyone with a signed agreement, contractors included.",
  stakeholders: "You, co-founders, equity holders and investors. Not contractors.",
  founders: "You and your co-founders only.",
};
// Money figures are kept from contractors unless the founder chooses otherwise.
export const defaultAudience = (category: KpiCategory): KpiAudience => (category === "revenue" ? "stakeholders" : "team");

// The database's limits (startup_kpis / startup_kpi_values).
export const KPI_LIMITS = { name: 80, description: 500, note: 300, max: 999_999_999_999.99 } as const;

export type AccessLevel = "founder" | "co_founder" | "stakeholder" | "team";
export const ACCESS_LABELS: Record<AccessLevel, string> = {
  founder: "Founder: you see everything and manage this dashboard",
  co_founder: "Co-founder: you see everything the founder shares",
  stakeholder: "Owner or investor: you see the team, funding and the figures shared with owners and investors",
  team: "Team member: you see the team, the milestones and the figures shared with the whole team",
};

export type WorkState = "pending" | "ongoing" | "completed" | "cancelled";
export const WORK_STATE_LABELS: Record<WorkState, string> = { pending: "Pending", ongoing: "Ongoing", completed: "Completed", cancelled: "Cancelled" };

export const PERIODS = [3, 6, 12] as const;
export type Period = (typeof PERIODS)[number];
// Months asked from the database: twice the longest period, so "this period" can be compared with "the one before".
export const MONTHS_FETCHED = 24;

// --- shapes ---
export interface Startup {
  id: string;
  title: string;
  status: string;
  companyName: string | null;
  isFounder: boolean;
  roles: ParticipationType[];
}

export interface KpiValue { id: string; recordedFor: string; value: number; note: string | null; updatedAt: string }
export interface Kpi {
  id: string;
  name: string;
  category: KpiCategory;
  unit: KpiUnit;
  audience: KpiAudience;
  description: string | null;
  targetValue: number | null;
  targetDate: string | null;
  createdAt: string;
  updatedAt: string;
  values: KpiValue[];          // oldest first
}

export interface MonthCount { month: string; count: number }
export interface MonthAmount { month: string; amount: number; count: number }
export interface Performance {
  idea: { id: string; title: string; status: string; stage: string | null; createdAt: string };
  viewer: { level: AccessLevel; isFounder: boolean; participationTypes: ParticipationType[] };
  months: number;
  generatedAt: string;
  team: { members: number; byType: Partial<Record<ParticipationType, number>>; joinedByMonth: MonthCount[] };
  funding: { target: number; raised: number; committedTotal: number; committedCount: number; committedByMonth: MonthAmount[] } | null;
  interest: { views: number; saves: number; proposals: number; viewsByMonth: MonthCount[]; proposalsByMonth: MonthCount[] } | null;
}

export interface WorkItem {
  id: string;
  kind: MilestoneKind;
  title: string;
  description: string | null;
  dueDate: string | null;
  status: MilestoneStatus;
  createdAt: string;
  closedAt: string | null;
  closingNote: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  startedAt: string | null;
}

export interface TeamContribution {
  id: string;
  contributorId: string | null;
  contributorName: string;
  contributorRole: ContributorRole;
  category: ContributionCategory;
  title: string;
  description: string;
  contributedOn: string;
  milestoneId: string | null;
  status: ContributionStatus;
  createdAt: string;
  reviewedAt: string | null;
  reviewNote: string | null;
}

export interface MyAgreement {
  id: string;
  type: ParticipationType;
  agreementType: string;
  amount: number | null;
  terms: Record<string, unknown>;
  signedAt: string | null;
}

export interface TeamMember { userId: string; name: string; label: string }

export interface GrowthData {
  performance: Performance;
  kpis: Kpi[];
  items: WorkItem[];
  contributions: TeamContribution[];
  myAgreements: MyAgreement[];     // the viewer's own fully signed agreements on this startup
  team: TeamMember[];              // who work can be assigned to (complete for the founder only)
}

// --- reading what the database returns, defensively ---
type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null;
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);
const participation = (v: unknown): ParticipationType[] => arr(v).filter((t): t is ParticipationType => isParticipationType(t));
const monthCounts = (v: unknown): MonthCount[] => arr(v).map(obj).map(m => ({ month: String(m.month ?? ""), count: num(m.count) ?? 0 }));

export const parseStartups = (raw: unknown): Startup[] =>
  arr(raw).map(obj).filter(s => str(s.idea_id)).map(s => ({
    id: String(s.idea_id),
    title: str(s.title) ?? "Untitled startup",
    status: String(s.status ?? ""),
    companyName: str(s.company_name),
    isFounder: s.is_founder === true,
    roles: participation(s.roles),
  }));

export const parsePerformance = (raw: unknown): Performance => {
  const p = obj(raw), idea = obj(p.idea), viewer = obj(p.viewer), team = obj(p.team);
  const funding = p.funding ? obj(p.funding) : null;
  const interest = p.interest ? obj(p.interest) : null;
  const byType: Partial<Record<ParticipationType, number>> = {};
  for (const [k, v] of Object.entries(obj(team.by_type))) if (isParticipationType(k)) byType[k] = num(v) ?? 0;
  return {
    idea: { id: String(idea.id ?? ""), title: str(idea.title) ?? "Untitled startup", status: String(idea.status ?? ""), stage: str(idea.stage), createdAt: String(idea.created_at ?? "") },
    viewer: {
      level: oneOf(viewer.level, ["founder", "co_founder", "stakeholder", "team"] as const, "team"),
      isFounder: viewer.is_founder === true,
      participationTypes: participation(viewer.participation_types),
    },
    months: num(p.months) ?? MONTHS_FETCHED,
    generatedAt: String(p.generated_at ?? ""),
    team: { members: num(team.members) ?? 0, byType, joinedByMonth: monthCounts(team.joined_by_month) },
    funding: funding && {
      target: num(funding.funding_target) ?? 0,
      raised: num(funding.funding_raised) ?? 0,
      committedTotal: num(funding.committed_total) ?? 0,
      committedCount: num(funding.committed_count) ?? 0,
      committedByMonth: arr(funding.committed_by_month).map(obj).map(m => ({ month: String(m.month ?? ""), amount: num(m.amount) ?? 0, count: num(m.count) ?? 0 })),
    },
    interest: interest && {
      views: num(interest.views) ?? 0,
      saves: num(interest.saves) ?? 0,
      proposals: num(interest.proposals) ?? 0,
      viewsByMonth: monthCounts(interest.views_by_month),
      proposalsByMonth: monthCounts(interest.proposals_by_month),
    },
  };
};

export const parseKpis = (raw: unknown): Kpi[] =>
  arr(raw).map(obj).map(k => ({
    id: String(k.id ?? ""),
    name: String(k.name ?? ""),
    category: oneOf(k.category, KPI_CATEGORIES, "other"),
    unit: oneOf(k.unit, KPI_UNITS, "count"),
    audience: oneOf(k.audience, KPI_AUDIENCES, "team"),
    description: str(k.description),
    targetValue: num(k.target_value),
    targetDate: str(k.target_date),
    createdAt: String(k.created_at ?? ""),
    updatedAt: String(k.updated_at ?? ""),
    values: arr(k.startup_kpi_values).map(obj)
      .map(v => ({ id: String(v.id ?? ""), recordedFor: String(v.recorded_for ?? ""), value: num(v.value) ?? 0, note: str(v.note), updatedAt: String(v.updated_at ?? "") }))
      .sort((a, b) => a.recordedFor.localeCompare(b.recordedFor)),
  }));

export const parseItems = (raw: unknown, names: Map<string, string>): WorkItem[] =>
  arr(raw).map(obj).map(m => {
    const assigneeId = str(m.assignee_id);
    return {
      id: String(m.id ?? ""),
      kind: m.kind === "task" ? "task" : "milestone",
      title: String(m.title ?? ""),
      description: str(m.description),
      dueDate: str(m.due_date),
      status: oneOf(m.status, ["planned", "completed", "cancelled"] as const, "planned"),
      createdAt: String(m.created_at ?? ""),
      closedAt: str(m.closed_at),
      closingNote: str(m.closing_note),
      assigneeId,
      assigneeName: assigneeId ? names.get(assigneeId) ?? "A former team member" : null,
      startedAt: str(m.started_at),
    };
  });

export const parseContributions = (raw: unknown, names: Map<string, string>): TeamContribution[] =>
  arr(raw).map(obj).map(c => {
    const contributorId = str(c.contributor_id);
    const role = c.contributor_role === "founder" ? "founder" : isParticipationType(c.contributor_role) ? c.contributor_role : "investor";
    return {
      id: String(c.id ?? ""),
      contributorId,
      contributorName: (contributorId && names.get(contributorId)) || str(c.contributor_name) || "A former participant",
      contributorRole: role,
      category: oneOf(c.category, CONTRIBUTION_CATEGORIES, "other"),
      title: String(c.title ?? ""),
      description: String(c.description ?? ""),
      contributedOn: String(c.contributed_on ?? ""),
      milestoneId: str(c.milestone_id),
      status: oneOf(c.status, ["pending", "acknowledged", "declined", "withdrawn", "recorded"] as const, "pending"),
      createdAt: String(c.created_at ?? ""),
      reviewedAt: str(c.reviewed_at),
      reviewNote: str(c.review_note),
    };
  });

// --- talking to the database ---
export const growthError = (error: unknown): string => {
  const message = error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message ?? "") : "";
  return message || "Something went wrong. Please try again.";
};
export const isNoAccess = (error: unknown) =>
  !!error && typeof error === "object" && ((error as { code?: string }).code === "PB001" || /Only the founder and people with a signed agreement/.test(growthError(error)));

export const fetchMyStartups = async (): Promise<Startup[]> => {
  const { data, error } = await supabase.rpc("list_my_startups");
  if (error) throw error;
  return parseStartups(data);
};

export const fetchGrowth = async (ideaId: string, userId: string): Promise<GrowthData> => {
  const [perf, kpis, items, contributions, agreements] = await Promise.all([
    supabase.rpc("get_startup_performance", { _idea_id: ideaId, _months: MONTHS_FETCHED }),
    supabase.from("startup_kpis")
      .select("id, name, category, unit, audience, description, target_value, target_date, created_at, updated_at, startup_kpi_values(id, recorded_for, value, note, updated_at)")
      .eq("idea_id", ideaId).order("created_at"),
    supabase.from("idea_milestones")
      .select("id, kind, title, description, due_date, status, created_at, closed_at, closing_note, assignee_id, started_at")
      .eq("idea_id", ideaId).order("created_at"),
    supabase.from("idea_contributions")
      .select("id, contributor_id, contributor_name, contributor_role, category, title, description, contributed_on, milestone_id, status, created_at, reviewed_at, review_note")
      .eq("idea_id", ideaId).order("created_at", { ascending: false }),
    // The row level security returns every signed agreement to the founder, and only their own to a participant.
    supabase.from("agreements")
      .select("id, investor_id, participation_type, agreement_type, amount, terms, executed_at, parties")
      .eq("idea_id", ideaId).eq("status", "executed").order("executed_at"),
  ]);
  const failed = perf.error ?? kpis.error ?? items.error ?? contributions.error ?? agreements.error;
  if (failed) throw failed;

  const performance = parsePerformance(perf.data);
  const agreementRows = arr(agreements.data).map(obj);
  const ids = new Set<string>([userId]);
  for (const m of arr(items.data).map(obj)) if (str(m.assignee_id)) ids.add(String(m.assignee_id));
  for (const c of arr(contributions.data).map(obj)) if (str(c.contributor_id)) ids.add(String(c.contributor_id));
  for (const a of agreementRows) if (str(a.investor_id)) ids.add(String(a.investor_id));
  const names = new Map<string, string>();
  const profiles = await supabase.from("profiles").select("id, full_name").in("id", [...ids]);
  for (const p of arr(profiles.data).map(obj)) { const name = str(p.full_name)?.trim(); if (name) names.set(String(p.id), name); }
  for (const a of agreementRows) {
    const id = String(a.investor_id ?? "");
    const signedName = str(obj(obj(a.parties).investor).name);
    if (id && !names.has(id) && signedName) names.set(id, signedName);
  }

  const myAgreements: MyAgreement[] = agreementRows
    .filter(a => a.investor_id === userId && isParticipationType(a.participation_type))
    .map(a => ({
      id: String(a.id ?? ""),
      type: a.participation_type as ParticipationType,
      agreementType: String(a.agreement_type ?? ""),
      amount: num(a.amount),
      terms: obj(a.terms),
      signedAt: str(a.executed_at),
    }));

  // Who work can be assigned to: the founder and everyone with a signed agreement (the founder reads them all).
  const team: TeamMember[] = [];
  if (performance.viewer.isFounder) {
    team.push({ userId, name: names.get(userId) ?? "You", label: "Founder (you)" });
    const byPerson = new Map<string, ParticipationType[]>();
    for (const a of agreementRows) {
      const id = String(a.investor_id ?? "");
      if (!id || !isParticipationType(a.participation_type)) continue;
      byPerson.set(id, [...new Set([...(byPerson.get(id) ?? []), a.participation_type as ParticipationType])]);
    }
    for (const [id, types] of byPerson) {
      team.push({ userId: id, name: names.get(id) ?? "A participant", label: types.map(t => PARTICIPATION_LABELS[t]).join(", ") });
    }
  }

  return {
    performance,
    kpis: parseKpis(kpis.data),
    items: parseItems(items.data, names),
    contributions: parseContributions(contributions.data, names),
    myAgreements,
    team,
  };
};

// --- writes (the database checks the same rules again) ---
export interface KpiInput {
  name: string;
  category: KpiCategory;
  unit: KpiUnit;
  audience: KpiAudience;
  description: string;
  targetValue: string;   // empty for no goal
  targetDate: string;    // yyyy-mm-dd, empty for none
}
export const emptyKpi = (): KpiInput => ({ name: "", category: "customers", unit: "count", audience: "team", description: "", targetValue: "", targetDate: "" });
export const kpiToInput = (k: Kpi): KpiInput => ({
  name: k.name, category: k.category, unit: k.unit, audience: k.audience, description: k.description ?? "",
  targetValue: k.targetValue == null ? "" : String(k.targetValue), targetDate: k.targetDate ?? "",
});

const parseAmount = (text: string): number | null => {
  const cleaned = text.replace(/[,\s$]/g, "");
  return cleaned === "" || !/^-?\d+(\.\d+)?$/.test(cleaned) ? null : Number(cleaned);
};

export const validateKpi = (f: KpiInput, others: Kpi[] = []): string | null => {
  const name = f.name.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > KPI_LIMITS.name) return `Give the KPI a name of 2 to ${KPI_LIMITS.name} characters`;
  if (others.some(k => k.name.toLowerCase() === name.toLowerCase())) return "This startup already has a KPI with that name";
  if (f.description.trim().length > KPI_LIMITS.description) return `The description can have at most ${KPI_LIMITS.description} characters`;
  if (f.targetValue.trim()) {
    const target = parseAmount(f.targetValue);
    if (target == null || target <= 0 || target > KPI_LIMITS.max) return "Enter a goal above zero";
    if (f.unit === "percent" && target > 100) return "A percentage goal can be at most 100";
  } else if (f.targetDate) {
    return "Enter the goal value for the goal date";
  }
  if (f.targetDate && !/^\d{4}-\d{2}-\d{2}$/.test(f.targetDate)) return "Choose a valid goal date";
  return null;
};

const kpiRow = (f: KpiInput) => ({
  name: f.name.trim().replace(/\s+/g, " "),
  category: f.category,
  unit: f.unit,
  audience: f.audience,
  description: f.description.trim() || null,
  target_value: f.targetValue.trim() ? parseAmount(f.targetValue) : null,
  target_date: f.targetValue.trim() && f.targetDate ? f.targetDate : null,
});

export const saveKpi = async (ideaId: string, f: KpiInput, id?: string) => {
  const { error } = id
    ? await supabase.from("startup_kpis").update(kpiRow(f)).eq("id", id)
    : await supabase.from("startup_kpis").insert({ idea_id: ideaId, ...kpiRow(f) });
  if (error) throw error;
};

export const deleteKpi = async (id: string) => {
  const { error } = await supabase.from("startup_kpis").delete().eq("id", id);
  if (error) throw error;
};

export interface ValueInput { recordedFor: string; value: string; note: string }
export const emptyValue = (today = todayKey()): ValueInput => ({ recordedFor: today, value: "", note: "" });

export const validateValue = (f: ValueInput, kpi: Pick<Kpi, "unit" | "values">, editingId: string | null = null, today = todayKey()): string | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.recordedFor)) return "Choose the date this figure is for";
  if (f.recordedFor > today) return "A figure cannot be recorded for a future date";
  if (kpi.values.some(v => v.recordedFor === f.recordedFor && v.id !== editingId)) return "There is already a figure for this date. Edit that one instead";
  const value = parseAmount(f.value);
  if (value == null) return "Enter a number";
  if (Math.abs(value) > KPI_LIMITS.max) return "That number is too large";
  if (kpi.unit === "count" && value < 0) return "A count cannot be negative";
  if (kpi.unit === "percent" && (value < 0 || value > 100)) return "A percentage must be between 0 and 100";
  if (f.note.trim().length > KPI_LIMITS.note) return `The note can have at most ${KPI_LIMITS.note} characters`;
  return null;
};

export const saveValue = async (ideaId: string, kpiId: string, f: ValueInput, id?: string) => {
  const row = { recorded_for: f.recordedFor, value: parseAmount(f.value) ?? 0, note: f.note.trim() || null };
  const { error } = id
    ? await supabase.from("startup_kpi_values").update(row).eq("id", id)
    : await supabase.from("startup_kpi_values").insert({ kpi_id: kpiId, idea_id: ideaId, ...row });
  if (error) throw error;
};

export const deleteValue = async (id: string) => {
  const { error } = await supabase.from("startup_kpi_values").delete().eq("id", id);
  if (error) throw error;
};

export interface WorkInput { kind: MilestoneKind; title: string; description: string; dueDate: string; assigneeId: string }
export const emptyWork = (): WorkInput => ({ kind: "milestone", title: "", description: "", dueDate: "", assigneeId: "" });

export const addWork = async (ideaId: string, f: WorkInput) => {
  const { error } = await supabase.rpc("add_idea_milestone", {
    _idea_id: ideaId, _kind: f.kind, _title: f.title.trim(), _description: f.description.trim() || null,
    _due_date: f.dueDate || null, _assignee_id: f.assigneeId || null,
  });
  if (error) throw error;
};

export const assignWork = async (id: string, assigneeId: string | null) => {
  const { error } = await supabase.rpc("assign_idea_milestone", { _milestone_id: id, _assignee_id: assigneeId });
  if (error) throw error;
};

export const startWork = async (id: string) => {
  const { error } = await supabase.rpc("start_idea_milestone", { _milestone_id: id });
  if (error) throw error;
};

// --- dates ---
export const todayKey = (now = new Date()) => format(now, "yyyy-MM-dd");
// A date (yyyy-mm-dd) keeps its month; a timestamp is read in the viewer's time zone.
export const monthOf = (value: string) => (/^\d{4}-\d{2}-\d{2}$/.test(value) ? value.slice(0, 7) : format(new Date(value), "yyyy-MM"));
const dayOf = (value: string) => (/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : format(new Date(value), "yyyy-MM-dd"));

export interface MonthSlot { key: string; label: string }
// The last `months` calendar months, oldest first, ending with the current one.
export const monthSlots = (months: number, now = new Date()): MonthSlot[] =>
  Array.from({ length: months }, (_, i) => {
    const d = startOfMonth(subMonths(now, months - 1 - i));
    return { key: format(d, "yyyy-MM"), label: format(d, months > 12 ? "MMM yy" : "MMM") };
  });
// The first day of the period of `months` months that ends this month.
export const periodStart = (months: number, now = new Date()) => format(startOfMonth(subMonths(now, months - 1)), "yyyy-MM-dd");

// --- formatting ---
const plain = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat("en-US", { notation: "compact", minimumFractionDigits: 0, maximumFractionDigits: 1 });
export const formatKpiValue = (value: number, unit: KpiUnit) =>
  unit === "currency" ? formatMoney(value) : unit === "percent" ? `${plain.format(value)}%` : plain.format(value);
export const formatKpiCompact = (value: number, unit: KpiUnit) =>
  unit === "currency" ? (Math.abs(value) >= 10_000 ? `$${compact.format(value)}` : formatMoney(value)) : unit === "percent" ? `${plain.format(value)}%` : Math.abs(value) >= 10_000 ? compact.format(value) : plain.format(value);
export const formatChange = (change: number, unit: KpiUnit) => `${change > 0 ? "+" : change < 0 ? "−" : "±"}${formatKpiValue(Math.abs(change), unit === "percent" ? "count" : unit)}${unit === "percent" ? " pts" : ""}`;
export const stageLabel = (stage: string | null) => (stage && stage in STAGE_LABELS ? STAGE_LABELS[stage as keyof typeof STAGE_LABELS] : null);
// The development stage as a step: MVP is step 3 of 5.
export const stageStep = (stage: string | null) => {
  const i = STAGE_ORDER.indexOf(stage as (typeof STAGE_ORDER)[number]);
  return i < 0 ? null : { step: i + 1, of: STAGE_ORDER.length };
};

// --- milestones and tasks ---
export const workState = (m: Pick<WorkItem, "status" | "startedAt">): WorkState =>
  m.status === "completed" ? "completed" : m.status === "cancelled" ? "cancelled" : m.startedAt ? "ongoing" : "pending";
export const isOverdue = (m: Pick<WorkItem, "status" | "dueDate">, today = todayKey()) => m.status === "planned" && !!m.dueDate && m.dueDate < today;

export interface WorkSummary {
  total: number;          // everything not cancelled
  completed: number;
  ongoing: number;
  pending: number;
  overdue: number;        // open and past the deadline
  cancelled: number;
  pct: number;            // completed of total
  onTime: number;         // completed on or before the deadline
  late: number;           // completed after the deadline
  next: WorkItem | null;  // the open item with the nearest deadline
}

export const summarizeWork = (items: WorkItem[], today = todayKey()): WorkSummary => {
  const live = items.filter(m => m.status !== "cancelled");
  const completed = live.filter(m => m.status === "completed");
  const open = live.filter(m => m.status === "planned");
  const dated = completed.filter(m => m.dueDate && m.closedAt);
  const onTime = dated.filter(m => dayOf(m.closedAt as string) <= (m.dueDate as string)).length;
  const next = open.filter(m => m.dueDate).sort((a, b) => (a.dueDate as string).localeCompare(b.dueDate as string))[0] ?? null;
  return {
    total: live.length,
    completed: completed.length,
    ongoing: open.filter(m => m.startedAt).length,
    pending: open.filter(m => !m.startedAt).length,
    overdue: open.filter(m => isOverdue(m, today)).length,
    cancelled: items.length - live.length,
    pct: live.length ? Math.round((completed.length / live.length) * 100) : 0,
    onTime,
    late: dated.length - onTime,
    next,
  };
};

// Open items first (overdue, then by deadline), then completed (newest first), then cancelled.
export const sortWork = (items: WorkItem[], today = todayKey()) => {
  const rank = (m: WorkItem) => (m.status === "planned" ? (isOverdue(m, today) ? 0 : 1) : m.status === "completed" ? 2 : 3);
  return [...items].sort((a, b) =>
    rank(a) - rank(b)
    || (a.status === "planned" ? (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") : (b.closedAt ?? "").localeCompare(a.closedAt ?? ""))
    || a.createdAt.localeCompare(b.createdAt));
};

// A contribution that counts: acknowledged by the founder, or recorded by the founder about their own work.
export const counts = (c: Pick<TeamContribution, "status">) => c.status === "acknowledged" || c.status === "recorded";

// --- KPIs ---
export interface KpiSummary {
  latest: KpiValue | null;
  previous: KpiValue | null;
  change: number | null;             // latest minus the one before
  changePct: number | null;
  base: KpiValue | null;             // the last figure before the period started
  periodChange: number | null;       // latest minus base
  goalPct: number | null;            // latest as a share of the goal, 0-100
  goal: "none" | "met" | "open" | "missed";
  lastUpdated: string | null;        // when a figure was last entered or corrected
  inPeriod: KpiValue[];              // figures dated inside the period
}

export const summarizeKpi = (kpi: Kpi, months: number, now = new Date()): KpiSummary => {
  const values = kpi.values;
  const latest = values.at(-1) ?? null;
  const previous = values.length > 1 ? values[values.length - 2] : null;
  const start = periodStart(months, now);
  const before = values.filter(v => v.recordedFor < start);
  const base = before.at(-1) ?? null;
  const change = latest && previous ? latest.value - previous.value : null;
  const today = todayKey(now);
  const met = kpi.targetValue != null && latest != null && latest.value >= kpi.targetValue;
  return {
    latest,
    previous,
    change,
    changePct: change != null && previous && previous.value !== 0 ? Math.round((change / Math.abs(previous.value)) * 1000) / 10 : null,
    base,
    periodChange: latest && base && latest !== base ? latest.value - base.value : null,
    goalPct: kpi.targetValue != null && latest ? Math.max(0, Math.min(100, Math.round((latest.value / kpi.targetValue) * 100))) : null,
    goal: kpi.targetValue == null ? "none" : met ? "met" : kpi.targetDate && kpi.targetDate < today ? "missed" : "open",
    lastUpdated: values.reduce<string | null>((last, v) => (!last || v.updatedAt > last ? v.updatedAt : last), null),
    inPeriod: values.filter(v => v.recordedFor >= start),
  };
};

// --- calculated activity, month by month ---
export interface MonthActivity extends MonthSlot {
  milestones: number;      // milestones completed
  tasks: number;           // tasks completed
  contributions: number;   // contributions that count, by the date of the work
  members: number;         // people whose agreement was fully signed
  committed: number;       // money in agreements signed that month (null funding = 0)
  views: number;
  proposals: number;
}

export const activityByMonth = (data: Pick<GrowthData, "items" | "contributions" | "performance">, months: number, now = new Date()): MonthActivity[] => {
  const slots = monthSlots(months, now);
  const tally = (keys: string[]) => {
    const m = new Map<string, number>();
    for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1);
    return m;
  };
  const done = data.items.filter(m => m.status === "completed" && m.closedAt);
  const milestones = tally(done.filter(m => m.kind === "milestone").map(m => monthOf(m.closedAt as string)));
  const tasks = tally(done.filter(m => m.kind === "task").map(m => monthOf(m.closedAt as string)));
  const contributions = tally(data.contributions.filter(counts).map(c => monthOf(c.contributedOn)));
  const p = data.performance;
  const members = new Map(p.team.joinedByMonth.map(m => [m.month, m.count]));
  const committed = new Map((p.funding?.committedByMonth ?? []).map(m => [m.month, m.amount]));
  const views = new Map((p.interest?.viewsByMonth ?? []).map(m => [m.month, m.count]));
  const proposals = new Map((p.interest?.proposalsByMonth ?? []).map(m => [m.month, m.count]));
  return slots.map(s => ({
    ...s,
    milestones: milestones.get(s.key) ?? 0,
    tasks: tasks.get(s.key) ?? 0,
    contributions: contributions.get(s.key) ?? 0,
    members: members.get(s.key) ?? 0,
    committed: committed.get(s.key) ?? 0,
    views: views.get(s.key) ?? 0,
    proposals: proposals.get(s.key) ?? 0,
  }));
};

export type ActivityKey = "milestones" | "tasks" | "contributions" | "members" | "committed" | "views" | "proposals";
export interface Comparison { key: string; label: string; current: number; previous: number; money?: boolean }

// This period against the one before it, for everything the viewer may see. Needs 2 x months of activity.
export const comparePeriods = (activity: MonthActivity[], months: number, visible: { funding: boolean; interest: boolean }): Comparison[] => {
  const current = activity.slice(-months);
  const previous = activity.slice(-2 * months, -months);
  const total = (rows: MonthActivity[], key: ActivityKey) => rows.reduce((s, r) => s + r[key], 0);
  const rows: { key: ActivityKey; label: string; money?: boolean }[] = [
    { key: "milestones", label: "Milestones completed" },
    { key: "tasks", label: "Tasks completed" },
    { key: "contributions", label: "Contributions recorded" },
    { key: "members", label: "People who joined" },
  ];
  if (visible.funding) rows.push({ key: "committed", label: "Money in signed agreements", money: true });
  if (visible.interest) rows.push({ key: "views", label: "Pitch views" }, { key: "proposals", label: "Proposals received" });
  return rows.map(r => ({ key: r.key, label: r.label, current: total(current, r.key), previous: total(previous, r.key), money: r.money }));
};

// --- my contributions ---
export interface MyWork {
  assigned: WorkItem[];
  summary: WorkSummary;
  contributions: TeamContribution[];
  counted: number;
  pending: number;
  declined: number;
  achieved: WorkItem[];                                   // completed items that were theirs or that their work counted towards
  byMonth: (MonthSlot & { contributions: number; completed: number; total: number })[];
  byCategory: { category: ContributionCategory; label: string; count: number }[];
}

export const myWork = (userId: string, items: WorkItem[], contributions: TeamContribution[], months: number, now = new Date()): MyWork => {
  const today = todayKey(now);
  const assigned = sortWork(items.filter(m => m.assigneeId === userId), today);
  const mine = contributions.filter(c => c.contributorId === userId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const countedMine = mine.filter(counts);
  const linked = new Set(countedMine.map(c => c.milestoneId).filter((id): id is string => !!id));
  const achieved = items
    .filter(m => m.status === "completed" && (m.assigneeId === userId || linked.has(m.id)))
    .sort((a, b) => (b.closedAt ?? "").localeCompare(a.closedAt ?? ""));
  const slots = monthSlots(months, now);
  let running = 0;
  const startKey = slots[0]?.key ?? "";
  // The running total starts with everything before the period, so the line shows real progress, not a reset.
  running += countedMine.filter(c => monthOf(c.contributedOn) < startKey).length
    + assigned.filter(m => m.status === "completed" && m.closedAt && monthOf(m.closedAt) < startKey).length;
  const byMonth = slots.map(s => {
    const c = countedMine.filter(x => monthOf(x.contributedOn) === s.key).length;
    const d = assigned.filter(m => m.status === "completed" && m.closedAt && monthOf(m.closedAt) === s.key).length;
    running += c + d;
    return { ...s, contributions: c, completed: d, total: running };
  });
  const byCategory = CONTRIBUTION_CATEGORIES
    .map(category => ({ category, label: CATEGORY_LABELS[category], count: countedMine.filter(c => c.category === category).length }))
    .filter(x => x.count > 0)
    .sort((a, b) => b.count - a.count);
  return {
    assigned,
    summary: summarizeWork(assigned, today),
    contributions: mine,
    counted: countedMine.length,
    pending: mine.filter(c => c.status === "pending").length,
    declined: mine.filter(c => c.status === "declined").length,
    achieved,
    byMonth,
    byCategory,
  };
};

// --- what each role is measured on ---
export interface Fact { label: string; value: string }
export interface Metric { label: string; value: string; hint?: string }
export interface RoleSection {
  key: string;
  role: ParticipationType | "founder";
  title: string;
  subtitle: string;
  signedAt: string | null;
  agreementId: string | null;
  facts: Fact[];          // what was agreed (from the signed agreement)
  metrics: Metric[];      // calculated from recorded work
  note: string | null;
}

const text = (terms: Record<string, unknown>, key: string) => {
  const v = terms[key];
  return typeof v === "string" && v.trim() ? v.trim() : null;
};
const numberTerm = (terms: Record<string, unknown>, key: string) => num(terms[key]);
const facts = (pairs: [string, string | null][]): Fact[] => pairs.filter((p): p is [string, string] => p[1] != null).map(([label, value]) => ({ label, value }));
const outOf = (done: number, total: number) => (total === 0 ? "None yet" : `${done} of ${total}`);

const STRATEGIC: ContributionCategory[] = ["business_strategy", "research_planning", "marketing"];

export interface ScheduledPayment { dueDate: string; amount: number; note: string | null }
export const paymentSchedule = (terms: Record<string, unknown>): ScheduledPayment[] =>
  arr(terms.schedule).map(obj)
    .map(s => ({ dueDate: String(s.due_date ?? ""), amount: num(s.amount) ?? 0, note: str(s.note) }))
    .filter(s => /^\d{4}-\d{2}-\d{2}$/.test(s.dueDate))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

export const roleSections = (
  input: { userId: string; isFounder: boolean; agreements: MyAgreement[]; work: MyWork; items: WorkItem[]; contributions: TeamContribution[] },
  now = new Date(),
): RoleSection[] => {
  const { userId, isFounder, agreements, work, items, contributions } = input;
  const today = todayKey(now);
  const sections: RoleSection[] = [];
  const counted = work.contributions.filter(counts);
  const doneAssigned = work.assigned.filter(m => m.status === "completed").length;
  const openAssigned = work.assigned.filter(m => m.status === "planned").length;

  if (isFounder) {
    const all = summarizeWork(items.filter(m => m.kind === "milestone"), today);
    const toReview = contributions.filter(c => c.status === "pending" && c.contributorId !== userId).length;
    sections.push({
      key: "founder", role: "founder", title: "Founder", subtitle: "You created this startup and manage its goals and records.",
      signedAt: null, agreementId: null, facts: [],
      metrics: [
        { label: "Startup milestones completed", value: outOf(all.completed, all.total), hint: all.overdue ? `${all.overdue} overdue` : undefined },
        { label: "Work assigned to you", value: outOf(doneAssigned, work.assigned.filter(m => m.status !== "cancelled").length), hint: openAssigned ? `${openAssigned} still open` : undefined },
        { label: "Your recorded contributions", value: String(counted.length) },
        { label: "Contributions waiting for your review", value: String(toReview) },
      ],
      note: null,
    });
  }

  for (const a of agreements) {
    const t = a.terms;
    const responsibilities = text(t, "investor_responsibilities");
    const base = { key: a.id, role: a.type, signedAt: a.signedAt, agreementId: a.id };
    if (a.type === "co_founder") {
      const milestones = work.assigned.filter(m => m.kind === "milestone" && m.status !== "cancelled");
      const equity = numberTerm(t, "equity_percent");
      sections.push({
        ...base, title: text(t, "role_title") ? `Co-founder · ${text(t, "role_title")}` : "Co-founder",
        subtitle: "Measured on your responsibilities, business milestones, strategic input and completed work.",
        facts: facts([
          ["Responsibilities", responsibilities],
          ["Decision-making", text(t, "decision_rights")],
          ["Time commitment", text(t, "time_commitment")],
          ["Equity", equity != null ? `${equity}%` : null],
          ["Vesting", text(t, "vesting")],
        ]),
        metrics: [
          { label: "Business milestones achieved", value: outOf(milestones.filter(m => m.status === "completed").length, milestones.length), hint: "milestones assigned to you" },
          { label: "Strategic contributions", value: String(counted.filter(c => STRATEGIC.includes(c.category)).length), hint: "strategy, research, planning and marketing" },
          { label: "Completed work", value: String(doneAssigned + counted.length), hint: `${doneAssigned} assigned items + ${counted.length} recorded contributions` },
        ],
        note: null,
      });
    } else if (a.type === "equity_holder") {
      const equity = numberTerm(t, "equity_percent");
      sections.push({
        ...base, title: "Equity holder", subtitle: "Measured on your agreed involvement and anything assigned to you.",
        facts: facts([
          ["Equity", equity != null ? `${equity}%` : null],
          ["Ownership rights", text(t, "ownership_rights")],
          ["Conditions", text(t, "equity_conditions")],
          ["Agreed involvement", responsibilities],
          ["Price paid", a.amount != null ? formatMoney(a.amount) : null],
        ]),
        metrics: [
          { label: "Assigned responsibilities", value: outOf(doneAssigned, work.assigned.filter(m => m.status !== "cancelled").length), hint: "completed of assigned" },
          { label: "Recorded contributions", value: String(counted.length) },
        ],
        note: "Equity holders only need to record work if their agreement asks for it, so empty figures here are normal.",
      });
    } else if (a.type === "investor") {
      const schedule = paymentSchedule(t);
      const dueSoFar = schedule.filter(s => s.dueDate <= today).reduce((s, x) => s + x.amount, 0);
      const nextPayment = schedule.find(s => s.dueDate > today) ?? null;
      const typeLabel = a.agreementType in TYPE_LABELS ? TYPE_LABELS[a.agreementType as keyof typeof TYPE_LABELS] : null;
      const equity = numberTerm(t, "equity_percent");
      const rate = numberTerm(t, "interest_rate");
      const months = numberTerm(t, "term_months");
      const repayment = text(t, "repayment");
      sections.push({
        ...base, title: "Investor", subtitle: "Measured on your investment commitment and any strategic or business support you record.",
        facts: facts([
          ["Commitment", a.amount != null ? formatMoney(a.amount) : null],
          ["Type", typeLabel],
          ["Equity", a.agreementType === "equity" && equity != null ? `${equity}%` : null],
          ["Loan terms", a.agreementType === "loan" && rate != null && months != null
            ? `${rate}% a year for ${months} months${repayment && repayment in REPAYMENT_LABELS ? `, repaid ${REPAYMENT_LABELS[repayment as Repayment].toLowerCase()}` : ""}` : null],
          ["Arrangement", a.agreementType === "other" ? text(t, "arrangement_title") : null],
          ["Agreed involvement", responsibilities],
        ]),
        metrics: [
          { label: "Investment committed", value: a.amount != null ? formatMoney(a.amount) : "None" },
          { label: "Scheduled to date", value: schedule.length ? formatMoney(dueSoFar) : "No schedule", hint: schedule.length ? `of ${schedule.length} scheduled ${schedule.length === 1 ? "payment" : "payments"}` : undefined },
          { label: "Next scheduled payment", value: nextPayment ? formatMoney(nextPayment.amount) : "None", hint: nextPayment ? `due ${formatDay(nextPayment.dueDate)}` : undefined },
          { label: "Strategic or business support recorded", value: String(counted.length) },
        ],
        note: "Payments are shown as scheduled in your signed agreement. PitchBridge does not track bank transfers, so this is not a record of what was paid.",
      });
    } else {
      const deliverables = work.assigned.filter(m => m.status !== "cancelled");
      const comp = numberTerm(t, "compensation_amount");
      const ip = text(t, "ip_ownership");
      sections.push({
        ...base, title: "Contractor", subtitle: "Measured on your assigned tasks, completed deliverables and deadlines.",
        facts: facts([
          ["Services", text(t, "services")],
          ["Deliverables", text(t, "deliverables")],
          ["Timeline", text(t, "timeline")],
          ["Compensation", [text(t, "compensation_terms"), comp != null ? formatMoney(comp) : null].filter(Boolean).join(" · ") || null],
          ["Who owns the work", ip && ip in IP_LABELS ? IP_LABELS[ip as IpOwnership] : null],
        ]),
        metrics: [
          { label: "Completed deliverables", value: outOf(deliverables.filter(m => m.status === "completed").length, deliverables.length), hint: "assigned tasks and milestones" },
          { label: "Earliest open deadline", value: work.summary.next?.dueDate ? formatDay(work.summary.next.dueDate) : "None", hint: work.summary.next?.title },
          { label: "Overdue", value: String(work.summary.overdue) },
          { label: "Completed on time", value: outOf(work.summary.onTime, work.summary.onTime + work.summary.late), hint: "of completed items with a deadline" },
          { label: "Work recorded", value: String(counted.length), hint: "acknowledged contributions" },
        ],
        note: null,
      });
    }
  }
  return sections;
};
