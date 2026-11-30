/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import IdeaForm from "@/pages/app/IdeaForm";

// Publishing a new pitch needs the complete entrepreneur profile & identity form (identity pending or verified).

const chain = (result: unknown): any =>
  new Proxy({}, { get: (_t, prop) => (prop === "then" ? (resolve: any) => resolve(result) : () => chain(result)) });
const db = vi.hoisted(() => ({ insertError: null as any, inserted: [] as any[], updated: [] as any[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => table === "ideas"
      ? {
        select: () => chain({ data: { title: "SkillSwap", tagline: "", description: "", category: "Consumer", stage: "prototype", funding_target: 60000,
          equity_offered: 10, cover_image_url: null, video_url: null, visibility: "public", status: "published", user_id: "11111111-1111-4111-8111-111111111111" }, error: null }),
        insert: (payload: any) => { db.inserted.push(payload); return chain(db.insertError ? { data: null, error: db.insertError } : { data: { id: "new-idea" }, error: null }); },
        update: (payload: any) => { db.updated.push(payload); return chain({ error: null }); },
      }
      : {
        select: () => chain({ data: table === "pitch_documents" ? [] : null, error: null }),
        upsert: () => chain({ error: null }),
        delete: () => chain({ error: null }),
      },
  },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "11111111-1111-4111-8111-111111111111" }, role: "entrepreneur" }) }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: any) => <div>{children}</div> }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const identity = vi.hoisted(() => ({ state: null as any }));
vi.mock("@/hooks/useIdentityVerification", async importOriginal => ({
  ...(await importOriginal<typeof import("@/hooks/useIdentityVerification")>()),
  useMyVerification: () => identity.state,
}));
const completion = vi.hoisted(() => ({ state: null as any, enabled: [] as boolean[] }));
vi.mock("@/hooks/useProfileCompletion", () => ({
  useProfileCompletion: (enabled = true) => { completion.enabled.push(enabled); return completion.state; },
}));

const base = { legalName: null, cnicLast4: null, submittedAt: null, reviewedAt: null, verifiedName: null, rejectionReason: null };
const withStatus = (status: string, extra: Record<string, unknown> = {}) =>
  ({ loading: false, error: null, reload: vi.fn(async () => {}), verification: { ...base, status, ...extra } });
const profile = (missing: string[], extra: Record<string, unknown> = {}) =>
  ({ loading: false, error: null, reload: vi.fn(async () => {}), completion: { complete: missing.length === 0, missing }, ...extra });

const Where = () => { const l = useLocation(); return <div>PROFILE PAGE {l.search}</div>; };
const renderAt = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/app/ideas/new" element={<IdeaForm />} />
      <Route path="/app/ideas/:id/edit" element={<IdeaForm />} />
      <Route path="/app/ideas" element={<div>MY IDEAS LIST</div>} />
      <Route path="/app/profile" element={<Where />} />
    </Routes>
  </MemoryRouter>,
);

beforeEach(() => {
  db.insertError = null; db.inserted = []; db.updated = [];
  completion.enabled = [];
  identity.state = withStatus("pending", { submittedAt: "2026-11-30T10:00:00Z" });
  completion.state = profile([]);
  toast.success.mockReset(); toast.error.mockReset();
});

describe("publishing a new pitch needs the complete profile and identity form", () => {
  it("replaces the new-pitch form with what is still missing", () => {
    identity.state = withStatus("not_submitted");
    completion.state = profile(["photo", "bio", "identity"]);
    renderAt("/app/ideas/new");
    expect(screen.getByRole("heading", { name: "Complete your profile to publish" })).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "Still needed" });
    expect(list).toHaveTextContent("A profile photo");
    expect(list).toHaveTextContent("A professional introduction (at least 50 characters)");
    expect(list).toHaveTextContent("Identity verification (CNIC)");
    expect(screen.getByRole("link", { name: /complete my profile/i })).toHaveAttribute("href", "/app/profile?section=personal&next=%2Fapp%2Fideas%2Fnew");
    expect(screen.queryByRole("button", { name: /publish pitch/i })).not.toBeInTheDocument();
  });

  it("sends someone whose only gap is the CNIC straight to the identity section", () => {
    identity.state = withStatus("not_submitted");
    completion.state = profile(["identity"]);
    renderAt("/app/ideas/new");
    expect(screen.getByRole("link", { name: /complete my profile/i })).toHaveAttribute("href", "/app/profile?section=identity&next=%2Fapp%2Fideas%2Fnew");
  });

  it("after a rejection, says so with the reviewer's reason", () => {
    identity.state = withStatus("rejected", { rejectionReason: "The selfie does not show the CNIC." });
    completion.state = profile(["identity"]);
    renderAt("/app/ideas/new");
    expect(screen.getByText(/The selfie does not show the CNIC\./)).toBeInTheDocument();
    expect(screen.getByText(/was not approved/)).toBeInTheDocument();
  });

  it("waits for the check before showing anything to fill in", () => {
    completion.state = { ...profile([]), loading: true };
    renderAt("/app/ideas/new");
    expect(screen.getByText(/Checking your profile and identity verification/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/title/i)).not.toBeInTheDocument();
  });

  it("lets a complete, pending entrepreneur publish, saying the badge comes after the review", async () => {
    renderAt("/app/ideas/new");
    expect(screen.getByText(/the Verified badge appears after a reviewer approves your CNIC/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: "ShopPay" } });
    fireEvent.click(screen.getByRole("button", { name: /publish pitch/i }));
    expect(await screen.findByText("MY IDEAS LIST")).toBeInTheDocument();
    expect(db.inserted).toHaveLength(1);
  });

  it("shows no reminder once complete and verified", () => {
    identity.state = withStatus("verified", { verifiedName: "Tahreem Nisa" });
    renderAt("/app/ideas/new");
    expect(screen.getByRole("button", { name: /publish pitch/i })).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("never blocks or even checks when editing a pitch that already exists", async () => {
    identity.state = withStatus("not_submitted");
    completion.state = profile(["photo", "identity"]);
    renderAt("/app/ideas/idea-1/edit");
    expect(await screen.findByRole("button", { name: /save changes/i })).toBeInTheDocument();
    expect(screen.queryByText("Complete your profile to publish")).not.toBeInTheDocument();
    expect(completion.enabled.every(e => e === false)).toBe(true);
  });

  it("when the check failed, shows the form and explains the database's refusal with a way to fix it", async () => {
    completion.state = { ...profile([]), error: "offline", completion: { complete: false, missing: [] } };
    db.insertError = { message: "PBID20: Complete your profile and identity form before publishing a pitch.", details: "missing: bio,skills" };
    renderAt("/app/ideas/new");
    expect(screen.getByText(/Your profile could not be checked just now/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/title/i), { target: { value: "ShopPay" } });
    fireEvent.click(screen.getByRole("button", { name: /publish pitch/i }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(
      "Complete your profile and identity form before publishing a pitch.", expect.objectContaining({ action: expect.anything() })));
    expect(completion.state.reload).toHaveBeenCalled();
    expect(identity.state.reload).toHaveBeenCalled();
    expect(screen.queryByText("MY IDEAS LIST")).not.toBeInTheDocument();

    const { action } = toast.error.mock.calls[0][1];
    expect(action.label).toBe("Complete profile");
    action.onClick();
    expect(await screen.findByText("PROFILE PAGE ?section=personal&next=%2Fapp%2Fideas%2Fnew")).toBeInTheDocument();
  });
});
