/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import Profile from "@/pages/app/Profile";

// The entrepreneur profile & identity form on /app/profile: four sections, saved into profiles and
// entrepreneur_microsites (the identity section has its own tests in Verification.test.tsx).

const ME = "11111111-1111-4111-8111-111111111111";

const db = vi.hoisted(() => ({
  profile: null as any,
  site: null as any,
  profileUpdates: [] as any[],
  siteInserts: [] as any[],
  siteUpdates: [] as any[],
  profileError: null as any,
  insertErrors: [] as any[],
  completion: { complete: false, missing: ["identity"] } as any,
  uploads: [] as string[],
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

const chain = (result: unknown): any =>
  new Proxy({}, { get: (_t, prop) => (prop === "then" ? (resolve: any) => resolve(result) : () => chain(result)) });

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      select: () => chain({ data: table === "profiles" ? db.profile : db.site, error: null }),
      update: (payload: any) => {
        if (table === "profiles") { db.profileUpdates.push(payload); return chain({ error: payload.avatar_url === undefined ? db.profileError : null }); }
        db.siteUpdates.push(payload);
        return chain({ error: null });
      },
      insert: async (payload: any) => { db.siteInserts.push(payload); return { error: db.insertErrors.shift() ?? null }; },
    }),
    rpc: async () => ({ data: db.completion, error: null }),
    storage: {
      from: () => ({
        upload: async (path: string) => { db.uploads.push(path); return { error: null }; },
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://x.supabase.co/storage/v1/object/public/avatars/${path}` } }),
        remove: async () => ({ error: null }),
      }),
    },
  },
}));
const auth = vi.hoisted(() => ({ user: { id: "11111111-1111-4111-8111-111111111111", email: "me@example.com" }, role: "entrepreneur" }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: any) => <div>{children}</div> }));
vi.mock("@/components/legal/PolicyAcceptanceCard", () => ({ PolicyAcceptanceCard: () => null }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/avatar", async importOriginal => ({
  ...(await importOriginal<typeof import("@/lib/avatar")>()),
  resizeToSquare: vi.fn(async () => new Blob(["resized"], { type: "image/webp" })),
}));

const identity = vi.hoisted(() => ({ verification: null as any }));
vi.mock("@/hooks/useIdentityVerification", async importOriginal => ({
  ...(await importOriginal<typeof import("@/hooks/useIdentityVerification")>()),
  useMyVerification: () => identity.verification,
}));
const base = { legalName: null, cnicLast4: null, submittedAt: null, reviewedAt: null, verifiedName: null, rejectionReason: null };
const status = (s: string, extra: Record<string, unknown> = {}) =>
  ({ loading: false, error: null, reload: async () => {}, verification: { ...base, status: s, ...extra } });

const BIO = "I build tools that help students in Pakistan find paid work while they study.";
const PHOTO = `https://x.supabase.co/storage/v1/object/public/avatars/${ME}/a.webp`;
const emptyProfile = { full_name: "Tahreem Nisa", headline: "", bio: "", company: "", website: "", location: "", avatar_url: null };
const fullProfile = { ...emptyProfile, bio: BIO, avatar_url: PHOTO };
const fullSite = {
  user_id: ME, slug: "tahreem", is_published: true, skills: ["Product strategy"],
  education: [{ school: "LUMS", degree: "BSc", field: "", start_year: "", end_year: "" }],
  experience: [{ role: "Founder", organization: "SkillSwap", start_year: "2024", end_year: "", description: "" }],
  achievements: [], company_role: null, company_industry: null, company_description: null, linkedin_url: null,
};

const renderAt = (path = "/app/profile") => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/app/profile" element={<Profile />} />
      <Route path="/app/ideas/new" element={<div>NEW PITCH FORM</div>} />
    </Routes>
  </MemoryRouter>,
);
const loaded = () => screen.findByRole("form", { name: "Entrepreneur profile" });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save profile" }));
const stillNeeded = () => screen.queryByRole("list", { name: "Still needed" });

beforeEach(() => {
  db.profile = { ...emptyProfile };
  db.site = null;
  db.profileUpdates = []; db.siteInserts = []; db.siteUpdates = []; db.uploads = [];
  db.profileError = null; db.insertErrors = [];
  db.completion = { complete: false, missing: ["identity"] };
  identity.verification = status("not_submitted");
  toast.success.mockReset(); toast.error.mockReset();
});

