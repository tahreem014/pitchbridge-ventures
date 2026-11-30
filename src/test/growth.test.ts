import { describe, expect, it } from "vitest";
import {
  type GrowthData, type Kpi, type MyAgreement, type TeamContribution, type WorkItem,
  activityByMonth, comparePeriods, formatChange, formatKpiValue, isOverdue, monthSlots, myWork, parsePerformance, parseStartups,
  paymentSchedule, roleSections, stageStep, summarizeKpi, summarizeWork, validateKpi, validateValue, workState,
} from "@/lib/growth";

const NOW = new Date(2026, 10, 30, 12, 0, 0);   // 30 Nov 2026, local time
const TODAY = "2026-11-30";
const ME = "me-0000";
const OTHER = "other-0000";

const item = (over: Partial<WorkItem>): WorkItem => ({
  id: "m", kind: "milestone", title: "Item", description: null, dueDate: null, status: "planned", createdAt: "2026-01-01T00:00:00Z",
  closedAt: null, closingNote: null, assigneeId: null, assigneeName: null, startedAt: null, ...over,
});
const contribution = (over: Partial<TeamContribution>): TeamContribution => ({
  id: "c", contributorId: ME, contributorName: "Me", contributorRole: "co_founder", category: "technical", title: "Work", description: "Did some work",
  contributedOn: "2026-11-10", milestoneId: null, status: "acknowledged", createdAt: "2026-11-10T10:00:00Z", reviewedAt: null, reviewNote: null, ...over,
});
const kpi = (over: Partial<Kpi>): Kpi => ({
  id: "k", name: "Active clinics", category: "customers", unit: "count", audience: "team", description: null, targetValue: null, targetDate: null,
  createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", values: [], ...over,
});
const value = (recordedFor: string, v: number, updatedAt = `${recordedFor}T09:00:00Z`) => ({ id: recordedFor, recordedFor, value: v, note: null, updatedAt });

describe("reading the database's answers", () => {
  it("keeps only real startups and known roles", () => {
    expect(parseStartups([
      { idea_id: "a", title: "Clinic Queue", status: "published", company_name: null, is_founder: false, roles: ["contractor", "astronaut"] },
      { title: "no id" },
    ])).toEqual([{ id: "a", title: "Clinic Queue", status: "published", companyName: null, isFounder: false, roles: ["contractor"] }]);
  });

  it("reads a contractor's performance with no money or interest figures", () => {
    const p = parsePerformance({
      idea: { id: "a", title: "Clinic Queue", status: "published", stage: "mvp", created_at: "2026-01-01" },
      viewer: { level: "team", is_founder: false, participation_types: ["contractor"] },
      months: 24, generated_at: "2026-11-30T10:00:00Z",
      team: { members: 2, by_type: { contractor: 1, investor: "1", bogus: 4 }, joined_by_month: [{ month: "2026-11", count: 2 }] },
      funding: null, interest: null,
    });
    expect(p.viewer).toEqual({ level: "team", isFounder: false, participationTypes: ["contractor"] });
    expect(p.team.byType).toEqual({ contractor: 1, investor: 1 });
    expect(p.funding).toBeNull();
    expect(p.interest).toBeNull();
  });

  it("falls back safely on an unexpected answer", () => {
    const p = parsePerformance(null);
    expect(p.viewer.level).toBe("team");
    expect(p.team.members).toBe(0);
  });
});

