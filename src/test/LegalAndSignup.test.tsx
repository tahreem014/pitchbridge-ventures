/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import Auth from "@/pages/Auth";
import TermsOfService from "@/pages/TermsOfService";
import PrivacyPolicy from "@/pages/PrivacyPolicy";
import { PolicyGate } from "@/components/legal/PolicyGate";
import { POLICY_VERSIONS } from "@/lib/legal";

const db = vi.hoisted(() => ({
  user: null as any,
  rows: [] as any[],
  selectError: null as any,
  rpc: [] as [string, any][],
  rpcError: null as any,
  signUp: vi.fn(),
  oauth: vi.fn(),
}));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));

const chain = (result: unknown): any =>
  new Proxy({}, { get: (_t, prop) => (prop === "then" ? (resolve: any) => resolve(result) : () => chain(result)) });

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({ select: () => chain({ data: db.selectError ? null : db.rows, error: db.selectError }) }),
    rpc: (name: string, args: any) => { db.rpc.push([name, args]); return chain({ data: null, error: db.rpcError }); },
    auth: {
      signUp: (...a: unknown[]) => db.signUp(...a),
      signInWithOAuth: (...a: unknown[]) => db.oauth(...a),
      signInWithPassword: vi.fn(async () => ({ error: null })),
      resetPasswordForEmail: vi.fn(async () => ({ error: null })),
    },
  },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: db.user, signOut: vi.fn() }) }));
vi.mock("sonner", () => ({ toast }));

beforeEach(() => {
  db.user = null; db.rows = []; db.selectError = null; db.rpc = []; db.rpcError = null;
  db.signUp.mockReset().mockResolvedValue({ data: { session: null }, error: null });
  db.oauth.mockReset().mockResolvedValue({ error: null });
  toast.mockReset(); toast.error.mockReset(); toast.success.mockReset();
  sessionStorage.clear();
  Element.prototype.scrollIntoView = vi.fn(); // jsdom has none; the signup form scrolls to the boxes
});

const renderAt = (path: string, element: JSX.Element) =>
  render(<MemoryRouter initialEntries={[path]}><Routes><Route path="*" element={element} /></Routes></MemoryRouter>);

