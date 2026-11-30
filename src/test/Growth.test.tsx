/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import Growth from "@/pages/app/Growth";
import { CONTRACTOR, FOUNDER, IDEA, VIEWER_IDS, type Viewer, performanceFor, startupsFor, tablesFor } from "./growthFixtures";

const db = vi.hoisted(() => ({
  startups: [] as any[], performance: null as any, perfError: null as any, tables: {} as Record<string, any[]>,
  rpc: [] as [string, any][], writes: [] as any[], errors: {} as Record<string, any>,
}));
const auth = vi.hoisted(() => ({ user: { id: "" }, role: "entrepreneur" }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => {
  const from = (table: string) => {
    const read = () => Promise.resolve({ data: db.tables[table] ?? [], error: db.errors[table] ?? null });
    const chain: any = {
      select: () => chain, eq: () => chain, order: () => chain, in: () => chain,
      then: (ok: any, fail: any) => read().then(ok, fail),
      insert: (row: any) => { db.writes.push(["insert", table, row]); return Promise.resolve({ error: db.errors[`insert:${table}`] ?? null }); },
      update: (row: any) => ({ eq: (_c: string, id: string) => { db.writes.push(["update", table, row, id]); return Promise.resolve({ error: null }); } }),
      delete: () => ({ eq: (_c: string, id: string) => { db.writes.push(["delete", table, id]); return Promise.resolve({ error: null }); } }),
    };
    return chain;
  };
  return {
    supabase: {
      from,
      rpc: (name: string, args: any) => {
        db.rpc.push([name, args]);
        if (name === "list_my_startups") return Promise.resolve({ data: db.startups, error: null });
        if (name === "get_startup_performance") return Promise.resolve(db.perfError ? { data: null, error: db.perfError } : { data: db.performance, error: null });
        return Promise.resolve({ data: null, error: db.errors[name] ?? null });
      },
    },
  };
});
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: any) => <div>{children}</div> }));
vi.mock("sonner", () => ({ toast }));

const as = (viewer: Viewer) => {
  auth.user = { id: VIEWER_IDS[viewer] };
  auth.role = viewer === "founder" ? "entrepreneur" : "investor";
  db.startups = startupsFor(viewer);
  db.performance = performanceFor(viewer);
  db.tables = tablesFor(viewer);
};
const renderPage = (search = "") => render(
  <MemoryRouter initialEntries={[`/app/growth${search}`]}>
    <Routes><Route path="/app/growth" element={<Growth />} /></Routes>
  </MemoryRouter>,
);
const openMine = () => {
  const trigger = screen.getByRole("tab", { name: "My contributions" });
  fireEvent.mouseDown(trigger, { button: 0 });
  fireEvent.click(trigger);
};
const calls = (name: string) => db.rpc.filter(([n]) => n === name).map(([, a]) => a);
const stat = (label: string) => screen.queryByTestId(`stat-${label}`);
const role = (r: string) => screen.findByTestId(`role-${r}`);
const metric = (card: HTMLElement, label: string) => within(card).getByTestId(`metric-${label}`);

beforeAll(() => {
  // Only the clock is fake: 30 Nov 2026, midday. Timers stay real so the page can load.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 30, 12, 0, 0));
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});
afterAll(() => { vi.useRealTimers(); });

beforeEach(() => {
  db.rpc = []; db.writes = []; db.errors = {}; db.perfError = null;
  toast.success.mockReset(); toast.error.mockReset();
  as("founder");
});