describe("milestones and tasks", () => {
  it("names the state of each item", () => {
    expect(workState(item({}))).toBe("pending");
    expect(workState(item({ startedAt: "2026-11-01T00:00:00Z" }))).toBe("ongoing");
    expect(workState(item({ status: "completed", closedAt: "2026-11-02T00:00:00Z" }))).toBe("completed");
    expect(workState(item({ status: "cancelled", closedAt: "2026-11-02T00:00:00Z" }))).toBe("cancelled");
    expect(isOverdue(item({ dueDate: "2026-11-29" }), TODAY)).toBe(true);
    expect(isOverdue(item({ dueDate: TODAY }), TODAY)).toBe(false);
    expect(isOverdue(item({ dueDate: "2026-11-01", status: "completed" }), TODAY)).toBe(false);
  });

  it("summarises progress, deadlines and what comes next, leaving cancelled items out", () => {
    const s = summarizeWork([
      item({ id: "1", status: "completed", dueDate: "2026-10-10", closedAt: "2026-10-09T10:00:00Z" }),     // on time
      item({ id: "2", status: "completed", dueDate: "2026-10-10", closedAt: "2026-10-12T10:00:00Z" }),     // late
      item({ id: "3", status: "completed", closedAt: "2026-10-12T10:00:00Z" }),                            // no deadline
      item({ id: "4", dueDate: "2026-11-20" }),                                                            // overdue, pending
      item({ id: "5", dueDate: "2026-12-20", startedAt: "2026-11-01T00:00:00Z" }),                         // ongoing
      item({ id: "6", status: "cancelled", closedAt: "2026-10-01T00:00:00Z" }),
    ], TODAY);
    expect(s).toMatchObject({ total: 5, completed: 3, ongoing: 1, pending: 1, overdue: 1, cancelled: 1, pct: 60, onTime: 1, late: 1 });
    expect(s.next?.id).toBe("4");
  });

  it("is all zeros with nothing recorded", () => {
    expect(summarizeWork([], TODAY)).toMatchObject({ total: 0, completed: 0, pct: 0, next: null });
  });
});

describe("KPIs", () => {
  it("compares the latest figure with the one before and with the start of the period", () => {
    const s = summarizeKpi(kpi({
      targetValue: 50,
      values: [value("2026-03-31", 4), value("2026-08-31", 10), value("2026-10-31", 16), value("2026-11-28", 20, "2026-11-29T08:00:00Z")],
    }), 3, NOW);
    expect(s.latest?.value).toBe(20);
    expect(s.change).toBe(4);
    expect(s.changePct).toBe(25);
    expect(s.base?.value).toBe(10);           // last figure before 1 Sep 2026
    expect(s.periodChange).toBe(10);
    expect(s.inPeriod.map(v => v.value)).toEqual([16, 20]);
    expect(s.goalPct).toBe(40);
    expect(s.goal).toBe("open");
    expect(s.lastUpdated).toBe("2026-11-29T08:00:00Z");
  });

  it("knows when a goal is met or missed", () => {
    expect(summarizeKpi(kpi({ targetValue: 10, values: [value("2026-11-01", 12)] }), 6, NOW)).toMatchObject({ goal: "met", goalPct: 100 });
    expect(summarizeKpi(kpi({ targetValue: 10, targetDate: "2026-11-01", values: [value("2026-11-01", 5)] }), 6, NOW).goal).toBe("missed");
    expect(summarizeKpi(kpi({ values: [value("2026-11-01", 5)] }), 6, NOW).goal).toBe("none");
  });

  it("has nothing to say about a KPI with no figures", () => {
    expect(summarizeKpi(kpi({ targetValue: 10 }), 6, NOW)).toMatchObject({ latest: null, change: null, goalPct: null, lastUpdated: null, inPeriod: [] });
  });

  it("formats values by unit", () => {
    expect(formatKpiValue(12500, "currency")).toBe("$12,500");
    expect(formatKpiValue(42.5, "percent")).toBe("42.5%");
    expect(formatKpiValue(1200, "count")).toBe("1,200");
    expect(formatChange(-300, "currency")).toBe("−$300");
    expect(formatChange(5, "percent")).toBe("+5 pts");
  });

  it("checks a KPI and a figure the way the database does", () => {
    const base = { name: "Revenue", category: "revenue" as const, unit: "currency" as const, audience: "stakeholders" as const, description: "", targetValue: "", targetDate: "" };
    expect(validateKpi(base)).toBeNull();
    expect(validateKpi({ ...base, name: "R" })).toMatch(/2 to 80/);
    expect(validateKpi(base, [kpi({ name: "revenue" })])).toMatch(/already has a KPI/);
    expect(validateKpi({ ...base, targetDate: "2027-01-01" })).toMatch(/goal value/);
    expect(validateKpi({ ...base, unit: "percent", targetValue: "120" })).toMatch(/at most 100/);
    expect(validateKpi({ ...base, targetValue: "20,000" })).toBeNull();

    const k = kpi({ values: [value("2026-11-01", 5)] });
    expect(validateValue({ recordedFor: "2026-11-02", value: "7", note: "" }, k, null, TODAY)).toBeNull();
    expect(validateValue({ recordedFor: "2026-12-01", value: "7", note: "" }, k, null, TODAY)).toMatch(/future/);
    expect(validateValue({ recordedFor: "2026-11-01", value: "7", note: "" }, k, null, TODAY)).toMatch(/already a figure/);
    expect(validateValue({ recordedFor: "2026-11-01", value: "7", note: "" }, k, "2026-11-01", TODAY)).toBeNull();
    expect(validateValue({ recordedFor: "2026-11-02", value: "-1", note: "" }, k, null, TODAY)).toMatch(/negative/);
    expect(validateValue({ recordedFor: "2026-11-02", value: "abc", note: "" }, k, null, TODAY)).toMatch(/number/);
    expect(validateValue({ recordedFor: "2026-11-02", value: "-1500", note: "" }, { ...k, unit: "currency" }, null, TODAY)).toBeNull();
  });
});

