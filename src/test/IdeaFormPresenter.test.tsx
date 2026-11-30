/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import IdeaForm from "@/pages/app/IdeaForm";

const db = vi.hoisted(() => ({
  idea: null as any,
  presenter: null as any,
  profile: null as any,
  site: null as any,
  companyIdeas: [] as any[],
  presenterError: null as any,
  inserted: [] as any[],
  updated: [] as { payload: any; filters: any[][] }[],
  presenterUpserts: [] as any[],
  // The founder's company pages, and every write to them.
  companyPages: [] as any[],
  companyPageWrites: [] as { kind: string; payload: any; filters?: any[][] }[],
}));
const auth = vi.hoisted(() => ({ user: { id: "11111111-1111-4111-8111-111111111111" } }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));

// A fake query: remembers its filters, and answers when awaited with whatever respond() returns.
const query = (respond: (filters: any[][], methods: string[]) => unknown): any => {
  const filters: any[][] = [];
  const methods: string[] = [];
  const q: any = new Proxy({}, {
    get: (_t, prop) => {
      if (prop === "then") return (resolve: any) => resolve(respond(filters, methods));
      return (...args: any[]) => { methods.push(String(prop)); if (prop === "eq" || prop === "in") filters.push([prop, ...args]); return q; };
    },
  });
  return q;
};

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      if (table === "ideas") return {
        // "id, title" is the editor's list of the founder's other company pitches; "*" loads the idea being edited.
        select: (cols: string) => query(() => ({ data: cols === "id, title" ? db.companyIdeas : db.idea, error: null })),
        insert: (payload: any) => { db.inserted.push(payload); return query(() => ({ data: { id: "new-idea" }, error: null })); },
        update: (payload: any) => {
          const entry = { payload, filters: [] as any[][] };
          db.updated.push(entry);
          return query(filters => { entry.filters = filters; return { error: null }; });
        },
      };
      if (table === "idea_presenters") return {
        select: () => query((_f, methods) => ({ data: methods.includes("in") ? [] : db.presenter, error: null })),
        upsert: (payload: any) => { db.presenterUpserts.push(payload); return query(() => ({ error: db.presenterError })); },
      };
      if (table === "company_microsites") return {
        select: () => query(() => ({ data: db.companyPages, error: null })),
        insert: (payload: any) => {
          db.companyPageWrites.push({ kind: "insert", payload });
          return query(() => ({ data: { id: "page-new", slug: payload.slug }, error: null }));
        },
        update: (payload: any) => {
          const entry = { kind: "update", payload, filters: [] as any[][] };
          db.companyPageWrites.push(entry);
          return query(filters => { entry.filters = filters; return { data: { id: "page-1", slug: payload.slug }, error: null }; });
        },
      };
      if (table === "profiles") return { select: () => query(() => ({ data: db.profile, error: null })) };
      if (table === "entrepreneur_microsites") return { select: () => query(() => ({ data: db.site, error: null })) };
      return {
        select: () => query(() => ({ data: table === "pitch_documents" ? [] : null, error: null })),
        upsert: () => query(() => ({ error: null })),
        delete: () => query(() => ({ error: null })),
      };
    },
  },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
// The profile & identity gate is covered by IdeaFormIdentity.test.tsx; here the founder's profile is complete.
vi.mock("@/hooks/useProfileCompletion", () => ({
  useProfileCompletion: () => ({ loading: false, error: null, completion: { complete: true, missing: [] }, reload: async () => {} }),
}));
// The identity-verification gate is covered by IdeaFormIdentity.test.tsx; here the founder's identity is verified.
vi.mock("@/hooks/useIdentityVerification", async importOriginal => ({
  ...(await importOriginal<typeof import("@/hooks/useIdentityVerification")>()),
  useMyVerification: () => ({ loading: false, error: null, reload: async () => {}, verification: {
    status: "verified", legalName: "Tahreem Nisa", cnicLast4: "5671", submittedAt: "2026-11-30T10:00:00Z", reviewedAt: "2026-11-30T12:00:00Z",
    verifiedName: "Tahreem Nisa", rejectionReason: null } }),
}));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: any) => <div>{children}</div> }));
vi.mock("sonner", () => ({ toast }));

