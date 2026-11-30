/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import IdeaForm from "@/pages/app/IdeaForm";

// The optional "What changed?" note a founder adds when saving an edit, kept with the new version in the history.
const ME = "11111111-1111-4111-8111-111111111111";
const db = vi.hoisted(() => ({ idea: null as any, latest: 4 as number | null, noted: 5 as number | null, noteError: null as any, rpc: [] as [string, any][], updates: 0 }));
const auth = vi.hoisted(() => ({ user: { id: "11111111-1111-4111-8111-111111111111" } }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));

const chain = (result: unknown): any =>
  new Proxy({}, { get: (_t, prop) => (prop === "then" ? (resolve: any) => resolve(result) : () => chain(result)) });

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => table === "ideas"
      ? { select: () => chain({ data: db.idea, error: null }), update: () => { db.updates++; return chain({ error: null }); } }
      : table === "pitch_versions"
      ? { select: () => chain({ data: db.latest == null ? null : { version: db.latest }, error: null }) }
      : table === "idea_presenters"
      ? { select: () => chain({ data: null, error: null }), upsert: () => chain({ error: null }) }
      : { select: () => chain({ data: table === "pitch_documents" ? [] : null, error: null }), upsert: () => chain({ error: null }), delete: () => chain({ error: null }) },
    rpc: (name: string, args: any) => { db.rpc.push([name, args]); return Promise.resolve({ data: db.noted, error: db.noteError }); },
  },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: any) => <div>{children}</div> }));
vi.mock("sonner", () => ({ toast }));

const stored = (owner: string) => ({
  title: "SkillSwap", tagline: "", description: "", category: "Consumer", stage: "prototype", funding_target: 60000, equity_offered: 10,
  cover_image_url: null, video_url: null, visibility: "public", status: "published", user_id: owner,
});
const renderEdit = () => render(
  <MemoryRouter initialEntries={["/app/ideas/idea-1/edit"]}>
    <Routes>
      <Route path="/app/ideas/:id/edit" element={<IdeaForm />} />
      <Route path="/app/ideas" element={<div>MY IDEAS LIST</div>} />
    </Routes>
  </MemoryRouter>,
);
const save = () => fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

beforeEach(() => {
  db.idea = stored(ME); db.latest = 4; db.noted = 5; db.noteError = null; db.rpc = []; db.updates = 0;
  toast.success.mockReset(); toast.error.mockReset(); toast.info.mockReset();
});

describe("idea form: describing a change", () => {
  it("saves the note and the important flag on the version this save made", async () => {
    renderEdit();
    fireEvent.change(await screen.findByLabelText(/what changed/i), { target: { value: "Moved to campus licences" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /important change/i }));
    save();
    expect(await screen.findByText("MY IDEAS LIST")).toBeInTheDocument();
    expect(db.rpc).toEqual([["note_pitch_change", { _idea_id: "idea-1", _note: "Moved to campus licences", _major: true, _after_version: 4 }]]);
    expect(toast.info).not.toHaveBeenCalled();
  });

  it("says so when nothing changed and the note could not be recorded", async () => {
    db.noted = null;
    renderEdit();
    fireEvent.change(await screen.findByLabelText(/what changed/i), { target: { value: "Small wording fix" } });
    save();
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith(expect.stringMatching(/no new version was made/)));
  });

  it("needs words when a change is marked important, before anything is saved", async () => {
    renderEdit();
    fireEvent.click(await screen.findByRole("checkbox", { name: /important change/i }));
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Describe the important change in a few words"));
    expect(db.updates).toBe(0);
    expect(db.rpc).toEqual([]);
  });

  it("does not call anything extra when no note is given", async () => {
    renderEdit();
    await screen.findByLabelText(/what changed/i);
    save();
    expect(await screen.findByText("MY IDEAS LIST")).toBeInTheDocument();
    expect(db.rpc).toEqual([]);
  });

  it("is not offered to an admin editing someone else's idea", async () => {
    db.idea = stored("99999999-9999-4999-8999-999999999999");
    renderEdit();
    await screen.findByDisplayValue("SkillSwap");
    expect(screen.queryByLabelText(/what changed/i)).not.toBeInTheDocument();
  });
});