describe("calculated activity", () => {
  const performance = parsePerformance({
    viewer: { level: "founder", is_founder: true },
    team: { members: 2, by_type: {}, joined_by_month: [{ month: "2026-11", count: 1 }, { month: "2026-02", count: 1 }] },
    funding: { funding_target: 100000, funding_raised: 25000, committed_total: 25000, committed_count: 1, committed_by_month: [{ month: "2026-11", amount: 25000, count: 1 }] },
    interest: { views: 9, saves: 1, proposals: 2, views_by_month: [{ month: "2026-11", count: 6 }, { month: "2026-07", count: 3 }], proposals_by_month: [] },
  });
  const data: Pick<GrowthData, "items" | "contributions" | "performance"> = {
    performance,
    items: [
      item({ id: "a", status: "completed", closedAt: "2026-11-05T10:00:00Z" }),
      item({ id: "b", kind: "task", status: "completed", closedAt: "2026-10-05T10:00:00Z" }),
      item({ id: "c", kind: "task", status: "completed", closedAt: "2026-07-05T10:00:00Z" }),
    ],
    contributions: [contribution({ contributedOn: "2026-11-02" }), contribution({ id: "p", status: "pending", contributedOn: "2026-11-03" }), contribution({ id: "o", contributedOn: "2026-06-03" })],
  };

  it("counts each month from the records", () => {
    const a = activityByMonth(data, 6, NOW);
    expect(a.map(m => m.key)).toEqual(["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"]);
    expect(a.at(-1)).toMatchObject({ milestones: 1, tasks: 0, contributions: 1, members: 1, committed: 25000, views: 6 });
    expect(a[0].contributions).toBe(1);    // June; the pending one does not count
  });

  it("compares this period with the one before, showing only what the viewer may see", () => {
    const rows = comparePeriods(activityByMonth(data, 6, NOW), 3, { funding: false, interest: true });
    expect(rows.map(r => r.key)).toEqual(["milestones", "tasks", "contributions", "members", "views", "proposals"]);
    expect(rows.find(r => r.key === "tasks")).toMatchObject({ current: 1, previous: 1 });
    expect(rows.find(r => r.key === "views")).toMatchObject({ current: 6, previous: 3 });
  });

  it("labels months with the year when more than a year is shown", () => {
    expect(monthSlots(13, NOW)[0]).toEqual({ key: "2025-11", label: "Nov 25" });
  });

  it("places the development stage", () => {
    expect(stageStep("mvp")).toEqual({ step: 3, of: 5 });
    expect(stageStep(null)).toBeNull();
  });
});

