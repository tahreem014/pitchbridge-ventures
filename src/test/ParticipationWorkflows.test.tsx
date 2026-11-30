/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { SendProposalDialog } from "@/components/SendProposalDialog";
import Proposals from "@/pages/app/Proposals";
import { AgreementTermsForm } from "@/components/agreements/AgreementTermsForm";
import { ParticipationOverview } from "@/components/participation/ParticipationOverview";
import { coFounderAgreement, contractorAgreement, equityHolderAgreement, fullySignedAgreement, FOUNDER_ID } from "./agreementFixtures";

const ME = "11111111-1111-4111-8111-111111111111";
const ALI = "d0000000-0000-4000-8000-000000000021";
const SARA = "d0000000-0000-4000-8000-000000000022";

const db = vi.hoisted(() => ({
  rows: [] as any[],
  people: [] as any[],
  rpc: [] as [string, any][],
  insert: vi.fn(),
  agreements: [] as any[],
}));
const auth = vi.hoisted(() => ({ user: { id: "11111111-1111-4111-8111-111111111111" }, role: "entrepreneur" as string | null }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));

const chain = (result: unknown): any =>
  new Proxy({}, { get: (_t, prop: string) => (prop === "then" ? (resolve: any) => resolve(result) : () => chain(result)) });

vi.mock("@/integrations/supabase/client", () => {
  const channel: any = { on: () => channel, subscribe: () => channel };
  return {
    supabase: {
      from: (table: string) => ({
        select: () => chain({ data: table === "proposals" ? db.rows : db.people, error: null }),
        insert: (payload: any) => db.insert(payload),
      }),
      rpc: (name: string, args: any) => { db.rpc.push([name, args]); return chain({ error: null }); },
      channel: () => channel,
      removeChannel: () => {},
    },
  };
});
vi.mock("@/lib/agreements", async importOriginal => ({ ...(await importOriginal<any>()), fetchAgreements: () => Promise.resolve(db.agreements) }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: any) => <div>{children}</div> }));
vi.mock("sonner", () => ({ toast }));

const idea = { id: "idea-1", user_id: "founder-1", title: "ShelfSense", funding_target: 250000, equity_offered: 10 };
const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  db.rows = []; db.people = []; db.rpc = []; db.agreements = [];
  db.insert.mockReset(); db.insert.mockResolvedValue({ error: null });
  auth.role = "entrepreneur";
  toast.success.mockReset(); toast.error.mockReset();
});

describe("proposing to take part", () => {
  const open = () => render(<SendProposalDialog open onOpenChange={vi.fn()} idea={idea} investorId="investor-1" />);
  const send = () => fireEvent.click(screen.getByRole("button", { name: /send proposal/i }));

  it("offers the four ways to take part, investor first selected", () => {
    open();
    for (const name of [/^Co-founder/, /^Equity holder/, /^Investor/, /^Contractor/]) expect(screen.getByRole("radio", { name })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^Investor/ })).toBeChecked();
  });

  it("co-founder: sends the role and responsibilities, and no money", async () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: /^Co-founder/ }));
    expect(screen.queryByLabelText(/investment amount/i)).not.toBeInTheDocument();
    send();
    expect(await screen.findByText("Give the co-founder role a title, for example CTO")).toBeInTheDocument();
    expect(db.insert).not.toHaveBeenCalled();

    type("Role title", "CTO");
    type("Responsibilities", "Build the product and lead engineering");
    type(/^Vesting/, "4 years, 1-year cliff");
    type(/^Equity \(optional\)/, "15");
    send();
    await waitFor(() => expect(db.insert).toHaveBeenCalledTimes(1));
    expect(db.insert.mock.calls[0][0]).toEqual({
      idea_id: "idea-1", investor_id: "investor-1", entrepreneur_id: "founder-1", participation_type: "co_founder",
      amount: null, equity: 15, message: null,
      terms: { role_title: "CTO", responsibilities: "Build the product and lead engineering", vesting: "4 years, 1-year cliff" },
    });
  });

  it("equity holder: a percentage with no price", async () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: /^Equity holder/ }));
    type("Equity percentage", "5");
    type("Ownership rights", "Ordinary shares with voting rights");
    send();
    await waitFor(() => expect(db.insert).toHaveBeenCalled());
    expect(db.insert.mock.calls[0][0]).toMatchObject({ participation_type: "equity_holder", amount: null, equity: 5, terms: { ownership_rights: "Ordinary shares with voting rights" } });
  });

  it("contractor: services, deliverables, pay and who owns the work; never equity or investment", async () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: /^Contractor/ }));
    type("Services", "Design and build the Android app");
    type("Deliverables", "Figma files and the source code");
    type("Deadline or timeline", "6 weeks");
    type(/^Fee/, "4000");
    type("Compensation terms", "Half on start, half on delivery");
    fireEvent.click(screen.getByRole("radio", { name: "The contractor owns it; the startup gets a licence" }));
    send();
    await waitFor(() => expect(db.insert).toHaveBeenCalled());
    expect(db.insert.mock.calls[0][0]).toMatchObject({
      participation_type: "contractor", amount: null, equity: null,
      terms: { services: "Design and build the Android app", compensation_amount: 4000, ip_ownership: "licensed", timeline: "6 weeks" },
    });
  });

  it("investor: a loan with its rate and term", async () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Loan" }));
    type(/investment amount/i, "30000");
    type(/^Interest/, "8");
    type(/^Length/, "24");
    send();
    expect(await screen.findByText("Choose how the loan is repaid")).toBeInTheDocument();
    expect(db.insert).not.toHaveBeenCalled();
  });
});