describe("entrepreneur profile & identity form", () => {
  it("is divided into four clear sections and lists what is still needed", async () => {
    renderAt();
    await loaded();
    for (const name of ["Personal information", "Professional background", "Contact & professional links", "Identity verification"]) {
      expect(screen.getByRole("region", { name })).toBeInTheDocument();
    }
    expect(screen.getByText("0 of 3 required sections complete")).toBeInTheDocument();
    const needed = stillNeeded()!;
    for (const item of ["A profile photo", "A professional introduction", "At least one skill", "Your education", "Your work experience", "Identity verification (CNIC)"]) {
      expect(needed).toHaveTextContent(item);
    }
    expect(needed).not.toHaveTextContent("Your full legal name");
    expect(within(screen.getByRole("region", { name: "Contact & professional links" })).getByText("Optional")).toBeInTheDocument();
  });

  it("shows the saved name in the identity section, and asks to save a changed name first", async () => {
    renderAt();
    await loaded();
    expect(screen.getByTestId("identity-legal-name")).toHaveTextContent("Tahreem Nisa");
    fireEvent.change(screen.getByLabelText(/full legal name/i), { target: { value: "Tahreem Nisa Khan" } });
    expect(screen.getByText("Save your profile first, so the name you submit is final.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /submit for verification/i })).toBeDisabled();
  });

  it("saves the personal details on the profile and creates the public microsite from the professional ones", async () => {
    renderAt();
    await loaded();
    fireEvent.change(screen.getByLabelText(/professional introduction/i), { target: { value: BIO } });
    fireEvent.change(screen.getByLabelText("Location"), { target: { value: " Lahore " } });
    fireEvent.change(screen.getByLabelText("Add a skill"), { target: { value: "Product strategy" } }); // typed, not added: still saved
    fireEvent.click(screen.getByRole("button", { name: /add education/i }));
    fireEvent.change(screen.getByLabelText("School or university"), { target: { value: "LUMS" } });
    fireEvent.click(screen.getByRole("button", { name: /add experience/i }));
    fireEvent.change(screen.getByLabelText("Role"), { target: { value: "Founder" } });
    fireEvent.change(screen.getByLabelText("Organization"), { target: { value: "SkillSwap" } });
    fireEvent.change(screen.getByLabelText("LinkedIn"), { target: { value: "linkedin.com/in/tahreem" } });
    save();

    await waitFor(() => expect(db.siteInserts).toHaveLength(1));
    expect(db.profileUpdates[0]).toEqual({ full_name: "Tahreem Nisa", headline: null, bio: BIO, company: null, website: null, location: "Lahore" });
    expect(db.siteInserts[0]).toEqual({
      user_id: ME, slug: "tahreem-nisa", is_published: true,
      skills: ["Product strategy"],
      education: [{ school: "LUMS", degree: "", field: "", start_year: "", end_year: "" }],
      experience: [{ role: "Founder", organization: "SkillSwap", start_year: "", end_year: "", description: "" }],
      achievements: [],
      linkedin_url: "https://linkedin.com/in/tahreem",
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Profile saved", expect.objectContaining({ description: expect.stringMatching(/a profile photo; identity verification/) })));
    expect(await screen.findByRole("link", { name: /view microsite/i })).toHaveAttribute("href", "/entrepreneurs/tahreem-nisa");
    expect(stillNeeded()).toHaveTextContent("A profile photo");
    expect(stillNeeded()).not.toHaveTextContent("At least one skill");
  });

  it("never writes CNIC or identity data to the public profile or microsite", async () => {
    db.profile = { ...fullProfile }; db.site = { ...fullSite };
    renderAt();
    await loaded();
    save();
    await waitFor(() => expect(db.siteUpdates).toHaveLength(1));
    const keys = [...Object.keys(db.profileUpdates[0]), ...Object.keys(db.siteUpdates[0])].join(",");
    expect(keys).not.toMatch(/cnic|legal|identity|front|back|selfie|verif/i);
  });

  it("updates an existing microsite without changing its address or publish setting", async () => {
    db.profile = { ...fullProfile }; db.site = { ...fullSite, is_published: false };
    renderAt();
    await loaded();
    expect(screen.getByText("Product strategy")).toBeInTheDocument();
    expect(screen.getByLabelText("School or university")).toHaveValue("LUMS");
    save();
    await waitFor(() => expect(db.siteUpdates).toHaveLength(1));
    expect(db.siteInserts).toHaveLength(0);
    expect(Object.keys(db.siteUpdates[0]).sort()).toEqual(["achievements", "education", "experience", "linkedin_url", "skills"]);
    expect(screen.getByRole("link", { name: /preview microsite/i })).toHaveAttribute("href", "/entrepreneurs/tahreem");
  });

  it("tries another address when the one made from the name is taken", async () => {
    db.insertErrors = [{ code: "23505", message: "duplicate key" }];
    renderAt();
    await loaded();
    save();
    await waitFor(() => expect(db.siteInserts).toHaveLength(2));
    expect(db.siteInserts[0].slug).toBe("tahreem-nisa");
    expect(db.siteInserts[1].slug).toMatch(/^tahreem-nisa-[a-z0-9]{4}$/);
  });

  it("refuses half-filled entries and names that are not legal names, saving nothing", async () => {
    renderAt();
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: /add education/i }));
    fireEvent.change(screen.getByLabelText("Degree"), { target: { value: "BSc" } });
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Each education entry needs a school or university."));
    fireEvent.change(screen.getByLabelText("School or university"), { target: { value: "LUMS" } });
    fireEvent.change(screen.getByLabelText(/full legal name/i), { target: { value: "Tahreem 2" } });
    save();
    await waitFor(() => expect(toast.error).toHaveBeenLastCalledWith(expect.stringMatching(/letters/)));
    expect(db.profileUpdates).toHaveLength(0);
    expect(db.siteInserts).toHaveLength(0);
  });

  it("locks the name while the identity is pending, and leaves it out when saving", async () => {
    identity.verification = status("pending", { legalName: "Tahreem Nisa", cnicLast4: "5671", submittedAt: "2026-11-30T10:00:00Z" });
    db.profile = { ...fullProfile }; db.site = { ...fullSite };
    renderAt();
    await loaded();
    const name = screen.getByLabelText(/full legal name/i);
    expect(name).toHaveAttribute("readonly");
    expect(screen.getByText(/Locked while your identity verification is pending or verified/)).toBeInTheDocument();
    save();
    await waitFor(() => expect(db.profileUpdates).toHaveLength(1));
    expect(db.profileUpdates[0]).not.toHaveProperty("full_name");
  });

  it("shows the database's refusal to change a locked name", async () => {
    db.profileError = { message: "PBID30: Your name is locked while your identity verification is pending or verified, because it must match your CNIC." };
    renderAt();
    await loaded();
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Your name is locked while your identity verification is pending or verified, because it must match your CNIC."));
    expect(db.siteInserts).toHaveLength(0);
  });

  it("says when everything is complete, and returns to the new pitch it came from", async () => {
    identity.verification = status("pending", { legalName: "Tahreem Nisa", cnicLast4: "5671", submittedAt: "2026-11-30T10:00:00Z" });
    db.profile = { ...fullProfile }; db.site = { ...fullSite };
    db.completion = { complete: true, missing: [] };
    renderAt("/app/profile?next=/app/ideas/new");
    await loaded();
    expect(screen.getByText("3 of 3 required sections complete")).toBeInTheDocument();
    expect(screen.getByText(/Your profile and identity form is complete/)).toBeInTheDocument();
    expect(stillNeeded()).toBeNull();
    save();
    expect(await screen.findByText("NEW PITCH FORM")).toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith("Your profile is complete. You can publish your pitch now.");
  });

  it("uploads a profile photo straight away and counts it", async () => {
    renderAt();
    await loaded();
    fireEvent.change(screen.getByLabelText("Upload profile photo"), { target: { files: [new File(["x"], "me.png", { type: "image/png" })] } });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Profile photo updated"));
    expect(db.uploads[0]).toMatch(new RegExp(`^${ME}/\\d+\\.webp$`));
    expect(db.profileUpdates).toEqual([{ avatar_url: expect.stringContaining(db.uploads[0]) }]);
    expect(stillNeeded()).not.toHaveTextContent("A profile photo");
  });
});
