/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import IdeaHistory from "@/pages/app/IdeaHistory";
import { IDEA, PARTNER, founderHistory, partnerHistory } from "./historyFixtures";

const db = vi.hoisted(() => ({ history: null as any, historyError: null as any, rpc: [] as [string, any][], errors: {} as Record<string, any> }));
const auth = vi.hoisted(() => ({ user: { id: "11111111-1111-4111-8111-111111111111" } }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (name: string, args: any) => {
      db.rpc.push([name, args]);
      if (name === "get_idea_history") return Promise.resolve(db.historyError ? { data: null, error: db.historyError } : { data: db.history, error: null });
      return Promise.resolve({ data: name === "record_contribution" ? "new-id" : null, error: db.errors[name] ?? null });
    },
  },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: any) => <div>{children}</div> }));
vi.mock("sonner", () => ({ toast }));

const renderPage = (search = "") => render(
  <MemoryRouter initialEntries={[`/app/ideas/${IDEA}/history${search}`]}>
    <Routes><Route path="/app/ideas/:id/history" element={<IdeaHistory />} /></Routes>
  </MemoryRouter>,
);
const tab = (name: RegExp) => fireEvent.click(screen.getByRole("tab", { name }));
const calls = (name: string) => db.rpc.filter(([n]) => n === name).map(([, a]) => a);

// jsdom lacks what the Radix select list calls when it opens.
beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});

beforeEach(() => {
  db.history = founderHistory(); db.historyError = null; db.rpc = []; db.errors = {};
  auth.user = { id: "11111111-1111-4111-8111-111111111111" };
  toast.success.mockReset(); toast.error.mockReset(); toast.info.mockReset();
});