const proposal = (id: string, over: Record<string, unknown>) => ({
  id, investor_id: ALI, entrepreneur_id: ME, participation_type: "investor", amount: 35000, equity: 7, terms: {}, message: null, status: "pending",
  counter_amount: null, counter_equity: null, counter_terms: null, counter_message: null, created_at: "2026-11-20T10:00:00.000Z",
  ideas: { id: "idea-1", title: "ShelfSense", category: "SaaS" }, agreements: null, ...over,
});
const person = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ id, full_name: name, avatar_url: null, headline: null, company: null, ...extra });
const renderProposals = () => render(<MemoryRouter><Proposals /></MemoryRouter>);

describe("the founder reviews participation requests", () => {
  beforeEach(() => {
    db.rows = [
      proposal("c1", { participation_type: "co_founder", amount: null, equity: 20, terms: { role_title: "CTO", responsibilities: "Build the product", time_commitment: "Full time" } }),
      proposal("k1", { investor_id: SARA, participation_type: "contractor", amount: null, equity: null, terms: { services: "Design the app", deliverables: "Figma files", timeline: "6 weeks", compensation_terms: "Fixed fee", compensation_amount: 4000, ip_ownership: "startup", vesting: undefined } }),
      proposal("i1", {}),
    ];
    db.people = [
      person(ALI, "Ali Raza", { bio: "Ten years building logistics software.", location: "Karachi", website: "https://ali.example" }),
      person(SARA, "Sara Khan"),
    ];
  });

  it("shows each request's type, its terms and the participant's profile", async () => {
    renderProposals();
    const cto = (await screen.findAllByText("CTO"))[0].closest(".glass-card") as HTMLElement;
    expect(within(cto).getByText("Co-founder", { selector: "[data-participation] *, [data-participation]" })).toBeInTheDocument();
    expect(within(cto).getByText("Co-founder with 20% equity")).toBeInTheDocument();
    expect(within(cto).getByText("Build the product")).toBeInTheDocument();
    expect(within(cto).getByTestId("participant-profile")).toHaveTextContent("Ten years building logistics software.");
    expect(within(cto).getByRole("link", { name: /ali\.example/ })).toHaveAttribute("href", "https://ali.example/");
    expect(screen.getByText("$4,000")).toBeInTheDocument();
    expect(screen.getByText("The startup owns the work")).toBeInTheDocument();
  });

  it("filters by participation type", async () => {
    renderProposals();
    await screen.findAllByText("CTO");
    fireEvent.click(screen.getByRole("tab", { name: /^Contractor/ }));
    expect(screen.queryByText("CTO")).not.toBeInTheDocument();
    expect(screen.getByText("Design the app")).toBeInTheDocument();
  });

  it("accepting a co-founder speaks of the agreement and ownership, not money", async () => {
    renderProposals();
    await screen.findAllByText("CTO");
    const cto = screen.getAllByText("CTO")[0].closest(".glass-card") as HTMLElement;
    fireEvent.click(within(cto).getByRole("button", { name: /^Accept$/ }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(/join ShelfSense as co-founder: CTO with 20% equity\. This starts the co-founder agreement/)).toBeInTheDocument();
    expect(within(dialog).getByText(/no equity or ownership is given, until you have both signed it/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/counts as raised/)).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Accept proposal" }));
    await waitFor(() => expect(db.rpc[0]).toEqual(["respond_to_proposal", { _proposal_id: "c1", _action: "accept" }]));
  });

  it("counters a contractor with changed terms, sending emptied fields too", async () => {
    renderProposals();
    await screen.findByText("Design the app");
    const card = screen.getByText("Design the app").closest(".glass-card") as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: /^Counter$/ }));
    const services = (await screen.findByLabelText("Services")) as HTMLTextAreaElement;
    await waitFor(() => expect(services.value).toBe("Design the app"));
    fireEvent.change(screen.getByLabelText(/^Fee/), { target: { value: "3500" } });
    fireEvent.change(screen.getByLabelText("Deadline or timeline"), { target: { value: "8 weeks" } });
    fireEvent.click(screen.getByRole("button", { name: "Send counter-proposal" }));
    await waitFor(() => expect(db.rpc).toHaveLength(1));
    expect(db.rpc[0][1]).toEqual({
      _proposal_id: "k1", _action: "counter",
      _terms: { services: "Design the app", deliverables: "Figma files", timeline: "8 weeks", compensation_terms: "Fixed fee", compensation_amount: 3500, ip_ownership: "startup" },
    });
  });
});