const storedIdea = {
  id: "abc", title: "SkillSwap", tagline: "", description: "", category: "Consumer", stage: "prototype", funding_target: 60000,
  equity_offered: 10, cover_image_url: null, video_url: null, visibility: "public", presenter_type: "individual",
};

const renderAt = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/app/ideas/new" element={<IdeaForm />} />
      <Route path="/app/ideas/:id/edit" element={<IdeaForm />} />
      <Route path="/app/ideas" element={<div>MY IDEAS LIST</div>} />
    </Routes>
  </MemoryRouter>,
);

const save = () => fireEvent.click(screen.getByRole("button", { name: /publish pitch|save changes/i }));
const typeTitle = () => fireEvent.change(screen.getByLabelText("Title *"), { target: { value: "My new venture" } });
const radio = (name: RegExp) => screen.getByRole("radio", { name });

beforeEach(() => {
  db.idea = null; db.presenter = null; db.profile = null; db.site = null; db.companyIdeas = []; db.presenterError = null;
  db.inserted = []; db.updated = []; db.presenterUpserts = []; db.companyPages = []; db.companyPageWrites = [];
  toast.success.mockReset(); toast.error.mockReset(); toast.info.mockReset();
});

describe("idea form: who presents the idea", () => {
  it("offers both presentation types, with individual chosen by default", () => {
    renderAt("/app/ideas/new");
    expect(radio(/^Individual entrepreneur/)).toBeChecked();
    expect(radio(/^Company/)).not.toBeChecked();
    expect(screen.getByRole("heading", { name: "About you" })).toBeInTheDocument();
    expect(screen.getByLabelText("Professional introduction")).toBeInTheDocument();
    expect(screen.queryByLabelText("Company name *")).not.toBeInTheDocument();
  });

  it("starts a new individual pitch from the profile and microsite", async () => {
    db.profile = { full_name: "Tahreem Nisa", avatar_url: null, headline: "Founder", bio: "I build payment tools." };
    db.site = { skills: ["Sales"], experience: [{ role: "CEO", organization: "Acme", start_year: "2021", end_year: "", description: "" }], education: [], achievements: [] };
    renderAt("/app/ideas/new");
    await waitFor(() => expect(screen.getByLabelText("Professional introduction")).toHaveValue("I build payment tools."));
    expect(screen.getByText("Tahreem Nisa")).toBeInTheDocument();
    expect(screen.getByText("Sales")).toBeInTheDocument();
    expect(screen.getByLabelText("Organization")).toHaveValue("Acme");
  });

  it("saves an individual pitch with no company details", async () => {
    db.profile = { full_name: "Tahreem Nisa", bio: "I build payment tools." };
    renderAt("/app/ideas/new");
    await waitFor(() => expect(screen.getByLabelText("Professional introduction")).toHaveValue("I build payment tools."));
    typeTitle();
    fireEvent.change(screen.getByLabelText("Add a skill"), { target: { value: "Fundraising" } }); // typed, never added
    save();

    expect(await screen.findByText("MY IDEAS LIST")).toBeInTheDocument();
    expect(db.inserted[0].presenter_type).toBe("individual");
    expect(db.presenterUpserts).toHaveLength(1);
    expect(db.presenterUpserts[0]).toMatchObject({
      idea_id: "new-idea", intro: "I build payment tools.", skills: ["Fundraising"], company_name: null, founding_team: [],
    });
  });

  it("switches to the company form and requires the company's name", async () => {
    renderAt("/app/ideas/new");
    fireEvent.click(radio(/^Company/));
    expect(radio(/^Company/)).toBeChecked();
    expect(screen.getByRole("heading", { name: "About the company" })).toBeInTheDocument();
    for (const label of ["Company name *", "Industry", "Company stage", "Company website (optional)", "Company description", "Business model (public summary)", "Products or services"]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
    expect(screen.queryByLabelText("Professional introduction")).not.toBeInTheDocument();

    typeTitle();
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Enter the company's name."));
    expect(db.inserted).toEqual([]);
    expect(db.presenterUpserts).toEqual([]);
  });

  it("saves a company pitch with its details and founding team, and drops the individual ones", async () => {
    db.profile = { full_name: "Tahreem Nisa", bio: "I build payment tools." };
    renderAt("/app/ideas/new");
    await waitFor(() => expect(screen.getByLabelText("Professional introduction")).toHaveValue("I build payment tools."));
    fireEvent.click(radio(/^Company/));
    typeTitle();
    fireEvent.change(screen.getByLabelText("Company name *"), { target: { value: " Acme Labs " } });
    fireEvent.change(screen.getByLabelText("Industry"), { target: { value: "FinTech" } });
    fireEvent.change(screen.getByLabelText("Company website (optional)"), { target: { value: "acme.example" } });
    fireEvent.change(screen.getByLabelText("Products or services"), { target: { value: "A point-of-sale app" } });
    fireEvent.click(screen.getByRole("button", { name: /add team member/i }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Sara Khan" } });
    fireEvent.change(screen.getByLabelText("Role"), { target: { value: "CTO" } });
    save();

    expect(await screen.findByText("MY IDEAS LIST")).toBeInTheDocument();
    expect(db.inserted[0].presenter_type).toBe("company");
    expect(db.presenterUpserts[0]).toMatchObject({
      idea_id: "new-idea", intro: null, skills: [], experience: [], education: [],
      company_name: "Acme Labs", company_industry: "FinTech", company_website: "https://acme.example/",
      company_products: "A point-of-sale app", founding_team: [{ name: "Sara Khan", role: "CTO", background: "" }],
    });
  });

  it("refuses a company website that is not a web address", async () => {
    renderAt("/app/ideas/new");
    fireEvent.click(radio(/^Company/));
    typeTitle();
    fireEvent.change(screen.getByLabelText("Company name *"), { target: { value: "Acme" } });
    fireEvent.change(screen.getByLabelText("Company website (optional)"), { target: { value: "javascript:alert(1)" } });
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/valid company website/)));
    expect(db.inserted).toEqual([]);
  });

  it("loads an existing company pitch for editing, without filling it from the profile", async () => {
    db.idea = { ...storedIdea, presenter_type: "company" };
    db.presenter = { idea_id: "abc", company_name: "Acme Labs", company_industry: "FinTech", founding_team: [{ name: "Sara", role: "CEO" }], intro: null };
    db.profile = { full_name: "Tahreem Nisa", bio: "Should not be copied in." };
    renderAt("/app/ideas/abc/edit");
    await waitFor(() => expect(radio(/^Company/)).toBeChecked());
    await waitFor(() => expect(screen.getByLabelText("Company name *")).toHaveValue("Acme Labs"));
    expect(screen.getByLabelText("Name")).toHaveValue("Sara");

    save();
    expect(await screen.findByText("MY IDEAS LIST")).toBeInTheDocument();
    expect(db.updated[0].payload.presenter_type).toBe("company");
    expect(db.presenterUpserts[0]).toMatchObject({ idea_id: "abc", company_name: "Acme Labs", intro: null });
  });

  it("does not fill an existing individual pitch from the profile", async () => {
    db.idea = storedIdea;
    db.profile = { full_name: "Tahreem Nisa", bio: "Should not be copied in." };
    renderAt("/app/ideas/abc/edit");
    await waitFor(() => expect(screen.getByLabelText("Title *")).toHaveValue("SkillSwap"));
    await screen.findByText("Tahreem Nisa");
    expect(screen.getByLabelText("Professional introduction")).toHaveValue("");
  });

  it("keeps the form open when the presenter details fail, and a retry updates the same idea", async () => {
    db.presenterError = { message: "permission denied" };
    renderAt("/app/ideas/new");
    typeTitle();
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("The idea was saved, but the presenter details were not: permission denied"));
    expect(screen.queryByText("MY IDEAS LIST")).not.toBeInTheDocument();

    db.presenterError = null;
    save();
    expect(await screen.findByText("MY IDEAS LIST")).toBeInTheDocument();
    expect(db.inserted).toHaveLength(1); // not created twice
    expect(db.updated).toHaveLength(1);
    expect(db.updated[0].filters).toEqual([["eq", "id", "new-idea"]]);
    expect(db.presenterUpserts).toHaveLength(2);
  });

  describe("the company's own page", () => {
    const ME = auth.user.id;
    const editCompanyPitch = (change: Record<string, unknown> = {}) => {
      db.idea = { ...storedIdea, user_id: ME, status: "published", presenter_type: "company", ...change };
      db.presenter = { idea_id: "abc", company_name: "Acme Labs", company_industry: "FinTech", company_description: "Payments for shops." };
      renderAt("/app/ideas/abc/edit");
    };

    it("is created, live, when a public company pitch is published", async () => {
      renderAt("/app/ideas/new");
      fireEvent.click(radio(/^Company/));
      typeTitle();
      fireEvent.change(screen.getByLabelText("Company name *"), { target: { value: " Acme Labs " } });
      fireEvent.change(screen.getByLabelText("Industry"), { target: { value: "FinTech" } });
      save();

      expect(await screen.findByText("MY IDEAS LIST")).toBeInTheDocument();
      expect(db.companyPageWrites).toHaveLength(1);
      expect(db.companyPageWrites[0]).toMatchObject({
        kind: "insert",
        payload: { user_id: ME, slug: "acme-labs", is_published: true, company_name: "Acme Labs", company_industry: "FinTech", tagline: null },
      });
      expect(db.companyPageWrites[0].payload).not.toHaveProperty("intro");
      expect(toast.success).toHaveBeenCalledWith("Pitch published");
      expect(toast.success).toHaveBeenCalledWith("Acme Labs now has its own company page", { description: "It is live at /companies/acme-labs." });
    });

    it("is created hidden for a private company pitch", async () => {
      editCompanyPitch({ visibility: "private" });
      await waitFor(() => expect(screen.getByLabelText("Company name *")).toHaveValue("Acme Labs"));
      save();
      expect(await screen.findByText("MY IDEAS LIST")).toBeInTheDocument();
      expect(db.companyPageWrites[0]).toMatchObject({ kind: "insert", payload: { slug: "acme-labs", is_published: false } });
      expect(toast.success).toHaveBeenCalledWith("Acme Labs now has its own company page", {
        description: expect.stringMatching(/hidden until you publish it/),
      });
    });

    it("is brought up to date instead of being created twice", async () => {
      db.companyPages = [{
        id: "page-1", user_id: ME, slug: "acme", is_published: true, company_name: "acme labs", tagline: "Our tagline",
        company_description: "Old text", company_business_model: "Kept as it is", founding_team: [], achievements: [],
      }];
      editCompanyPitch();
      await waitFor(() => expect(screen.getByLabelText("Company name *")).toHaveValue("Acme Labs"));
      save();
      expect(await screen.findByText("MY IDEAS LIST")).toBeInTheDocument();
      expect(db.companyPageWrites).toHaveLength(1);
      expect(db.companyPageWrites[0]).toMatchObject({
        kind: "update", filters: [["eq", "id", "page-1"]],
        payload: {
          slug: "acme", is_published: true, company_name: "Acme Labs", company_description: "Payments for shops.",
          company_business_model: "Kept as it is", tagline: "Our tagline",
        },
      });
      expect(toast.success).toHaveBeenCalledTimes(1);
      expect(toast.success).toHaveBeenCalledWith("Updated");
    });

    it("is never created for someone else's pitch (an admin editing it)", async () => {
      editCompanyPitch({ user_id: "99999999-9999-4999-8999-999999999999" });
      await waitFor(() => expect(screen.getByLabelText("Company name *")).toHaveValue("Acme Labs"));
      save();
      expect(await screen.findByText("MY IDEAS LIST")).toBeInTheDocument();
      expect(db.companyPageWrites).toEqual([]);
    });

    it("is not touched by an individual pitch", async () => {
      renderAt("/app/ideas/new");
      typeTitle();
      save();
      expect(await screen.findByText("MY IDEAS LIST")).toBeInTheDocument();
      expect(db.companyPageWrites).toEqual([]);
    });
  });
});