describe("Contribution history: the founder", () => {
  it("shows the original creator, the rule about ownership and every participant's agreed terms", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { name: "Fiza Founder" })).toBeInTheDocument();
    expect(screen.getByText("Original creator")).toBeInTheDocument();
    expect(screen.getByText(/Original pitch: version 2/)).toBeInTheDocument();
    expect(screen.getByText(/Being the original creator of an idea and owning equity in the company are different things/)).toBeInTheDocument();
    // The founder may read the confidential pitch, so the original record shows it.
    expect(screen.getByText("Per-clinic subscription")).toBeInTheDocument();

    const partner = screen.getByTestId(`participant-${PARTNER}`);
    expect(within(partner).getByText("Co-founder")).toBeInTheDocument();
    expect(within(partner).getByText(/CTO/)).toBeInTheDocument();
    expect(within(partner).getByText("Build and run the product")).toBeInTheDocument();
    expect(within(partner).getByText("10%, vesting: Four years with a one-year cliff")).toBeInTheDocument();
    expect(within(partner).getByText("Code written for the project belongs to the project.")).toBeInTheDocument();
    expect(within(partner).getByRole("link", { name: /view agreement/i })).toHaveAttribute("href", "/app/agreements/agr-partner");
    expect(screen.getByText("$25,000")).toBeInTheDocument();
  });

  it("shows the counts and the timeline, with an important-changes filter and earlier versions", async () => {
    renderPage();
    await screen.findByText("Saved versions");
    expect(screen.getByText("1 waiting for review")).toBeInTheDocument();
    tab(/timeline/i);
    expect(screen.getByText("Moved from subscriptions to pay per booking")).toBeInTheDocument();
    expect(screen.getByText("Important change")).toBeInTheDocument();
    expect(screen.getByText(/Milestone completed: Pilot with three clinics/)).toBeInTheDocument();
    expect(screen.getByTestId("timeline-c-c-ack")).toBeInTheDocument();
    expect(screen.queryByTestId("timeline-c-c-pending")).not.toBeInTheDocument();   // not acknowledged yet

    fireEvent.click(screen.getByRole("switch", { name: /important changes only/i }));
    expect(screen.queryByTestId("timeline-v-2")).not.toBeInTheDocument();
    expect(screen.queryByTestId("timeline-c-c-ack")).not.toBeInTheDocument();
    expect(screen.getByTestId("timeline-v-3")).toBeInTheDocument();

    fireEvent.click(within(screen.getByTestId("timeline-v-3")).getByRole("button", { name: /view this version/i }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Version 3")).toBeInTheDocument();
    expect(within(dialog).getByText("Pay per booking")).toBeInTheDocument();
  });

  it("acknowledges a participant's contribution", async () => {
    renderPage("?tab=contributions");
    const item = await screen.findByTestId("contribution-c-pending");
    expect(within(item).getByText("Waiting for the founder's review")).toBeInTheDocument();
    // The founder's own and already reviewed ones have no review buttons.
    expect(within(screen.getByTestId("contribution-c-mine")).queryByRole("button")).not.toBeInTheDocument();

    fireEvent.click(within(item).getByRole("button", { name: /acknowledge/i }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/gives them no ownership, equity or other rights/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/note/i), { target: { value: "Great work" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /^acknowledge$/i }));
    await waitFor(() => expect(calls("review_contribution")).toEqual([{ _contribution_id: "c-pending", _decision: "acknowledge", _note: "Great work" }]));
    expect(toast.success).toHaveBeenCalledWith("Contribution acknowledged");
    expect(calls("get_idea_history")).toHaveLength(2);   // reloaded from the database
  });

  it("needs a reason to decline", async () => {
    renderPage("?tab=contributions");
    fireEvent.click(within(await screen.findByTestId("contribution-c-pending")).getByRole("button", { name: /decline/i }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /^decline$/i }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Say why you are declining the contribution");
    expect(calls("review_contribution")).toEqual([]);
    fireEvent.change(within(dialog).getByLabelText(/reason/i), { target: { value: "We did not use this API" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /^decline$/i }));
    await waitFor(() => expect(calls("review_contribution")[0]).toMatchObject({ _decision: "decline", _note: "We did not use this API" }));
  });

  it("records the founder's own contribution", async () => {
    renderPage("?tab=contributions");
    fireEvent.click(await screen.findByRole("button", { name: /record a contribution/i }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Your own contributions are recorded straight away/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: /record contribution/i }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Choose a category");

    fireEvent.click(within(dialog).getByRole("combobox", { name: /category/i }));
    fireEvent.click(await screen.findByRole("option", { name: "Marketing" }));
    fireEvent.change(within(dialog).getByLabelText(/title/i), { target: { value: "Clinic outreach email" } });
    fireEvent.change(within(dialog).getByLabelText(/what did you do/i), { target: { value: "Wrote the email that invites new clinics." } });
    fireEvent.change(within(dialog).getByLabelText(/date of the work/i), { target: { value: "2026-11-20" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /record contribution/i }));
    await waitFor(() => expect(calls("record_contribution")).toEqual([{
      _idea_id: IDEA, _category: "marketing", _title: "Clinic outreach email", _description: "Wrote the email that invites new clinics.",
      _contributed_on: "2026-11-20", _pitch_version: null, _milestone_id: null,
    }]));
    expect(toast.success).toHaveBeenCalledWith("Contribution recorded");
  });

  it("shows the database's reason when a change is refused", async () => {
    db.errors.review_contribution = { message: "This contribution has already been reviewed or withdrawn" };
    renderPage("?tab=contributions");
    fireEvent.click(within(await screen.findByTestId("contribution-c-pending")).getByRole("button", { name: /acknowledge/i }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /^acknowledge$/i }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("This contribution has already been reviewed or withdrawn"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();   // stays open
  });

  it("adds and completes milestones", async () => {
    renderPage("?tab=milestones");
    fireEvent.click(await screen.findByRole("button", { name: /add milestone or task/i }));
    let dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByLabelText("Task"));
    fireEvent.change(within(dialog).getByLabelText(/title/i), { target: { value: "Train two nurses" } });
    fireEvent.change(within(dialog).getByLabelText(/due date/i), { target: { value: "2026-12-31" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /^add$/i }));
    await waitFor(() => expect(calls("add_idea_milestone")).toEqual([{ _idea_id: IDEA, _kind: "task", _title: "Train two nurses", _description: null, _due_date: "2026-12-31" }]));

    const offline = screen.getByTestId("milestone-m-offline");
    fireEvent.click(within(offline).getByRole("button", { name: /mark completed/i }));
    dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/what was achieved/i), { target: { value: "Works with no signal" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /mark completed/i }));
    await waitFor(() => expect(calls("close_idea_milestone")).toEqual([{ _milestone_id: "m-offline", _outcome: "completed", _note: "Works with no signal" }]));
    // A completed one has no buttons and says who closed it.
    expect(within(screen.getByTestId("milestone-m-pilot")).queryByRole("button")).not.toBeInTheDocument();
    expect(within(screen.getByTestId("milestone-m-pilot")).getByText(/Completed by Fiza Founder/)).toBeInTheDocument();
  });
});

describe("Contribution history: a participant", () => {
  beforeEach(() => {
    db.history = partnerHistory();
    auth.user = { id: PARTNER };
  });

  it("sees their own terms, others' roles only, and no confidential pitch text", async () => {
    renderPage();
    await screen.findByText("Original creator");
    expect(screen.queryByText("Per-clinic subscription")).not.toBeInTheDocument();
    expect(screen.getAllByText(/Only people with approved pitch access/).length).toBeGreaterThan(0);
    const me = screen.getByTestId(`participant-${PARTNER}`);
    expect(within(me).getByText(/Parvez Partner \(you\)/)).toBeInTheDocument();
    expect(within(me).getByText("Code written for the project belongs to the project.")).toBeInTheDocument();
    expect(screen.getByText("Their equity, money and rights terms are visible only to them and the founder.")).toBeInTheDocument();
    expect(screen.queryByText("$25,000")).not.toBeInTheDocument();
    expect(screen.getByText("Provide the funds")).toBeInTheDocument();
  });

  it("can withdraw their own pending contribution but cannot review or manage milestones", async () => {
    renderPage("?tab=contributions");
    const mine = await screen.findByTestId("contribution-c-pending");
    expect(within(mine).queryByRole("button", { name: /acknowledge/i })).not.toBeInTheDocument();
    fireEvent.click(within(mine).getByRole("button", { name: /withdraw/i }));
    await waitFor(() => expect(calls("withdraw_contribution")).toEqual([{ _contribution_id: "c-pending" }]));
    expect(within(screen.getByTestId("contribution-c-ack")).queryByRole("button")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /record a contribution/i }));
    expect(await screen.findByText(/The founder will be asked to acknowledge it/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));

    tab(/milestones/i);
    expect(screen.queryByRole("button", { name: /add milestone/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /mark completed/i })).not.toBeInTheDocument();
  });
});

describe("Contribution history: no access", () => {
  it("explains that the history is private", async () => {
    db.historyError = { code: "PB001", message: "Only the founder and people with a signed agreement on this idea can see its history" };
    renderPage();
    expect(await screen.findByText("This history is private")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /try again/i })).not.toBeInTheDocument();
  });

  it("offers a retry when loading fails for another reason", async () => {
    db.historyError = { message: "Failed to fetch" };
    renderPage();
    expect(await screen.findByText("We could not load this history")).toBeInTheDocument();
    db.historyError = null;
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByText("Original creator")).toBeInTheDocument();
  });
});