describe("Growth & Performance: the founder", () => {
  it("shows calculated and manual figures, each marked with where it comes from", async () => {
    renderPage();
    expect(await screen.findByTestId("kpi-Active clinics")).toBeInTheDocument();
    expect(calls("get_startup_performance")[0]).toEqual({ _idea_id: IDEA, _months: 24 });
    // Every KPI, including the founders-only one.
    expect(screen.getByTestId("kpi-Monthly revenue")).toBeInTheDocument();
    expect(screen.getByTestId("kpi-Burn rate")).toBeInTheDocument();
    // Calculated cards, money and interest included.
    expect(within(stat("Development stage")!).getByText("MVP")).toBeInTheDocument();
    expect(within(stat("Milestone progress")!).getByText("50%")).toBeInTheDocument();
    expect(within(stat("Funding raised")!).getByText("$35,000")).toBeInTheDocument();
    expect(within(stat("Pitch interest")!).getByText("340 views")).toBeInTheDocument();
    expect(within(stat("Team")!).getByText("5 people")).toBeInTheDocument();
    // Manual figures say so, with the date they were last updated.
    const clinics = screen.getByTestId("kpi-Active clinics");
    expect(within(clinics).getByText("21")).toBeInTheDocument();
    expect(within(clinics).getByText(/Manual · updated Nov 29, 2026/)).toBeInTheDocument();
    expect(within(clinics).getByText(/\+6 \(\+40%\)/)).toBeInTheDocument();
    expect(within(clinics).getByText("Whole team")).toBeInTheDocument();
    expect(within(stat("Milestone progress")!).getByText("Calculated")).toBeInTheDocument();
    expect(screen.getByTestId("access-note")).toHaveTextContent(/Founder: you see everything/);
  });

  it("tracks milestones with deadlines, completion dates and overdue work", async () => {
    renderPage();
    const summary = await screen.findByTestId("milestone-summary");
    expect(within(summary).getByText("Completed").nextSibling).toHaveTextContent("2");
    expect(within(summary).getByText("Ongoing").nextSibling).toHaveTextContent("1");
    expect(within(summary).getByText("Overdue").nextSibling).toHaveTextContent("1");
    const site = screen.getByTestId("work-t-site");
    expect(within(site).getByText("Overdue")).toBeInTheDocument();
    expect(within(site).getByText(/Kamal Contractor/)).toBeInTheDocument();
    const pilot = screen.getByTestId("work-m-pilot");
    expect(within(pilot).getByText(/Oct 12, 2026 \(on time\)/)).toBeInTheDocument();
    expect(within(pilot).getByText(/1 linked contribution/)).toBeInTheDocument();
    // Comparison: this period against the one before, with money and interest rows for the founder.
    const table = screen.getByTestId("comparison");
    expect(within(table).getByText("Money in signed agreements")).toBeInTheDocument();
    expect(within(table).getByText("Pitch views")).toBeInTheDocument();
  });

  it("adds a revenue KPI, kept from contractors by default", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Add KPI/ }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Paying clinics revenue" } });
    fireEvent.click(screen.getByLabelText("Category"));
    fireEvent.click(await screen.findByRole("option", { name: "Revenue" }));
    expect(screen.getByLabelText(/Owners & investors/)).toBeChecked();
    fireEvent.change(screen.getByLabelText("Goal (optional)"), { target: { value: "50,000" } });
    fireEvent.click(screen.getByRole("button", { name: "Add KPI" }));
    await waitFor(() => expect(db.writes).toHaveLength(1));
    expect(db.writes[0]).toEqual(["insert", "startup_kpis", {
      idea_id: IDEA, name: "Paying clinics revenue", category: "revenue", unit: "currency", audience: "stakeholders",
      description: null, target_value: 50000, target_date: null,
    }]);
    expect(toast.success).toHaveBeenCalledWith("KPI added");
  });

  it("records a real figure for a KPI, refusing a future date", async () => {
    renderPage();
    const menu = within(await screen.findByTestId("kpi-Active clinics")).getByRole("button", { name: "Manage Active clinics" });
    fireEvent.keyDown(menu, { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Record a figure" }));
    fireEvent.change(screen.getByLabelText("For the date"), { target: { value: "2026-12-05" } });
    fireEvent.change(screen.getByLabelText(/^Value/), { target: { value: "25" } });
    fireEvent.click(screen.getByRole("button", { name: "Save figure" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/future date/);
    fireEvent.change(screen.getByLabelText("For the date"), { target: { value: "2026-11-30" } });
    fireEvent.click(screen.getByRole("button", { name: "Save figure" }));
    await waitFor(() => expect(db.writes).toHaveLength(1));
    expect(db.writes[0]).toEqual(["insert", "startup_kpi_values", { kpi_id: "kpi-team", idea_id: IDEA, recorded_for: "2026-11-30", value: 25, note: null }]);
  });

  it("adds a task for the contractor and completes another one", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Add milestone or task/ }));
    fireEvent.click(screen.getByLabelText("Task"));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Write the onboarding guide" } });
    fireEvent.change(screen.getByLabelText("Deadline (optional)"), { target: { value: "2026-12-20" } });
    fireEvent.click(screen.getByLabelText("Assigned to"));
    fireEvent.click(await screen.findByRole("option", { name: /Kamal Contractor \(Contractor\)/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(calls("add_idea_milestone")).toHaveLength(1));
    expect(calls("add_idea_milestone")[0]).toEqual({
      _idea_id: IDEA, _kind: "task", _title: "Write the onboarding guide", _description: null, _due_date: "2026-12-20", _assignee_id: CONTRACTOR,
    });

    fireEvent.click(within(screen.getByTestId("work-t-deck")).getByRole("button", { name: /Mark completed/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Mark completed" }));
    await waitFor(() => expect(calls("close_idea_milestone")).toHaveLength(1));
    expect(calls("close_idea_milestone")[0]).toEqual({ _milestone_id: "t-deck", _outcome: "completed", _note: null });
  });

  it("sees the founder's own contributions and what waits for review", async () => {
    renderPage("?tab=mine");
    const card = await role("founder");
    expect(metric(card, "Startup milestones completed")).toHaveTextContent("1 of 2");
    expect(metric(card, "Contributions waiting for your review")).toHaveTextContent("1");
    expect(metric(card, "Your recorded contributions")).toHaveTextContent("1");
    expect(screen.getByTestId("my-contribution-c-founder")).toBeInTheDocument();
    expect(screen.queryByTestId("my-contribution-c-strategy")).not.toBeInTheDocument();
  });
});

describe("Growth & Performance: a co-founder", () => {
  beforeEach(() => as("co_founder"));

  it("sees everything the founder sees, read only", async () => {
    renderPage();
    expect(await screen.findByTestId("kpi-Burn rate")).toBeInTheDocument();
    expect(stat("Funding raised")).toBeInTheDocument();
    expect(stat("Pitch interest")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add KPI/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Manage/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Assign/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Whole team")).not.toBeInTheDocument();      // who sees a KPI is the founder's business
  });

  it("is measured on responsibilities, business milestones, strategy and completed work", async () => {
    renderPage();
    await screen.findByTestId("kpi-Burn rate");
    openMine();
    const card = await role("co_founder");
    expect(within(card).getByText("Co-founder · CTO")).toBeInTheDocument();
    expect(within(card).getByText("Build and run the product")).toBeInTheDocument();
    expect(within(card).getByText("Four years, one-year cliff")).toBeInTheDocument();
    expect(metric(card, "Business milestones achieved")).toHaveTextContent("1 of 2");
    expect(metric(card, "Strategic contributions")).toHaveTextContent("1");
    expect(metric(card, "Completed work")).toHaveTextContent("2");
    expect(screen.getByTestId("achieved-m-pilot")).toHaveTextContent(/assigned to you/);
  });
});

describe("Growth & Performance: an equity holder", () => {
  beforeEach(() => as("equity_holder"));

  it("sees funding and shared figures, not founder-only figures or pitch interest", async () => {
    renderPage();
    expect(await screen.findByTestId("kpi-Monthly revenue")).toBeInTheDocument();
    expect(screen.queryByTestId("kpi-Burn rate")).not.toBeInTheDocument();
    expect(stat("Funding raised")).toBeInTheDocument();
    expect(stat("Pitch interest")).not.toBeInTheDocument();
    expect(within(screen.getByTestId("comparison")).queryByText("Pitch views")).not.toBeInTheDocument();
  });

  it("is measured on agreed involvement, with nothing required", async () => {
    renderPage("?tab=mine");
    const card = await role("equity_holder");
    expect(within(card).getByText("4%")).toBeInTheDocument();
    expect(within(card).getByText("Votes on major decisions")).toBeInTheDocument();
    expect(metric(card, "Assigned responsibilities")).toHaveTextContent("None yet");
    expect(metric(card, "Recorded contributions")).toHaveTextContent("0");
    expect(within(card).getByText(/only need to record work if their agreement asks for it/)).toBeInTheDocument();
    expect(screen.getByText("Nothing assigned to you")).toBeInTheDocument();
    expect(screen.getByText("No contributions recorded")).toBeInTheDocument();
  });
});

describe("Growth & Performance: an investor", () => {
  beforeEach(() => as("investor"));

  it("is measured on the commitment and recorded support, never shown as paid", async () => {
    renderPage("?tab=mine");
    const card = await role("investor");
    expect(metric(card, "Investment committed")).toHaveTextContent("$25,000");
    expect(metric(card, "Scheduled to date")).toHaveTextContent("$10,000");
    expect(metric(card, "Next scheduled payment")).toHaveTextContent(/\$15,000.*Feb 15, 2027/);
    expect(metric(card, "Strategic or business support recorded")).toHaveTextContent("1");
    expect(within(card).getByText(/does not track bank transfers/)).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: /Signed/ })).toHaveAttribute("href", "/app/agreements/a-inv");
    expect(screen.getByTestId("my-contribution-c-intro")).toHaveTextContent("Acknowledged by the founder");
  });
});

describe("Growth & Performance: a contractor", () => {
  beforeEach(() => as("contractor"));

  it("sees only whole-team figures, with no money or pitch interest", async () => {
    renderPage();
    expect(await screen.findByTestId("kpi-Active clinics")).toBeInTheDocument();
    expect(screen.queryByTestId("kpi-Monthly revenue")).not.toBeInTheDocument();
    expect(screen.queryByTestId("kpi-Burn rate")).not.toBeInTheDocument();
    expect(stat("Funding raised")).not.toBeInTheDocument();
    expect(stat("Pitch interest")).not.toBeInTheDocument();
    const table = screen.getByTestId("comparison");
    expect(within(table).queryByText("Money in signed agreements")).not.toBeInTheDocument();
    expect(screen.getByTestId("access-note")).toHaveTextContent(/Team member/);
    // Only their own open task can be started; nothing can be assigned or closed.
    expect(within(screen.getByTestId("work-t-site")).getByRole("button", { name: /Mark as started/ })).toBeInTheDocument();
    expect(within(screen.getByTestId("work-t-deck")).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Mark completed/ })).not.toBeInTheDocument();
  });

  it("is measured on assigned tasks, deliverables and deadlines, and can start a task", async () => {
    renderPage("?tab=mine");
    const card = await role("contractor");
    expect(within(card).getByText("Brand and website design")).toBeInTheDocument();
    expect(within(card).getByText("Fixed fee in two parts · $3,000")).toBeInTheDocument();
    expect(metric(card, "Completed deliverables")).toHaveTextContent("1 of 2");
    expect(metric(card, "Earliest open deadline")).toHaveTextContent(/Nov 25, 2026.*Build the website/);
    expect(metric(card, "Overdue")).toHaveTextContent("1");
    expect(metric(card, "Completed on time")).toHaveTextContent("1 of 1");
    expect(screen.getByTestId("my-contribution-c-wire")).toHaveTextContent("Waiting for the founder's review");
    fireEvent.click(within(screen.getByTestId("my-work-t-site")).getByRole("button", { name: /Mark as started/ }));
    await waitFor(() => expect(calls("start_idea_milestone")).toEqual([{ _milestone_id: "t-site" }]));
  });
});

