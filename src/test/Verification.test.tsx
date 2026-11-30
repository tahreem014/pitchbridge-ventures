/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import Verification from "@/pages/app/Verification";
import { IdentitySubmission } from "@/components/identity/IdentitySubmission";
import { CONSENT_TEXT } from "@/lib/identityVerification";

// Identity verification is section 4 of the entrepreneur profile form. These tests cover that section on its own,
// and the old /app/verification address, which now forwards there.

const ME = "11111111-1111-4111-8111-111111111111";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({}) } }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const submitted = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@/lib/identityVerification", async importOriginal => ({
  ...(await importOriginal<typeof import("@/lib/identityVerification")>()),
  submitIdentityVerification: (...args: any[]) => submitted.fn(...args),
}));

const base = { legalName: null, cnicLast4: null, submittedAt: null, reviewedAt: null, verifiedName: null, rejectionReason: null };
const state = (verification: any) => ({ loading: false, error: null, verification, reload: vi.fn(async () => {}) });

const props = vi.hoisted(() => ({ value: null as any }));
const renderSection = (extra: Record<string, unknown> = {}) => {
  props.value = {
    userId: ME, legalName: "Tahreem Nisa", nameProblem: null, profileName: "Tahreem Nisa",
    state: state({ status: "not_submitted", ...base }), onSubmitted: vi.fn(), ...extra,
  };
  return render(<MemoryRouter><IdentitySubmission {...props.value} /></MemoryRouter>);
};
const photo = (name: string, type = "image/jpeg", size = 100_000) => new File([new Uint8Array(size)], name, { type });
const statusPill = () => screen.getByRole("heading", { name: "Verification status" }).nextElementSibling as HTMLElement;
const choose = (label: RegExp, file: File) => fireEvent.change(screen.getByLabelText(label), { target: { files: [file] } });
const fillEverything = () => {
  fireEvent.change(screen.getByLabelText(/CNIC number/i), { target: { value: "35202-1234567-1" } });
  choose(/front of your cnic/i, photo("f.jpg"));
  choose(/back of your cnic/i, photo("b.png", "image/png"));
  choose(/you holding your cnic/i, photo("s.webp", "image/webp"));
  fireEvent.click(screen.getByRole("checkbox"));
};

beforeEach(() => {
  submitted.fn.mockReset().mockResolvedValue(undefined);
  toast.success.mockReset(); toast.error.mockReset();
});

describe("the old verification address", () => {
  const Where = () => { const l = useLocation(); return <div>AT {l.pathname}{l.search}</div>; };
  const go = (path: string) => render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/app/verification" element={<Verification />} />
        <Route path="/app/profile" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );

  it("forwards to the identity section of the profile form", () => {
    go("/app/verification");
    expect(screen.getByText("AT /app/profile?section=identity")).toBeInTheDocument();
  });

  it("keeps a 'next' address inside the app and drops one outside it", () => {
    go("/app/verification?next=/app/ideas/new");
    expect(screen.getByText("AT /app/profile?section=identity&next=%2Fapp%2Fideas%2Fnew")).toBeInTheDocument();
  });

  it("drops a 'next' address outside the app", () => {
    go("/app/verification?next=//evil.example/app/");
    expect(screen.getByText("AT /app/profile?section=identity")).toBeInTheDocument();
  });
});