describe("my contributions", () => {
  const items = [
    item({ id: "t1", kind: "task", assigneeId: ME, status: "completed", dueDate: "2026-11-10", closedAt: "2026-11-09T10:00:00Z" }),
    item({ id: "t2", kind: "task", assigneeId: ME, dueDate: "2026-11-20" }),
    item({ id: "t3", kind: "task", assigneeId: ME, dueDate: "2026-12-15", startedAt: "2026-11-25T00:00:00Z" }),
    item({ id: "m1", kind: "milestone", status: "completed", closedAt: "2026-10-01T10:00:00Z" }),     // reached with my linked work
    item({ id: "m2", kind: "milestone", status: "completed", closedAt: "2026-10-02T10:00:00Z" }),     // not mine
    item({ id: "t4", kind: "task", assigneeId: OTHER }),
  ];
  const contributions = [
    contribution({ id: "c1", milestoneId: "m1", category: "business_strategy", contributedOn: "2026-09-20", createdAt: "2026-09-20T10:00:00Z" }),
    contribution({ id: "c2", category: "technical", contributedOn: "2026-11-12", createdAt: "2026-11-12T10:00:00Z" }),
    contribution({ id: "c3", status: "pending", contributedOn: "2026-11-25", createdAt: "2026-11-25T10:00:00Z" }),
    contribution({ id: "c4", status: "declined", milestoneId: "m2", contributedOn: "2026-10-01", createdAt: "2026-10-01T10:00:00Z" }),
    contribution({ id: "c5", contributorId: OTHER, contributedOn: "2026-11-01" }),
    contribution({ id: "c6", category: "technical", contributedOn: "2026-01-15", createdAt: "2026-01-15T10:00:00Z" }),     // before the period
  ];

  it("collects only my tasks, work and achievements", () => {
    const w = myWork(ME, items, contributions, 3, NOW);
    expect(w.assigned.map(m => m.id)).toEqual(["t2", "t3", "t1"]);      // overdue first, then by deadline, then done
    expect(w.summary).toMatchObject({ total: 3, completed: 1, ongoing: 1, pending: 1, overdue: 1, onTime: 1 });
    expect(w.contributions.map(c => c.id)).toEqual(["c3", "c2", "c4", "c1", "c6"]);
    expect({ counted: w.counted, pending: w.pending, declined: w.declined }).toEqual({ counted: 3, pending: 1, declined: 1 });
    expect(w.achieved.map(m => m.id)).toEqual(["t1", "m1"]);            // a declined contribution earns nothing
    expect(w.byCategory).toEqual([{ category: "technical", label: "Technical work", count: 2 }, { category: "business_strategy", label: "Business suggestion or strategy", count: 1 }]);
  });

  it("builds progress over time on top of earlier work", () => {
    const w = myWork(ME, items, contributions, 3, NOW);
    expect(w.byMonth.map(m => [m.key, m.contributions, m.completed, m.total])).toEqual([
      ["2026-09", 1, 0, 2],
      ["2026-10", 0, 0, 2],
      ["2026-11", 1, 1, 4],
    ]);
  });

  it("is empty for someone with nothing recorded", () => {
    const w = myWork("nobody", items, contributions, 6, NOW);
    expect(w.assigned).toEqual([]);
    expect(w.counted).toBe(0);
    expect(w.byMonth.every(m => m.total === 0)).toBe(true);
  });
});

