/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { MyProfileNotice } from "@/components/profile/ProfileCompletionNotice";

// The reminder at the top of My Ideas.

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const completion = vi.hoisted(() => ({ state: null as any }));
vi.mock("@/hooks/useProfileCompletion", () => ({ useProfileCompletion: () => completion.state }));
const identity = vi.hoisted(() => ({ state: null as any }));
vi.mock("@/hooks/useIdentityVerification", async importOriginal => ({
  ...(await importOriginal<typeof import("@/hooks/useIdentityVerification")>()),
  useMyVerification: () => identity.state,
}));

const base = { legalName: null, cnicLast4: null, submittedAt: null, reviewedAt: null, verifiedName: null, rejectionReason: null };
const verification = (status: string) => ({ loading: false, error: null, reload: async () => {}, verification: { ...base, status } });
const profile = (missing: string[], extra: Record<string, unknown> = {}) =>
  ({ loading: false, error: null, reload: async () => {}, completion: { complete: missing.length === 0, missing }, ...extra });
const show = () => render(<MemoryRouter><MyProfileNotice /></MemoryRouter>);

beforeEach(() => { identity.state = verification("not_submitted"); });

describe("My Ideas reminder", () => {
  it("lists what is missing and links to the first section that needs it", () => {
    completion.state = profile(["skills", "experience", "identity"]);
    show();
    expect(screen.getByRole("status")).toHaveTextContent("Complete your profile and identity form to publish new pitches.");
    expect(screen.getByRole("status")).toHaveTextContent("at least one skill; your work experience");
    expect(screen.getByRole("link", { name: "Complete profile" })).toHaveAttribute("href", "/app/profile?section=professional");
  });

  it("once complete, shows only the identity status line (pending)", () => {
    completion.state = profile([]);
    identity.state = verification("pending");
    show();
    expect(screen.getByRole("status")).toHaveTextContent("Identity verification pending");
    expect(screen.getByRole("link", { name: "View status" })).toHaveAttribute("href", "/app/profile?section=identity");
  });

  it("shows nothing once complete and verified", () => {
    completion.state = profile([]);
    identity.state = verification("verified");
    const { container } = show();
    expect(container).toBeEmptyDOMElement();
  });

  it("shows nothing while checking", () => {
    completion.state = { ...profile(["photo"]), loading: true };
    const { container } = show();
    expect(container).toBeEmptyDOMElement();
  });
});
