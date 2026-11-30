/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { NotificationBell } from "@/components/NotificationBell";

const ME = "11111111-1111-4111-8111-111111111111";
const SENDER = "22222222-2222-4222-8222-222222222222";

const db = vi.hoisted(() => ({
  items: [] as any[],
  count: 0,
  updates: [] as any[],
  handler: null as null | ((payload: any) => void),
}));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));

const chain = (result: unknown): any =>
  new Proxy({}, { get: (_t, prop) => (prop === "then" ? (resolve: any) => resolve(result) : () => chain(result)) });

vi.mock("@/integrations/supabase/client", () => {
  const channel: any = { on: (_e: string, _f: unknown, handler: any) => { db.handler = handler; return channel; }, subscribe: () => channel };
  return {
    supabase: {
      from: () => ({
        // The bell asks twice: the newest 20, and an exact count of the unread ones.
        select: (_cols: string, opts?: { head?: boolean }) => chain(opts?.head ? { count: db.count, error: null } : { data: db.items, error: null }),
        update: (values: any) => { db.updates.push(values); return chain({ error: null }); },
      }),
      channel: () => channel,
      removeChannel: () => {},
    },
  };
});
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: ME } }) }));
vi.mock("sonner", () => ({ toast }));

const Where = () => { const l = useLocation(); return <div data-testid="where">{l.pathname}{l.search}</div>; };
const renderBell = (at = "/app") => render(
  <MemoryRouter initialEntries={[at]}>
    <NotificationBell />
    <Routes><Route path="*" element={<Where />} /></Routes>
  </MemoryRouter>,
);

const message = (extra: Record<string, unknown> = {}) => ({
  id: "n1", user_id: ME, type: "message", title: "2 new messages from Sara Khan", body: "Are you free on Friday?",
  link: `/app/messages?with=${SENDER}`, read_at: null, created_at: "2026-11-30T10:00:00Z", ...extra,
});

beforeEach(() => { db.items = []; db.count = 0; db.updates = []; db.handler = null; toast.mockReset(); });

describe("NotificationBell", () => {
  it("shows the real unread count, not just the unread items in the newest 20", async () => {
    db.items = [message()];
    db.count = 27;
    renderBell();
    expect(await screen.findByRole("button", { name: "Notifications, 27 unread" })).toBeInTheDocument();
    expect(screen.getByText("9+")).toBeInTheDocument();
  });

  it("lists a message with the sender's name and a preview, and opens the conversation", async () => {
    db.items = [message()];
    db.count = 1;
    renderBell();
    fireEvent.click(await screen.findByRole("button", { name: "Notifications, 1 unread" }));
    expect(await screen.findByText("2 new messages from Sara Khan")).toBeInTheDocument();
    expect(screen.getByText("Are you free on Friday?")).toBeInTheDocument();

    fireEvent.click(screen.getByText("2 new messages from Sara Khan"));
    expect(screen.getByTestId("where")).toHaveTextContent(`/app/messages?with=${SENDER}`);
    expect(db.updates[0]).toHaveProperty("read_at");
    await waitFor(() => expect(screen.getByRole("button", { name: "Notifications" })).toBeInTheDocument());
  });

  it("pops up a new message as it arrives, with a button that opens the conversation", async () => {
    renderBell("/app/discover");
    await waitFor(() => expect(db.handler).not.toBeNull());
    act(() => db.handler!({ eventType: "INSERT", new: message() }));

    expect(toast).toHaveBeenCalledTimes(1);
    const [title, opts] = toast.mock.calls[0];
    expect(title).toBe("2 new messages from Sara Khan");
    expect(opts.description).toBe("Are you free on Friday?");
    act(() => opts.action.onClick());
    expect(screen.getByTestId("where")).toHaveTextContent(`/app/messages?with=${SENDER}`);
  });

  it("pops up each new message once, and not when it was only marked read", async () => {
    renderBell();
    await waitFor(() => expect(db.handler).not.toBeNull());
    act(() => db.handler!({ eventType: "INSERT", new: message() }));
    act(() => db.handler!({ eventType: "INSERT", new: message() }));
    act(() => db.handler!({ eventType: "UPDATE", new: message({ read_at: "2026-11-30T10:01:00Z" }) }));
    expect(toast).toHaveBeenCalledTimes(1);
    act(() => db.handler!({ eventType: "UPDATE", new: message({ created_at: "2026-11-30T10:05:00Z", body: "Hello?" }) }));
    expect(toast).toHaveBeenCalledTimes(2);
  });

  it("stays quiet while that conversation is already open", async () => {
    renderBell(`/app/messages?with=${SENDER}`);
    await waitFor(() => expect(db.handler).not.toBeNull());
    act(() => db.handler!({ eventType: "INSERT", new: message() }));
    expect(toast).not.toHaveBeenCalled();
  });

  it("only pops up messages, not other notifications", async () => {
    renderBell();
    await waitFor(() => expect(db.handler).not.toBeNull());
    act(() => db.handler!({ eventType: "INSERT", new: message({ type: "proposal", title: "New proposal on Lumen" }) }));
    expect(toast).not.toHaveBeenCalled();
  });
});