describe("identity section of the profile form", () => {
  it("uses the legal name saved on the profile and explains the process and privacy", () => {
    renderSection();
    expect(statusPill()).toHaveTextContent("Not submitted");
    expect(screen.getByTestId("identity-legal-name")).toHaveTextContent("Tahreem Nisa");
    expect(screen.queryByRole("textbox", { name: /full legal name/i })).not.toBeInTheDocument();
    expect(screen.getByText(CONSENT_TEXT)).toBeInTheDocument();
    expect(screen.getByText(/no automated check against NADRA records/i)).toBeInTheDocument();
    expect(screen.getByText(/never shown on your microsite, your pitches or to investors/i)).toBeInTheDocument();
    expect(screen.getByText(/Submitting does not make you verified/)).toBeInTheDocument();
  });

  it("formats the CNIC number while typing", () => {
    renderSection();
    const cnic = screen.getByLabelText(/CNIC number/i);
    fireEvent.change(cnic, { target: { value: "3520212345671" } });
    expect(cnic).toHaveValue("35202-1234567-1");
  });

  it("shows every missing field and sends nothing", async () => {
    renderSection();
    fireEvent.click(screen.getByRole("button", { name: /submit for verification/i }));
    expect(await screen.findByText(/Enter your 13-digit CNIC number/)).toBeInTheDocument();
    expect(screen.getByText("Add a photo of the front of your CNIC.")).toBeInTheDocument();
    expect(screen.getByText("Add a photo of the back of your CNIC.")).toBeInTheDocument();
    expect(screen.getByText("Add a photo of yourself holding your CNIC.")).toBeInTheDocument();
    expect(screen.getByText(/Confirm that the CNIC is yours/)).toBeInTheDocument();
    expect(submitted.fn).not.toHaveBeenCalled();
  });

  it("cannot be submitted until the name is saved on the profile", () => {
    renderSection({ nameProblem: "Save your profile first, so the name you submit is final." });
    expect(screen.getByText("Save your profile first, so the name you submit is final.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /submit for verification/i })).toBeDisabled();
  });

  it("refuses a photo that is not an image as soon as it is chosen", () => {
    renderSection();
    choose(/front of your cnic/i, photo("scan.pdf", "application/pdf"));
    expect(screen.getByText("Use a JPG, PNG or WebP photo.")).toBeInTheDocument();
  });

  it("submits the saved name, the CNIC and the photos, then reloads the status", async () => {
    renderSection();
    fillEverything();
    fireEvent.click(screen.getByRole("button", { name: /submit for verification/i }));
    await waitFor(() => expect(props.value.onSubmitted).toHaveBeenCalled());
    expect(submitted.fn).toHaveBeenCalledTimes(1);
    const input = submitted.fn.mock.calls[0][0];
    expect(input.userId).toBe(ME);
    expect(input.form).toMatchObject({ legalName: "Tahreem Nisa", cnic: "35202-1234567-1", consent: true });
    expect(Object.keys(input.form.photos).sort()).toEqual(["back", "front", "selfie"]);
    expect(props.value.state.reload).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith("Submitted for verification", expect.objectContaining({ description: expect.stringMatching(/Pending verification/) }));
  });

  it("keeps everything typed when the submission fails and shows why", async () => {
    submitted.fn.mockRejectedValue(new Error("Your profile name must be your full legal name exactly as printed on your CNIC. Save it on your profile first."));
    renderSection();
    fillEverything();
    fireEvent.click(screen.getByRole("button", { name: /submit for verification/i }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/must be your full legal name/)));
    expect(screen.getByLabelText(/CNIC number/i)).toHaveValue("35202-1234567-1");
    expect(props.value.onSubmitted).not.toHaveBeenCalled();
  });

  it("while pending, shows the status and the last four digits only, with no form", () => {
    renderSection({ state: state({ ...base, status: "pending", legalName: "Tahreem Nisa", cnicLast4: "5671", submittedAt: "2026-11-30T10:00:00Z" }) });
    expect(statusPill()).toHaveTextContent("Pending verification");
    expect(screen.getByText(/the Verified badge appears only after approval/)).toBeInTheDocument();
    expect(screen.getByText(/CNIC ending in 5671/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /submit for verification/i })).not.toBeInTheDocument();
  });

  it("once verified, says where the badge shows", () => {
    renderSection({ state: state({ ...base, status: "verified", legalName: "Tahreem Nisa", cnicLast4: "5671", reviewedAt: "2026-11-30T12:00:00Z", verifiedName: "Tahreem Nisa" }) });
    expect(screen.getByText(/badge shows next to "Tahreem Nisa"/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /submit for verification/i })).not.toBeInTheDocument();
  });

  it("after a rejection, shows the reviewer's reason and lets the entrepreneur submit again", () => {
    renderSection({ state: state({ ...base, status: "rejected", reviewedAt: "2026-11-30T12:00:00Z", rejectionReason: "The back photo is blurry." }) });
    expect(statusPill()).toHaveTextContent("Rejected");
    expect(screen.getByText(/The back photo is blurry\./)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Submit again" })).toBeInTheDocument();
  });
});