describe("the Terms of Service and Privacy Policy pages", () => {
  it("can be read without signing in", () => {
    renderAt("/terms", <TermsOfService />);
    expect(screen.getByRole("heading", { level: 1, name: "Terms of Service" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/auth");
    expect(screen.getByRole("note")).toHaveTextContent(/draft platform policy.*not yet been reviewed by a lawyer/i);
    for (const heading of ["2. User accounts", "6. Confidentiality and access permissions", "8. Intellectual property and idea ownership", "10. Agreements and electronic signatures", "11. Payments"]) {
      expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
    }
    expect(within(screen.getByRole("article")).getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/privacy");
  });

  it("show the privacy policy with its sections and version", () => {
    renderAt("/privacy", <PrivacyPolicy />);
    expect(screen.getByRole("heading", { level: 1, name: "Privacy Policy" })).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`Version ${POLICY_VERSIONS.privacy_policy}`))).toBeInTheDocument();
    for (const heading of ["2. User account information", "5. Uploaded documents and media", "9. How your information is stored and shared", "11. Account security and data protection", "15. Changes to this policy"]) {
      expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
    }
  });
});

describe("signing up", () => {
  const fill = () => {
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Ada Lovelace" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "ada@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secret123" } });
  };

  it("links both documents on the sign-in screen", () => {
    renderAt("/auth", <Auth />);
    const terms = screen.getAllByRole("link", { name: "Terms of Service" });
    const privacy = screen.getAllByRole("link", { name: "Privacy Policy" });
    expect(terms.length).toBeGreaterThan(0);
    expect(terms.every(l => l.getAttribute("href") === "/terms")).toBe(true);
    expect(privacy.every(l => l.getAttribute("href") === "/privacy")).toBe(true);
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("will not create an account until both documents are accepted", async () => {
    renderAt("/auth?mode=signup", <Auth />);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(db.signUp).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/accept the Terms of Service and Privacy Policy/));
    expect(await screen.findByText("Please accept the Terms of Service to continue.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("checkbox", { name: /Terms of Service/ }));
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(db.signUp).not.toHaveBeenCalled(); // the privacy policy is still missing
  });

  it("sends the accepted versions with the new account, so the database records them", async () => {
    renderAt("/auth?mode=signup&role=investor", <Auth />);
    fill();
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes).toHaveLength(2);
    boxes.forEach(b => fireEvent.click(b));
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    await waitFor(() => expect(db.signUp).toHaveBeenCalledTimes(1));
    expect(db.signUp.mock.calls[0][0].options.data).toEqual({
      full_name: "Ada Lovelace", role: "investor",
      terms_version: POLICY_VERSIONS.terms_of_service, privacy_version: POLICY_VERSIONS.privacy_policy,
    });
  });

  it("links each checkbox to its document, opening in a new tab", () => {
    renderAt("/auth?mode=signup", <Auth />);
    const consent = document.getElementById("signup-consent")!;
    expect(within(consent).getByRole("link", { name: "Terms of Service" })).toHaveAttribute("target", "_blank");
    expect(within(consent).getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/privacy");
  });

  it("asks for the boxes before a Google sign-up, then keeps them across the redirect", async () => {
    renderAt("/auth?mode=signup", <Auth />);
    fireEvent.click(screen.getByRole("button", { name: /Continue with Google/ }));
    expect(db.oauth).not.toHaveBeenCalled();

    screen.getAllByRole("checkbox").forEach(b => fireEvent.click(b));
    fireEvent.click(screen.getByRole("button", { name: /Continue with Google/ }));
    await waitFor(() => expect(db.oauth).toHaveBeenCalledTimes(1));
    expect(JSON.parse(sessionStorage.getItem("pitchbridge:signup-consent")!)).toEqual({
      terms_version: POLICY_VERSIONS.terms_of_service, privacy_version: POLICY_VERSIONS.privacy_policy,
    });
  });

  it("does not ask for the boxes on a plain Google sign-in", async () => {
    renderAt("/auth", <Auth />);
    fireEvent.click(screen.getByRole("button", { name: /Continue with Google/ }));
    await waitFor(() => expect(db.oauth).toHaveBeenCalledTimes(1));
    expect(sessionStorage.getItem("pitchbridge:signup-consent")).toBeNull();
  });
});

describe("PolicyGate", () => {
  let n = 0;
  const signIn = () => { n += 1; db.user = { id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}` }; };
  const current = [
    { document: "terms_of_service", version: POLICY_VERSIONS.terms_of_service },
    { document: "privacy_policy", version: POLICY_VERSIONS.privacy_policy },
  ];
  const renderGate = () => renderAt("/app", <PolicyGate><div>The dashboard</div></PolicyGate>);

  it("lets an account that accepted the current versions straight in", async () => {
    signIn(); db.rows = current;
    renderGate();
    expect(await screen.findByText("The dashboard")).toBeInTheDocument();
  });

  it("asks an account without them to accept both before continuing", async () => {
    signIn(); db.rows = [current[0]];
    renderGate();
    expect(await screen.findByRole("heading", { name: "Before you continue" })).toBeInTheDocument();
    expect(screen.queryByText("The dashboard")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Accept and continue" }));
    expect(await screen.findByText("Please accept the Terms of Service to continue.")).toBeInTheDocument();
    expect(db.rpc).toEqual([]);

    screen.getAllByRole("checkbox").forEach(b => fireEvent.click(b));
    fireEvent.click(screen.getByRole("button", { name: "Accept and continue" }));
    await waitFor(() => expect(db.rpc).toContainEqual(["accept_platform_policies", {
      _terms_version: POLICY_VERSIONS.terms_of_service, _privacy_version: POLICY_VERSIONS.privacy_policy,
    }]));
    expect(await screen.findByText("The dashboard")).toBeInTheDocument();
  });

  it("asks again when a document has a new version", async () => {
    signIn(); db.rows = [current[0], { document: "privacy_policy", version: "2020-01-01" }];
    renderGate();
    expect(await screen.findByRole("heading", { name: "Before you continue" })).toBeInTheDocument();
  });

  it("records the boxes ticked before a Google sign-up instead of asking again", async () => {
    signIn(); db.rows = [];
    sessionStorage.setItem("pitchbridge:signup-consent", JSON.stringify({ terms_version: POLICY_VERSIONS.terms_of_service, privacy_version: POLICY_VERSIONS.privacy_policy }));
    renderGate();
    await waitFor(() => expect(db.rpc.map(([name]) => name)).toContain("accept_platform_policies"));
    expect(sessionStorage.getItem("pitchbridge:signup-consent")).toBeNull();
  });

  it("does not lock people out if the check itself fails", async () => {
    signIn(); db.selectError = { message: "network down" };
    renderGate();
    expect(await screen.findByText("The dashboard")).toBeInTheDocument();
  });
});