describe("what each role is measured on", () => {
  const items = [
    item({ id: "m1", kind: "milestone", assigneeId: ME, status: "completed", dueDate: "2026-11-01", closedAt: "2026-10-30T10:00:00Z" }),
    item({ id: "m2", kind: "milestone", assigneeId: ME, dueDate: "2026-11-15" }),
    item({ id: "m3", kind: "milestone" }),
  ];
  const contributions = [
    contribution({ id: "s", category: "business_strategy" }),
    contribution({ id: "t", category: "technical" }),
    contribution({ id: "r", status: "pending", contributorId: OTHER }),
  ];
  const work = myWork(ME, items, contributions, 6, NOW);
  const agreement = (over: Partial<MyAgreement>): MyAgreement => ({ id: "a1", type: "co_founder", agreementType: "co_founder", amount: null, terms: {}, signedAt: "2026-06-01T00:00:00Z", ...over });
  const sections = (agreements: MyAgreement[], isFounder = false) => roleSections({ userId: ME, isFounder, agreements, work, items, contributions }, NOW);
  const metric = (s: ReturnType<typeof sections>[number], label: string) => s.metrics.find(m => m.label === label);

  it("a co-founder: responsibilities, business milestones, strategy and completed work", () => {
    const [s] = sections([agreement({ terms: { role_title: "CTO", investor_responsibilities: "Build the product", decision_rights: "Joint on hiring", equity_percent: 10, vesting: "4 years" } })]);
    expect(s.title).toBe("Co-founder · CTO");
    expect(s.facts.map(f => f.label)).toEqual(["Responsibilities", "Decision-making", "Equity", "Vesting"]);
    expect(metric(s, "Business milestones achieved")?.value).toBe("1 of 2");
    expect(metric(s, "Strategic contributions")?.value).toBe("1");
    expect(metric(s, "Completed work")?.value).toBe("3");
  });

  it("an equity holder: agreed involvement, with a note that recording work is optional", () => {
    const [s] = sections([agreement({ type: "equity_holder", agreementType: "equity_holder", amount: 5000, terms: { equity_percent: 4, ownership_rights: "Votes on major decisions" } })]);
    expect(s.facts).toEqual([{ label: "Equity", value: "4%" }, { label: "Ownership rights", value: "Votes on major decisions" }, { label: "Price paid", value: "$5,000" }]);
    expect(metric(s, "Assigned responsibilities")?.value).toBe("1 of 2");
    expect(s.note).toMatch(/only need to record work if their agreement asks/);
  });

  it("an investor: the commitment and its schedule, never shown as paid", () => {
    const terms = { equity_percent: 5, schedule: [{ due_date: "2026-10-01", amount: 10000 }, { due_date: "2027-01-15", amount: 15000 }, { due_date: "bad" }] };
    const [s] = sections([agreement({ type: "investor", agreementType: "equity", amount: 25000, terms })]);
    expect(s.facts.slice(0, 3)).toEqual([{ label: "Commitment", value: "$25,000" }, { label: "Type", value: "Equity investment" }, { label: "Equity", value: "5%" }]);
    expect(metric(s, "Scheduled to date")).toEqual({ label: "Scheduled to date", value: "$10,000", hint: "of 2 scheduled payments" });
    expect(metric(s, "Next scheduled payment")).toEqual({ label: "Next scheduled payment", value: "$15,000", hint: "due Jan 15, 2027" });
    expect(metric(s, "Strategic or business support recorded")?.value).toBe("2");
    expect(s.note).toMatch(/does not track bank transfers/);
    expect(paymentSchedule(terms)).toHaveLength(2);
  });

  it("a contractor: deliverables, deadlines and lateness", () => {
    const [s] = sections([agreement({ type: "contractor", agreementType: "contractor", terms: { services: "Design", deliverables: "Logo", timeline: "6 weeks", compensation_terms: "Fixed fee", compensation_amount: 3000, ip_ownership: "startup" } })]);
    expect(s.facts.find(f => f.label === "Compensation")?.value).toBe("Fixed fee · $3,000");
    expect(s.facts.find(f => f.label === "Who owns the work")?.value).toBe("The startup owns the work");
    expect(metric(s, "Completed deliverables")?.value).toBe("1 of 2");
    expect(metric(s, "Earliest open deadline")).toMatchObject({ value: "Nov 15, 2026" });
    expect(metric(s, "Overdue")?.value).toBe("1");
    expect(metric(s, "Completed on time")?.value).toBe("1 of 1");
  });

  it("the founder: the startup's milestones and the contributions waiting for review", () => {
    const [s] = sections([], true);
    expect(s.role).toBe("founder");
    expect(metric(s, "Startup milestones completed")?.value).toBe("1 of 3");
    expect(metric(s, "Contributions waiting for your review")?.value).toBe("1");
  });

  it("someone with two agreements on one startup gets a section for each", () => {
    const list = sections([agreement({}), agreement({ id: "a2", type: "contractor", agreementType: "contractor" })]);
    expect(list.map(s => s.role)).toEqual(["co_founder", "contractor"]);
  });
});