describe("the participant answers a counter-proposal", () => {
  beforeEach(() => {
    auth.role = "investor";
    db.rows = [proposal("c1", {
      investor_id: ME, entrepreneur_id: ALI, participation_type: "co_founder", amount: null, equity: 20, status: "countered",
      terms: { role_title: "CTO", responsibilities: "Build the product" },
      counter_equity: 10, counter_terms: { role_title: "CTO", responsibilities: "Build the product", vesting: "4 years" }, counter_message: "Let us start smaller",
    })];
    db.people = [person(ALI, "Ali Raza")];
  });

  it("shows the founder's counter terms and accepts them", async () => {
    renderProposals();
    expect(await screen.findByText("Counter-proposal: CTO with 10% equity")).toBeInTheDocument();
    expect(screen.getByText("4 years")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Accept counter-offer" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(/You will join ShelfSense as co-founder on Ali's terms: CTO with 10% equity/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Accept counter-proposal" }));
    await waitFor(() => expect(db.rpc[0]).toEqual(["respond_to_proposal", { _proposal_id: "c1", _action: "accept_counter" }]));
  });
});

describe("editing a role-based agreement", () => {
  it("a co-founder agreement has its own fields and no payment schedule", () => {
    render(<AgreementTermsForm agreement={coFounderAgreement()} onSave={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByText("Co-founder Agreement.")).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /Equity investment/ })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Co-founder role")).toHaveValue("CTO");
    expect(screen.getByLabelText("Co-founder's responsibilities")).toBeInTheDocument();
    expect(screen.queryByText("Payment schedule")).not.toBeInTheDocument();
  });

  it("a contractor agreement saves its changed compensation", () => {
    const onSave = vi.fn();
    render(<AgreementTermsForm agreement={contractorAgreement()} onSave={onSave} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/^Fee/), { target: { value: "4500" } });
    fireEvent.click(screen.getByRole("button", { name: "Save as a new version" }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ type: "contractor", compensationAmount: "4500" }));
  });

  it("an equity holder agreement without a price says so", () => {
    render(<AgreementTermsForm agreement={equityHolderAgreement()} onSave={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByText("No price is paid for this equity.")).toBeInTheDocument();
  });
});

describe("the dashboard's active participations", () => {
  it("counts and lists only fully signed participations", async () => {
    db.agreements = [
      fullySignedAgreement(),
      coFounderAgreement({ status: "executed", executedAt: "2026-11-26T10:00:00Z" }),
      contractorAgreement(), // still waiting for signatures
    ];
    render(<MemoryRouter><ParticipationOverview userId={FOUNDER_ID} /></MemoryRouter>);
    expect(await screen.findByText("Priya Nair is your co-founder · CTO, 10% equity")).toBeInTheDocument();
    expect(screen.getByTestId("participation-count-co_founder")).toHaveTextContent("1");
    expect(screen.getByTestId("participation-count-investor")).toHaveTextContent("1");
    expect(screen.getByTestId("participation-count-contractor")).toHaveTextContent("0");
    expect(screen.getByText(/1 agreement is still waiting for signatures and is not active yet/)).toBeInTheDocument();
  });

  it("explains that nothing is active before both sign", async () => {
    db.agreements = [contractorAgreement()];
    render(<MemoryRouter><ParticipationOverview userId={FOUNDER_ID} /></MemoryRouter>);
    expect(await screen.findByText(/A participation starts only when both of you have signed its agreement/)).toBeInTheDocument();
  });
});
