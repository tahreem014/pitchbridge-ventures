/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { PitchAccessCard } from "@/components/pitch/PitchAccessCard";

const ME = "11111111-1111-4111-8111-111111111111";
const FOUNDER = "22222222-2222-4222-8222-222222222222";
const IDEA = "a0000000-0000-4000-8000-000000000012";

const db = vi.hoisted(() => ({
  request: null as any,          // the investor's latest request, or null
  proposal: null as any,         // the proposal linked to it (an Unlock Idea request), or null
  nda: null as any,              // their NDA acceptance for it, or null
  ownerDetails: null as any,     // what the founder reads directly
  template: { version: "nda-v1", title: "Confidentiality Agreement", body: "This agreement is between the founder and the investor." } as any,
  pitchRows: [] as any[],        // what get_pitch_details returns
  docRows: [] as any[],          // what list_pitch_documents returns to an investor
  docError: null as any,         // set to make list_pitch_documents fail
  ownDocs: [] as any[],          // the founder's own documents, read directly
  invoke: vi.fn(),               // the stamping server function
  rpc: [] as [string, any][],
  rpcError: null as any,
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

const chain = (result: unknown): any =>
  new Proxy({}, { get: (_t, prop) => (prop === "then" ? (resolve: any) => resolve(result) : () => chain(result)) });

vi.mock("@/integrations/supabase/client", () => {
  const channel: any = { on: () => channel, subscribe: () => channel };
  return {
    supabase: {
      from: (table: string) => ({
        select: () => chain({
          data: table === "pitch_access_requests" ? db.request
            : table === "nda_acceptances" ? db.nda
            : table === "proposals" ? db.proposal
            : table === "idea_pitch_details" ? db.ownerDetails
            : table === "pitch_documents" ? db.ownDocs
            : table === "nda_templates" ? db.template : null,
          error: null,
        }),
      }),
      rpc: (name: string, args: any) => {
        db.rpc.push([name, args]);
        if (name === "get_pitch_details") return chain({ data: db.pitchRows, error: null });
        if (name === "list_pitch_documents") return chain({ data: db.docError ? null : db.docRows, error: db.docError });
        return chain({ data: null, error: db.rpcError });
      },
      functions: { invoke: (...a: unknown[]) => db.invoke(...a) },
      channel: () => channel,
      removeChannel: () => {},
    },
  };
});
vi.mock("sonner", () => ({ toast }));

const idea = (extra: Record<string, unknown> = {}) => ({ id: IDEA, user_id: FOUNDER, title: "SkillSwap", has_detailed_pitch: true, ...extra });
const renderCard = (props: { idea?: any; userId?: string; role?: string | null; unlockSignal?: number; onStateChange?: (s: string) => void } = {}) => {
  const card = (signal: number) => (
    <MemoryRouter>
      <PitchAccessCard idea={props.idea ?? idea()} userId={props.userId ?? ME} role={props.role === undefined ? "investor" : props.role}
        unlockSignal={signal} onStateChange={props.onStateChange} />
    </MemoryRouter>
  );
  const result = render(card(props.unlockSignal ?? 0));
  return { ...result, signal: (n: number) => result.rerender(card(n)) };
};

// An unlock request as co-founder, as the server stores it.
const linked = (status: string, extra: Record<string, unknown> = {}) => ({
  id: "prop-1", status, participation_type: "co_founder", amount: null, equity: 10,
  terms: { role_title: "CTO", responsibilities: "Build the product and lead engineering" },
  counter_amount: null, counter_equity: null, counter_terms: null, counter_message: null, agreements: [], ...extra,
});

const pitchRow = {
  business_model: "Freemium with campus licences", target_customers: "University students", market_research: "", financial_estimates: "Break-even in month 17",
  updated_at: "2026-10-20T10:00:00Z", viewer_name: "Priya Nair", viewer_email: "priya.nair@demo.pitchbridge.test", nda_accepted_at: "2026-10-23T09:30:00Z", is_owner: false,
};

beforeEach(() => {
  db.request = null; db.proposal = null; db.nda = null; db.ownerDetails = null; db.pitchRows = []; db.rpc = []; db.rpcError = null;
  db.docRows = []; db.docError = null; db.ownDocs = []; db.invoke.mockReset();
  Object.assign(URL, { createObjectURL: vi.fn(() => "blob:stamped-copy"), revokeObjectURL: vi.fn() }); // jsdom has no object URLs
  toast.success.mockReset(); toast.error.mockReset();
});

describe("PitchAccessCard for an investor", () => {
  it("shows nothing, and asks the server for nothing, when the idea has no detailed pitch", () => {
    const { container } = renderCard({ idea: idea({ has_detailed_pitch: false }) });
    expect(container).toBeEmptyDOMElement();
    expect(db.rpc).toEqual([]);
  });

  it("locks the pitch and offers to unlock it", async () => {
    renderCard();
    expect(await screen.findByRole("button", { name: /^Unlock Idea$/ })).toBeInTheDocument();
    expect(screen.getByText(/keeps the business model/i)).toBeInTheDocument();
    expect(screen.queryByText("Business model")).not.toBeInTheDocument();
  });

  it("takes the participation type and terms, then the NDA and terms, before sending", async () => {
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: /^Unlock Idea$/ }));
    const dialog = await screen.findByRole("dialog");

    fireEvent.click(within(dialog).getByRole("radio", { name: /Co-founder/ }));
    fireEvent.change(within(dialog).getByLabelText("Role title"), { target: { value: "CTO" } });
    fireEvent.change(within(dialog).getByLabelText("Responsibilities"), { target: { value: "Build the product and lead engineering" } });
    fireEvent.change(within(dialog).getByLabelText(/contribution and expectations/i), { target: { value: "  Ten years building SaaS; I expect a fair equity share.  " } });
    fireEvent.click(within(dialog).getByRole("button", { name: /review terms/i }));

    // Step 2: the NDA text, what happens next, and three boxes that must all be ticked.
    expect(await within(dialog).findByText("This agreement is between the founder and the investor.")).toBeInTheDocument();
    expect(within(dialog).getByText(/Co-founder Agreement for you both to review and sign/)).toBeInTheDocument();
    expect(within(dialog).getByText(/no equity, ownership, payment or other obligation exists, until you have both signed/)).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Terms of Service" })).toHaveAttribute("href", "/terms");
    const send = within(dialog).getByRole("button", { name: /send unlock request/i });
    expect(send).toBeDisabled();
    const boxes = within(dialog).getAllByRole("checkbox");
    expect(boxes).toHaveLength(3);
    fireEvent.click(boxes[0]); fireEvent.click(boxes[1]);
    expect(send).toBeDisabled();
    fireEvent.click(boxes[2]);
    expect(send).toBeEnabled();
    fireEvent.click(send);

    await waitFor(() => expect(db.rpc).toContainEqual(["request_idea_unlock", {
      _idea_id: IDEA, _participation_type: "co_founder", _amount: null, _equity: null,
      _terms: { role_title: "CTO", responsibilities: "Build the product and lead engineering" },
      _message: "Ten years building SaaS; I expect a fair equity share.", _nda_version: "nda-v1", _accept_terms: true,
    }]));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Unlock request sent to the founder"));
  });

  it("asks for the contribution and expectations before showing the terms", async () => {
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: /^Unlock Idea$/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Investment amount (USD)"), { target: { value: "25000" } });
    fireEvent.change(within(dialog).getByLabelText(/contribution and expectations/i), { target: { value: "Keen" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /review terms/i }));
    expect(await within(dialog).findByText(/at least 20 characters/)).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: /send unlock request/i })).not.toBeInTheDocument();
  });

  it("shows the server's reason when a request is refused", async () => {
    db.rpcError = { message: "You already have an open request for this idea" };
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: /^Unlock Idea$/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Investment amount (USD)"), { target: { value: "25000" } });
    fireEvent.change(within(dialog).getByLabelText(/contribution and expectations/i), { target: { value: "I can invest and open doors in retail." } });
    fireEvent.click(within(dialog).getByRole("button", { name: /review terms/i }));
    await within(dialog).findByText("This agreement is between the founder and the investor.");
    within(dialog).getAllByRole("checkbox").forEach(box => fireEvent.click(box));
    fireEvent.click(within(dialog).getByRole("button", { name: /send unlock request/i }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("You already have an open request for this idea"));
  });

  it("tells an investor in Founder mode to switch", async () => {
    renderCard({ role: "entrepreneur" });
    expect(await screen.findByText("Switch to Investor mode to unlock this idea.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /unlock idea/i })).not.toBeInTheDocument();
  });

  it("shows a pending request without offering another", async () => {
    db.request = { id: "req-1", status: "pending", created_at: "2026-10-25T10:00:00Z" };
    renderCard();
    expect(await screen.findByText(/Waiting for the founder to reply/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /unlock idea/i })).not.toBeInTheDocument();
  });

  it("shows a pending unlock request with what was proposed, and lets the participant withdraw it", async () => {
    db.request = { id: "req-1", status: "pending", created_at: "2026-10-25T10:00:00Z", proposal_id: "prop-1" };
    db.proposal = linked("pending");
    const onStateChange = vi.fn();
    renderCard({ onStateChange });
    expect(await screen.findByText("CTO with 10% equity")).toBeInTheDocument();
    expect(screen.getByText("Pending")).toBeInTheDocument();
    await waitFor(() => expect(onStateChange).toHaveBeenLastCalledWith("pending"));

    fireEvent.click(screen.getByRole("button", { name: /withdraw request/i }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Withdraw request" }));
    await waitFor(() => expect(db.rpc).toContainEqual(["respond_to_proposal", { _proposal_id: "prop-1", _action: "withdraw" }]));
  });

  it("shows the founder's counter-proposal and where to answer it", async () => {
    db.request = { id: "req-1", status: "pending", created_at: "2026-10-25T10:00:00Z", proposal_id: "prop-1" };
    db.proposal = linked("countered", { counter_equity: 6, counter_message: "6% with a one-year cliff" });
    renderCard();
    expect(await screen.findByText("The founder sent a counter-proposal")).toBeInTheDocument();
    expect(screen.getByText("Counter-proposal")).toBeInTheDocument();
    expect(screen.getByText("CTO with 6% equity")).toBeInTheDocument();
    expect(screen.getByText(/6% with a one-year cliff/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /review the counter-proposal/i })).toHaveAttribute("href", "/app/proposals");
    expect(db.rpc.some(([name]) => name === "get_pitch_details")).toBe(false);
  });

  it("offers to ask again after a decline, a revoke, or the participant's own withdrawal", async () => {
    db.request = { id: "req-1", status: "rejected", created_at: "2026-10-25T10:00:00Z" };
    const first = renderCard();
    expect(await screen.findByText("The founder declined your last request.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Unlock Idea again" })).toBeInTheDocument();
    expect(screen.getByText("Rejected")).toBeInTheDocument();
    first.unmount();

    db.request = { id: "req-1", status: "revoked", created_at: "2026-10-25T10:00:00Z" };
    const second = renderCard();
    expect(await screen.findByText("The founder withdrew your access.")).toBeInTheDocument();
    second.unmount();

    db.request = { id: "req-1", status: "withdrawn", created_at: "2026-10-25T10:00:00Z" };
    renderCard();
    expect(await screen.findByText("You withdrew your last request.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Unlock Idea again" })).toBeInTheDocument();
  });

  it("opens the unlock form when the page's own Unlock Idea button is pressed", async () => {
    const view = renderCard();
    await screen.findByRole("button", { name: /^Unlock Idea$/ });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    view.signal(1);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("does not open the form from the page button while a request is open", async () => {
    db.request = { id: "req-1", status: "pending", created_at: "2026-10-25T10:00:00Z" };
    const view = renderCard();
    await screen.findByText(/Waiting for the founder to reply/);
    view.signal(1);
    await new Promise(r => setTimeout(r, 20));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("unlocks an accepted unlock request at once (the NDA was accepted before sending) and links to the agreement", async () => {
    db.request = { id: "req-1", status: "approved", created_at: "2026-10-25T10:00:00Z", proposal_id: "prop-1" };
    db.nda = { accepted_at: "2026-10-25T10:00:00Z" };
    db.proposal = linked("accepted", { agreements: [{ id: "agr-1" }] });
    db.pitchRows = [pitchRow];
    renderCard();
    expect(await screen.findByText("Freemium with campus licences")).toBeInTheDocument();
    expect(screen.getByText("Your unlock request was accepted.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /review and sign the agreement/i })).toHaveAttribute("href", "/app/agreements/agr-1");
    expect(screen.getByText("Accepted")).toBeInTheDocument();
  });

  it("keeps the pitch locked after approval until the terms are accepted", async () => {
    db.request = { id: "req-1", status: "approved", created_at: "2026-10-25T10:00:00Z" };
    db.nda = null;
    renderCard();
    expect(await screen.findByRole("button", { name: /review confidentiality terms/i })).toBeInTheDocument();
    expect(db.rpc.filter(([name]) => name === "get_pitch_details")).toHaveLength(0);
    expect(screen.queryByText("Business model")).not.toBeInTheDocument();
  });

  it("makes the investor read and tick the terms before accepting them", async () => {
    db.request = { id: "req-1", status: "approved", created_at: "2026-10-25T10:00:00Z" };
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: /review confidentiality terms/i }));

    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("This agreement is between the founder and the investor.")).toBeInTheDocument();
    const accept = within(dialog).getByRole("button", { name: /accept and unlock the pitch/i });
    expect(accept).toBeDisabled();

    fireEvent.click(within(dialog).getByRole("checkbox"));
    expect(accept).toBeEnabled();
    fireEvent.click(accept);

    await waitFor(() => expect(db.rpc).toContainEqual(["accept_nda", { _request_id: "req-1", _nda_version: "nda-v1" }]));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Confidentiality terms accepted"));
  });

  it("unlocks the pitch once approved and accepted, marked with the reader's name and email", async () => {
    db.request = { id: "req-1", status: "approved", created_at: "2026-10-25T10:00:00Z" };
    db.nda = { accepted_at: "2026-10-23T09:30:00Z" };
    db.pitchRows = [pitchRow];
    renderCard();

    expect(await screen.findByText("Freemium with campus licences")).toBeInTheDocument();
    expect(db.rpc).toContainEqual(["get_pitch_details", { _idea_id: IDEA }]);
    expect(screen.getByText("Business model")).toBeInTheDocument();
    expect(screen.getByText("Not provided.")).toBeInTheDocument(); // the empty market research section
    expect(screen.getByText(/Shared with Priya Nair <priya\.nair@demo\.pitchbridge\.test>/)).toBeInTheDocument();
    expect(screen.getByTestId("watermark").getAttribute("data-watermark")).toBe("Confidential - Priya Nair <priya.nair@demo.pitchbridge.test>");
  });

  it("stays locked if the server returns no pitch, even with an approved request", async () => {
    db.request = { id: "req-1", status: "approved", created_at: "2026-10-25T10:00:00Z" };
    db.nda = { accepted_at: "2026-10-23T09:30:00Z" };
    db.pitchRows = [];
    renderCard();
    await waitFor(() => expect(db.rpc.some(([name]) => name === "get_pitch_details")).toBe(true));
    expect(screen.queryByTestId("watermark")).not.toBeInTheDocument();
  });

  describe("supporting documents", () => {
    const approved = () => {
      db.request = { id: "req-1", status: "approved", created_at: "2026-10-25T10:00:00Z" };
      db.nda = { accepted_at: "2026-10-23T09:30:00Z" };
    };
    const deck = {
      id: "doc-1", title: "Pitch deck", mime_type: "application/pdf", size_bytes: 256000, created_at: "2026-10-20T10:00:00Z",
      kind: "document", category: "pitch_deck", access: "confidential",
    };
    const demo = {
      id: "vid-1", title: "Prototype demo", mime_type: "video/mp4", size_bytes: 20 * 1024 * 1024, created_at: "2026-10-21T10:00:00Z",
      kind: "video", category: "prototype_demo", access: "confidential",
    };
    const publicPhoto = {
      id: "img-1", title: "Shop front", mime_type: "image/jpeg", size_bytes: 1024, created_at: "2026-10-22T10:00:00Z",
      kind: "image", category: "photo", access: "public",
    };

    it("lists the documents after access is granted, and opens a stamped copy through the server function", async () => {
      approved();
      db.pitchRows = [pitchRow];
      db.docRows = [deck];
      db.invoke.mockResolvedValue({ data: new Blob(["%PDF"], { type: "application/pdf" }), error: null });
      renderCard();

      expect(await screen.findByRole("heading", { name: "Confidential materials" })).toBeInTheDocument();
      expect(db.rpc).toContainEqual(["list_pitch_documents", { _idea_id: IDEA }]);
      expect(screen.getByText("Pitch deck · PDF · 250 KB")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "View Pitch deck" }));
      expect(await screen.findByTitle("Pitch deck (confidential copy)")).toHaveAttribute("src", "blob:stamped-copy");
      expect(db.invoke).toHaveBeenCalledWith("pitch-document", { body: { document_id: "doc-1" } });
    });

    it("groups confidential materials by kind, leaves public ones to the public card, and plays a video with the reader's name over it", async () => {
      approved();
      db.pitchRows = [pitchRow];
      db.docRows = [deck, demo, publicPhoto];
      db.invoke.mockResolvedValue({
        data: { url: "https://x.supabase.co/storage/v1/object/sign/pitch-videos/a.mp4?token=t", expires_in: 600, viewer_name: "Priya Nair", viewer_email: "priya.nair@demo.pitchbridge.test" },
        error: null,
      });
      renderCard();

      expect(await screen.findByRole("heading", { name: "Videos" })).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Documents" })).toBeInTheDocument();
      expect(screen.queryByText("Shop front")).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Play Prototype demo" }));
      const video = await screen.findByLabelText("Prototype demo (confidential video)");
      expect(video).toHaveAttribute("src", "https://x.supabase.co/storage/v1/object/sign/pitch-videos/a.mp4?token=t");
      expect(video).toHaveAttribute("controlsList", "nodownload noremoteplayback");
      expect(screen.getAllByText("Priya Nair · priya.nair@demo.pitchbridge.test").length).toBeGreaterThan(0);
      expect(db.invoke).toHaveBeenCalledWith("pitch-document", { body: { document_id: "vid-1" } });
    });

    it("works for a pitch made of documents only, instead of looking locked", async () => {
      approved();
      db.pitchRows = [{ ...pitchRow, business_model: null, target_customers: null, market_research: null, financial_estimates: null }];
      db.docRows = [deck];
      renderCard();

      expect(await screen.findByText(/has not written any text sections/)).toBeInTheDocument();
      expect(screen.getByText("Pitch deck")).toBeInTheDocument();
      expect(screen.getByText(/Shared with Priya Nair/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /unlock idea/i })).not.toBeInTheDocument();
      expect(screen.queryByText("Not provided.")).not.toBeInTheDocument();
    });

    it("still shows the written pitch if the document list cannot be loaded", async () => {
      approved();
      db.pitchRows = [pitchRow];
      db.docError = { message: "boom" };
      renderCard();
      expect(await screen.findByText("Freemium with campus licences")).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "Confidential materials" })).not.toBeInTheDocument();
    });

    it("never asks for documents before access is granted", async () => {
      db.request = { id: "req-1", status: "pending", created_at: "2026-10-25T10:00:00Z" };
      db.docRows = [deck];
      renderCard();
      expect(await screen.findByText(/Waiting for the founder to reply/)).toBeInTheDocument();
      expect(db.rpc.some(([name]) => name === "list_pitch_documents")).toBe(false);
      expect(screen.queryByText("Pitch deck")).not.toBeInTheDocument();
    });

    it("shows a refused document's reason in the viewer", async () => {
      approved();
      db.pitchRows = [pitchRow];
      db.docRows = [deck];
      db.invoke.mockResolvedValue({
        data: null,
        error: Object.assign(new Error("non-2xx"), { context: new Response(JSON.stringify({ error: "You do not have access to this document" }), { status: 403 }) }),
      });
      renderCard();
      fireEvent.click(await screen.findByRole("button", { name: "View Pitch deck" }));
      expect(await screen.findByText("You do not have access to this document")).toBeInTheDocument();
    });
  });
});

