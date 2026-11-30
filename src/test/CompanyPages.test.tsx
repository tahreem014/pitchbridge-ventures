/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Microsite from "@/pages/app/Microsite";

const fake = vi.hoisted(() => ({ db: null as any }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakeSupabase } = await import("./fakeSupabase");
  fake.db = createFakeSupabase();
  return { supabase: fake.db.client };
});
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
// One stable object, like the real provider: a new object per render would re-trigger the page's data load forever.
const auth = vi.hoisted(() => ({ user: { id: "11111111-1111-4111-8111-111111111111", email: "me@example.com" }, role: "entrepreneur" }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: any) => <div>{children}</div> }));

const ME = auth.user.id;

const pageRow = (change: Record<string, unknown> = {}) => ({
  id: "page-1", user_id: ME, slug: "acme-labs", is_published: true, company_name: "Acme Labs", tagline: "Payments for chains",
  company_logo_url: null, company_description: "Card terminals.", company_industry: "Payments", company_stage: "startup",
  company_business_model: null, company_products: null, company_website: null, linkedin_url: null, founded_year: 2021, headquarters: "Lahore",
  founding_team: [], achievements: [], created_at: "2026-11-01T10:00:00Z",
  ...change,
});

const renderCompaniesTab = () => render(<MemoryRouter initialEntries={["/app/microsite?tab=companies"]}><Microsite /></MemoryRouter>);
const pages = () => fake.db.rowsOf("company_microsites");
// The personal page stays mounted (hidden) next to the company tab, so queries are scoped to the company form.
const editor = async () => within(await screen.findByRole("form", { name: /company page for/i }));
const save = async () => fireEvent.click((await editor()).getByRole("button", { name: /save changes/i }));

beforeEach(() => {
  fake.db.reset();
  toast.success.mockReset(); toast.error.mockReset(); toast.info.mockReset();
  fake.db.tables.profiles = [{ id: ME, full_name: "Tahreem Nisa", avatar_url: null, headline: "Founder", bio: null, company: null }];
  fake.db.tables.ideas = [
    { id: "i1", user_id: ME, title: "ShopPay for Chains", status: "published", visibility: "public", presenter_type: "company", updated_at: "2026-11-02" },
    { id: "i2", user_id: ME, title: "Clinic queue", status: "published", visibility: "private", presenter_type: "company", updated_at: "2026-11-01" },
    { id: "i3", user_id: ME, title: "Solo idea", status: "published", visibility: "public", presenter_type: "individual", updated_at: "2026-11-01" },
  ];
  fake.db.tables.idea_presenters = [
    { idea_id: "i1", company_name: "Acme Labs", company_description: "From the pitch." },
    { idea_id: "i2", company_name: "Nova Health", company_description: "Queues for clinics.", company_industry: "HealthTech", company_stage: "early_stage",
      founding_team: [{ name: "Rahul", role: "CEO", background: "" }] },
  ];
  fake.db.tables.company_microsites = [pageRow()];
});

