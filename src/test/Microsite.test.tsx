/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Microsite from "@/pages/app/Microsite";

const ME = "11111111-1111-4111-8111-111111111111";

const db = vi.hoisted(() => ({
  site: null as any,
  profile: null as any,
  upserts: [] as any[],
  upsertOptions: [] as any[],
  upsertErrors: [] as any[],
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

const chain = (result: unknown): any =>
  new Proxy({}, { get: (_t, prop) => (prop === "then" ? (resolve: any) => resolve(result) : () => chain(result)) });

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      select: () => chain({ data: table === "profiles" ? db.profile : db.site }),
      upsert: async (payload: any, options: any) => {
        db.upserts.push(payload);
        db.upsertOptions.push(options);
        return { error: db.upsertErrors.shift() ?? null };
      },
    }),
  },
}));
// One stable object, like the real provider: a new object per render would re-trigger the page's data load forever.
const auth = vi.hoisted(() => ({ user: { id: "11111111-1111-4111-8111-111111111111", email: "me@example.com" }, role: "entrepreneur" }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: any) => <div>{children}</div> }));
vi.mock("sonner", () => ({ toast }));

const profile = { full_name: "Tahreem Nisa", avatar_url: null, headline: "Founder", bio: "Hello", company: "Acme" };
const savedSite = {
  user_id: ME, slug: "tahreem", is_published: true, skills: ["Sales"], experience: [], education: [], achievements: [],
  company_role: "CEO", company_industry: null, company_description: null, linkedin_url: null,
};

const renderPage = () => render(<MemoryRouter><Microsite /></MemoryRouter>);
const slugInput = () => screen.getByLabelText("Page address") as HTMLInputElement;
const save = () => fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

beforeEach(() => {
  db.site = null;
  db.profile = { ...profile };
  db.upserts = [];
  db.upsertOptions = [];
  db.upsertErrors = [];
  toast.success.mockReset();
  toast.error.mockReset();
});

describe("Microsite editor", () => {
  it("suggests an address from the profile name for a new microsite, hidden until published", async () => {
    renderPage();
    await waitFor(() => expect(slugInput().value).toBe("tahreem-nisa"));
    expect(screen.getByText("Not saved yet")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: /publish my page/i })).not.toBeChecked();
    // no link to open until something is saved
    expect(screen.queryByRole("link", { name: /preview|view page/i })).not.toBeInTheDocument();
  });

  it("creates the microsite for the signed-in user as a draft", async () => {
    renderPage();
    await waitFor(() => expect(slugInput().value).toBe("tahreem-nisa"));
    save();
    await waitFor(() => expect(db.upserts).toHaveLength(1));
    expect(db.upserts[0]).toMatchObject({ user_id: ME, slug: "tahreem-nisa", is_published: false });
    expect(db.upsertOptions[0]).toEqual({ onConflict: "user_id" });
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(toast.success.mock.calls[0][0]).toMatch(/hidden until you publish/i);
    expect(await screen.findByText("Hidden")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /preview/i })).toHaveAttribute("href", "/entrepreneurs/tahreem-nisa");
  });

  it("loads an existing microsite and shows it as live", async () => {
    db.site = { ...savedSite };
    renderPage();
    await waitFor(() => expect(slugInput().value).toBe("tahreem"));
    expect(screen.getByText("Live")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: /publish my page/i })).toBeChecked();
    expect(screen.getByText("Sales")).toBeInTheDocument();
    expect(screen.getByLabelText("Your role")).toHaveValue("CEO");
    expect(screen.getByRole("link", { name: /view page/i })).toHaveAttribute("href", "/entrepreneurs/tahreem");
  });

  it("publishes when the switch is turned on", async () => {
    renderPage();
    await waitFor(() => expect(slugInput().value).toBe("tahreem-nisa"));
    fireEvent.click(screen.getByRole("switch", { name: /publish my page/i }));
    save();
    await waitFor(() => expect(db.upserts).toHaveLength(1));
    expect(db.upserts[0].is_published).toBe(true);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Microsite saved and live"));
    expect(await screen.findByText("Live")).toBeInTheDocument();
  });

  it("blocks an invalid page address without saving", async () => {
    renderPage();
    await waitFor(() => expect(slugInput().value).toBe("tahreem-nisa"));
    fireEvent.change(slugInput(), { target: { value: "x" } });
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error.mock.calls[0][0]).toMatch(/at least 3 characters/);
    expect(db.upserts).toHaveLength(0);
  });

  it("retries with a different address when a generated one is already taken", async () => {
    db.upsertErrors = [{ code: "23505", message: "duplicate key" }];
    renderPage();
    await waitFor(() => expect(slugInput().value).toBe("tahreem-nisa"));
    save();
    await waitFor(() => expect(db.upserts).toHaveLength(2));
    expect(db.upserts[0].slug).toBe("tahreem-nisa");
    expect(db.upserts[1].slug).toMatch(/^tahreem-nisa-[a-z0-9]{4}$/);
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    await waitFor(() => expect(slugInput().value).toBe(db.upserts[1].slug));
  });

  it("does not rename an address the user typed when it is taken", async () => {
    db.upsertErrors = [{ code: "23505", message: "duplicate key" }];
    renderPage();
    await waitFor(() => expect(slugInput().value).toBe("tahreem-nisa"));
    fireEvent.change(slugInput(), { target: { value: "taken-name" } });
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("That page address is already taken. Please choose another."));
    expect(db.upserts).toHaveLength(1);
    expect(toast.success).not.toHaveBeenCalled();
    expect(slugInput().value).toBe("taken-name");
  });

  it("shows other database errors to the user", async () => {
    db.upsertErrors = [{ code: "42501", message: "new row violates row-level security policy" }];
    renderPage();
    await waitFor(() => expect(slugInput().value).toBe("tahreem-nisa"));
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("new row violates row-level security policy"));
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByText("Not saved yet")).toBeInTheDocument();
  });

  it("shows the professional details from the profile without letting them be edited here", async () => {
    db.site = { ...savedSite, education: [{ school: "LUMS" }], experience: [{ role: "Founder", organization: "Acme" }] };
    renderPage();
    await waitFor(() => expect(slugInput().value).toBe("tahreem"));
    const details = screen.getByLabelText("Professional details from your profile");
    expect(details).toHaveTextContent("Skills1");
    expect(details).toHaveTextContent("Education1");
    expect(details).toHaveTextContent("Work experience1");
    expect(details).toHaveTextContent("AchievementsNone yet");
    expect(screen.queryByLabelText("Add a skill")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("LinkedIn")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /edit skills, education and experience/i })).toHaveAttribute("href", "/app/profile?section=professional");
  });

  it("never sends private or profile data, only the page settings and company details it edits", async () => {
    db.site = { ...savedSite };
    renderPage();
    await waitFor(() => expect(slugInput().value).toBe("tahreem"));
    save();
    await waitFor(() => expect(db.upserts).toHaveLength(1));
    // Skills, education, experience, achievements and LinkedIn belong to the profile form; leaving them out keeps them.
    expect(Object.keys(db.upserts[0]).sort()).toEqual([
      "company_description", "company_industry", "company_role", "is_published", "slug", "user_id",
    ]);
  });

  it("points to the profile for the name, photo and bio", async () => {
    renderPage();
    await waitFor(() => expect(slugInput().value).toBe("tahreem-nisa"));
    expect(screen.getByRole("link", { name: /edit profile/i })).toHaveAttribute("href", "/app/profile");
  });
});