describe("Growth & Performance: empty and refused", () => {
  it("explains what to do when there is no startup yet", async () => {
    as("investor");
    db.startups = [];
    renderPage();
    expect(await screen.findByText("No startup to show yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Discover startups/ })).toHaveAttribute("href", "/app/discover");
    expect(calls("get_startup_performance")).toHaveLength(0);
  });

  it("shows empty states instead of made-up figures for a new startup", async () => {
    db.performance = { ...performanceFor("founder"), idea: { ...performanceFor("founder").idea, stage: null },
      team: { members: 0, by_type: {}, joined_by_month: [] },
      funding: { funding_target: 0, funding_raised: 0, committed_total: 0, committed_count: 0, committed_by_month: [] },
      interest: { views: 0, saves: 0, proposals: 0, views_by_month: [], proposals_by_month: [] } };
    db.tables = { startup_kpis: [], idea_milestones: [], idea_contributions: [], agreements: [], profiles: [{ id: FOUNDER, full_name: "Fiza Founder" }] };
    renderPage();
    expect(await screen.findByText("No business KPIs yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Add your first KPI/ })).toBeInTheDocument();
    expect(screen.getByText("No KPI figures to chart yet")).toBeInTheDocument();
    expect(screen.getByText("Nothing recorded in this period")).toBeInTheDocument();
    expect(screen.getAllByText("No milestones yet")).toHaveLength(2);     // the progress card and the timeline
    expect(within(stat("Development stage")!).getByText("Not set")).toBeInTheDocument();
    expect(within(stat("Team")!).getByText("1 person")).toBeInTheDocument();
    expect(screen.queryByText("Money in signed agreements")).toBeInTheDocument();     // the comparison row, at zero
    expect(screen.queryByRole("img", { name: "Money in signed agreements per month" })).not.toBeInTheDocument();
  });

  it("says so when the database refuses access", async () => {
    db.perfError = { code: "PB001", message: "Only the founder and people with a signed agreement on this startup can see its performance" };
    renderPage();
    expect(await screen.findByText("You cannot see this startup's performance")).toBeInTheDocument();
  });

  it("opens the startup named in the link, from a notification", async () => {
    as("contractor");
    const other = { idea_id: "bbbbbbbb-0000-4000-8000-000000000002", title: "Second Startup", status: "published", company_name: "Second Co", is_founder: false, roles: ["contractor"] };
    db.startups = [...startupsFor("contractor"), other];
    renderPage(`?startup=${other.idea_id}&tab=mine`);
    await waitFor(() => expect(calls("get_startup_performance")[0]).toEqual({ _idea_id: other.idea_id, _months: 24 }));
    expect(await screen.findByTestId("role-contractor")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Startup" })).toHaveTextContent("Second Co · Contractor");
  });
});