describe("Microsite editor: company pages", () => {
  it("opens on the personal page by default, with a tab for company pages", async () => {
    render(<MemoryRouter><Microsite /></MemoryRouter>);
    expect(await screen.findByRole("tab", { name: /my page/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: /company pages/i })).toHaveAttribute("aria-selected", "false");
    expect(await screen.findByLabelText("Page address")).toBeInTheDocument();
  });

  it("lists every company: its page if it has one, and those still without a page", async () => {
    renderCompaniesTab();
    const list = await screen.findAllByRole("listitem");
    expect(list).toHaveLength(2);
    const acme = within(list[0]);
    expect(acme.getByText("Acme Labs")).toBeInTheDocument();
    expect(acme.getByText("Live")).toBeInTheDocument();
    expect(acme.getByText(/1 pitch · \/companies\/acme-labs/)).toBeInTheDocument();
    expect(acme.getByRole("link", { name: /view the page of acme labs/i })).toHaveAttribute("href", "/companies/acme-labs");
    const nova = within(list[1]);
    expect(nova.getByText("Nova Health")).toBeInTheDocument();
    expect(nova.getByText("No page yet")).toBeInTheDocument();
    expect(nova.getByRole("button", { name: /create a page of nova health/i })).toBeInTheDocument();
  });

  it("explains what to do when there are no company pitches yet", async () => {
    fake.db.tables.ideas = [];
    fake.db.tables.company_microsites = [];
    renderCompaniesTab();
    expect(await screen.findByText("No company pitches yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /pitch an idea/i })).toHaveAttribute("href", "/app/ideas/new");
  });

  it("creates a page from the company's pitch, hidden until published", async () => {
    renderCompaniesTab();
    fireEvent.click(await screen.findByRole("button", { name: /create a page of nova health/i }));

    const form = await editor();
    expect(form.getByLabelText("Page address")).toHaveValue("nova-health");
    const name = form.getByLabelText("Company name *");
    expect(name).toHaveValue("Nova Health");
    expect(name).toHaveAttribute("readonly");
    expect(form.getByLabelText("Company description")).toHaveValue("Queues for clinics.");
    expect(form.getByText("No page yet")).toBeInTheDocument();
    expect(form.getByRole("switch", { name: /publish this page/i })).not.toBeChecked();
    // the pitch behind it, and the reminder that only public pitches are shown
    expect(form.getByRole("link", { name: "Clinic queue" })).toHaveAttribute("href", "/app/ideas/i2");
    expect(form.getByText("Private")).toBeInTheDocument();

    fireEvent.change(form.getByLabelText("Tagline"), { target: { value: " Queues that respect your time " } });
    fireEvent.change(form.getByLabelText("Founded (year)"), { target: { value: "2022" } });
    await save();

    await waitFor(() => expect(pages()).toHaveLength(2));
    expect(pages()[1]).toMatchObject({
      user_id: ME, slug: "nova-health", is_published: false, company_name: "Nova Health", company_industry: "HealthTech",
      company_stage: "early_stage", founding_team: [{ name: "Rahul", role: "CEO", background: "" }],
      tagline: "Queues that respect your time", founded_year: 2022,
    });
    expect(toast.success).toHaveBeenCalledWith(expect.stringMatching(/hidden until you publish/i));
    expect(await form.findByText("Hidden")).toBeInTheDocument();
    expect(form.getByRole("link", { name: /preview/i })).toHaveAttribute("href", "/companies/nova-health");
  });

  it("edits an existing page and publishes it", async () => {
    fake.db.tables.company_microsites = [pageRow({ is_published: false })];
    renderCompaniesTab();
    fireEvent.click(await screen.findByRole("button", { name: /edit the page of acme labs/i }));
    const form = await editor();
    expect(form.getByLabelText("Tagline")).toHaveValue("Payments for chains");
    expect(form.getByLabelText("Based in")).toHaveValue("Lahore");

    fireEvent.change(form.getByLabelText("Company LinkedIn page"), { target: { value: "linkedin.com/company/acme" } });
    fireEvent.click(form.getByRole("switch", { name: /publish this page/i }));
    await save();

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Company page saved and live"));
    expect(pages()).toHaveLength(1);
    expect(pages()[0]).toMatchObject({ id: "page-1", slug: "acme-labs", is_published: true, linkedin_url: "https://linkedin.com/company/acme" });
    expect(form.getByText("Live")).toBeInTheDocument();

    // back to the list, which now shows the page as live
    fireEvent.click(form.getByRole("button", { name: /all company pages/i }));
    expect(within((await screen.findAllByRole("listitem"))[0]).getByText("Live")).toBeInTheDocument();
  });

  it("refuses an invalid founding year or LinkedIn link without saving", async () => {
    renderCompaniesTab();
    fireEvent.click(await screen.findByRole("button", { name: /edit the page of acme labs/i }));
    const form = await editor();
    fireEvent.change(form.getByLabelText("Founded (year)"), { target: { value: "1700" } });
    await save();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/founding year/)));

    fireEvent.change(form.getByLabelText("Founded (year)"), { target: { value: "2021" } });
    fireEvent.change(form.getByLabelText("Company LinkedIn page"), { target: { value: "https://example.com/acme" } });
    await save();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("The link must be a linkedin.com address."));
    expect(fake.db.calls.some((c: any) => c.table === "company_microsites" && c.kind !== "select")).toBe(false);
  });

  it("reports an address someone else already uses instead of changing it", async () => {
    fake.db.takenSlugs.add("acme");
    renderCompaniesTab();
    fireEvent.click(await screen.findByRole("button", { name: /edit the page of acme labs/i }));
    fireEvent.change((await editor()).getByLabelText("Page address"), { target: { value: "acme" } });
    await save();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("That page address is already taken. Please choose another."));
    expect(pages()[0].slug).toBe("acme-labs");
  });
});