describe("PitchAccessCard for the founder", () => {
  it("shows their own detailed pitch with links to edit it and manage access", async () => {
    db.ownerDetails = { business_model: "Freemium", target_customers: "Students", market_research: "TAM 12M", financial_estimates: "Break-even month 17" };
    renderCard({ userId: FOUNDER, role: "entrepreneur" });

    expect(await screen.findByText("Freemium")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /edit pitch/i })).toHaveAttribute("href", `/app/ideas/${IDEA}/edit`);
    expect(screen.getByRole("link", { name: /manage access/i })).toHaveAttribute("href", "/app/access");
    expect(screen.queryByTestId("watermark")).not.toBeInTheDocument();
    expect(db.rpc).toEqual([]); // the founder reads directly and is not logged as a viewer
  });

  it("invites the founder to add a detailed pitch when there is none", async () => {
    db.ownerDetails = null;
    renderCard({ userId: FOUNDER, role: "entrepreneur", idea: idea({ has_detailed_pitch: false }) });
    expect(await screen.findByText("You have not added a detailed pitch yet.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /add detailed pitch/i })).toBeInTheDocument();
  });

  it("lists the founder's own documents, even when there is no written pitch", async () => {
    db.ownerDetails = null;
    db.ownDocs = [{ id: "doc-1", title: "Pitch deck", file_path: `${IDEA}/x.pdf`, mime_type: "application/pdf", size_bytes: 256000, created_at: "2026-10-20T10:00:00Z" }];
    renderCard({ userId: FOUNDER, role: "entrepreneur" });

    expect(await screen.findByText("Pitch deck")).toBeInTheDocument();
    expect(screen.queryByText("You have not added a detailed pitch yet.")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /edit pitch/i })).toBeInTheDocument();
    expect(db.rpc).toEqual([]); // the founder's list is read directly, not logged as a viewing
  });

  it("reminds the founder these records are evidence, not a legal guarantee", async () => {
    db.ownerDetails = { business_model: "Freemium", target_customers: "", market_research: "", financial_estimates: "" };
    renderCard({ userId: FOUNDER, role: "entrepreneur" });
    expect(await screen.findByText(/do not by themselves give you legal ownership/i)).toBeInTheDocument();
  });
});
