import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SignAgreementDialog } from "@/components/agreements/SignAgreementDialog";
import { SigningError } from "@/lib/agreements";
import { AGREEMENT_ID, pendingAgreement } from "./agreementFixtures";

const api = vi.hoisted(() => ({ recordReview: vi.fn(), sendSigningCode: vi.fn(), verifySigningCode: vi.fn(), signAgreement: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/agreements", async importOriginal => ({ ...(await importOriginal<typeof import("@/lib/agreements")>()), ...api }));

const sent = { sentTo: "pr******@demo.pitchbridge.test", expiresInSeconds: 600, resendAfterSeconds: 60 };

const renderDialog = (over: Partial<Parameters<typeof SignAgreementDialog>[0]> = {}) => {
  const onSigned = vi.fn();
  const onClose = vi.fn();
  const view = render(<SignAgreementDialog agreement={pendingAgreement()} otherName="Tahrem Khan" onSigned={onSigned} onClose={onClose} {...over} />);
  return { onSigned, onClose, ...view };
};

const readBox = () => screen.getByLabelText(/I have read the whole of version/);
const continueButton = () => screen.getByRole("button", { name: "Continue" });
const nameInput = () => screen.getByLabelText("Your full legal name");
const consentBox = () => screen.getByLabelText(/I agree to sign it electronically/);
const codeButton = () => screen.getByRole("button", { name: "Email me a code" });
const codeInput = () => screen.getByLabelText("Code from the email");
const signButton = () => screen.getByRole("button", { name: /^(Verify and sign|Sign) version/ });

/** The document box is taller than what is shown, so the person has to scroll to the end. */
function longDocument() {
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get: () => 2000 });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 400 });
}
const scrollTo = (top: number) => {
  const box = screen.getByTestId("agreement-scroll");
  box.scrollTop = top;
  fireEvent.scroll(box);
};

// Goes through the first two steps, to the code step.
async function toCodeStep() {
  fireEvent.click(readBox());
  fireEvent.click(continueButton());
  fireEvent.change(await screen.findByLabelText("Your full legal name"), { target: { value: "Priya Nair" } });
  fireEvent.click(consentBox());
  fireEvent.click(codeButton());
  await screen.findByTestId("sent-to");
}

beforeEach(() => {
  Object.values(api).forEach(fn => fn.mockReset());
  api.recordReview.mockResolvedValue(undefined);
  api.sendSigningCode.mockResolvedValue(sent);
  api.verifySigningCode.mockResolvedValue(undefined);
  api.signAgreement.mockResolvedValue("draft");
});

afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, "scrollHeight");
  Reflect.deleteProperty(HTMLElement.prototype, "clientHeight");
  vi.useRealTimers();
});

describe("sign dialog: step 1, read the agreement", () => {
  it("shows the whole agreement and which version is being signed", () => {
    renderDialog();
    expect(screen.getByRole("heading", { name: /Sign this agreement/ })).toBeInTheDocument();
    expect(screen.getByText("$40,000 for 9% equity for SkillSwap. Version 2.")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "The agreement" })).toHaveTextContent("1. Parties and project");
    expect(screen.getByRole("region", { name: "The agreement" })).toHaveTextContent("Signing this agreement electronically");
    expect(screen.getByText(/\$40,000 counts as raised once you and Tahrem have both signed the same version/)).toBeInTheDocument();
    expect(screen.getByLabelText("Signing steps", { selector: "ol" })).toHaveTextContent("1. Read");
  });

  it("cannot be passed until the person has scrolled to the end and said they read it", () => {
    longDocument();
    renderDialog();
    expect(screen.getByTestId("scroll-hint")).toHaveTextContent("Scroll to the end of the agreement to continue.");
    expect(readBox()).toBeDisabled();
    expect(continueButton()).toBeDisabled();

    scrollTo(100);                                   // part way is not enough
    expect(readBox()).toBeDisabled();

    scrollTo(1600);                                  // the end
    expect(screen.queryByTestId("scroll-hint")).not.toBeInTheDocument();
    expect(readBox()).toBeEnabled();
    expect(continueButton()).toBeDisabled();         // still has to say so
    fireEvent.click(readBox());
    expect(continueButton()).toBeEnabled();
  });

  it("does not ask for scrolling when the whole agreement already fits", () => {
    renderDialog();                                  // jsdom has no layout, so everything "fits"
    expect(screen.queryByTestId("scroll-hint")).not.toBeInTheDocument();
    expect(readBox()).toBeEnabled();
  });

  it("records that the agreement was read before moving on, and stays put if that fails", async () => {
    api.recordReview.mockRejectedValueOnce(new Error("The terms changed. Please review the latest version before signing"));
    renderDialog();
    fireEvent.click(readBox());
    fireEvent.click(continueButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("The terms changed. Please review the latest version before signing");
    expect(api.recordReview).toHaveBeenCalledWith(AGREEMENT_ID, 2);
    expect(screen.queryByLabelText("Your full legal name")).not.toBeInTheDocument();

    fireEvent.click(continueButton());
    expect(await screen.findByLabelText("Your full legal name")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("sign dialog: step 2, name and consent", () => {
  async function toNameStep() {
    renderDialog();
    fireEvent.click(readBox());
    fireEvent.click(continueButton());
    await screen.findByLabelText("Your full legal name");
  }

  it("needs a real full name and the consent tick before a code can be asked for", async () => {
    await toNameStep();
    expect(codeButton()).toBeDisabled();

    fireEvent.change(nameInput(), { target: { value: "Priya" } });
    fireEvent.click(consentBox());
    expect(codeButton()).toBeDisabled();                       // one name is not a full legal name
    fireEvent.blur(nameInput());
    expect(screen.getByText("Type your full legal name: first and last name")).toBeInTheDocument();

    fireEvent.change(nameInput(), { target: { value: "Priya Nair" } });
    expect(codeButton()).toBeEnabled();

    fireEvent.click(consentBox());                              // untick
    expect(codeButton()).toBeDisabled();
  });

  it("refuses names with digits or characters the signed PDF cannot show", async () => {
    await toNameStep();
    fireEvent.click(consentBox());
    for (const bad of ["Priya 2 Nair", "علی خان", "a@b.com Nair"]) {
      fireEvent.change(nameInput(), { target: { value: bad } });
      fireEvent.blur(nameInput());
      expect(codeButton()).toBeDisabled();
      expect(screen.getByText(/Use the letters of your name only/)).toBeInTheDocument();
    }
  });

  it("states exactly what the person agrees to, and that this is not a certificate-based signature", async () => {
    await toNameStep();
    expect(screen.getByText(
      'I have read version 2 of the agreement for "SkillSwap" in full and I agree to sign it electronically. I understand that typing my full legal name and confirming my email with a one-time code has the same effect as signing on paper.')).toBeInTheDocument();
    expect(screen.getByText(/not a certificate-based digital signature/)).toBeInTheDocument();
  });

  it("asks for the code and shows where it was sent, never the code itself", async () => {
    await toNameStep();
    fireEvent.change(nameInput(), { target: { value: "Priya Nair" } });
    fireEvent.click(consentBox());
    fireEvent.click(codeButton());
    expect(await screen.findByTestId("sent-to")).toHaveTextContent("pr******@demo.pitchbridge.test");
    expect(api.sendSigningCode).toHaveBeenCalledWith(AGREEMENT_ID, 2);
    expect(screen.getByText(/It works for 10 minutes and only for signing this version/)).toBeInTheDocument();
  });

  it("shows why a code could not be sent, and stays on the name step", async () => {
    api.sendSigningCode.mockRejectedValueOnce(new SigningError("Email codes are not set up on this server yet, so the agreement cannot be signed.", "email_not_configured"));
    await toNameStep();
    fireEvent.change(nameInput(), { target: { value: "Priya Nair" } });
    fireEvent.click(consentBox());
    fireEvent.click(codeButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("Email codes are not set up on this server yet");
    expect(screen.queryByTestId("sent-to")).not.toBeInTheDocument();
    expect(nameInput()).toHaveValue("Priya Nair");
  });
});

describe("sign dialog: step 3, verify and sign", () => {
  it("cannot be signed until all six digits are in", async () => {
    renderDialog();
    await toCodeStep();
    expect(signButton()).toBeDisabled();
    fireEvent.change(codeInput(), { target: { value: "48291" } });
    expect(signButton()).toBeDisabled();
    fireEvent.change(codeInput(), { target: { value: "482915" } });
    expect(signButton()).toBeEnabled();
  });

  it("says where to find the code when the server is in test mode, and says nothing about it otherwise", async () => {
    const first = renderDialog();
    await toCodeStep();
    expect(screen.queryByTestId("test-mode")).not.toBeInTheDocument();
    first.unmount();

    api.sendSigningCode.mockResolvedValue({ ...sent, testMode: true });
    renderDialog();
    await toCodeStep();
    const note = screen.getByTestId("test-mode");
    expect(note).toHaveTextContent("Test mode: no email was sent.");
    expect(note).toHaveTextContent("Edge Functions > agreement-signing > Logs");
    expect(note).toHaveTextContent("SIGNING_TEST_MODE");
  });

  it("only takes digits: letters are refused", async () => {
    renderDialog();
    await toCodeStep();
    fireEvent.change(codeInput(), { target: { value: "48a291" } });
    expect(codeInput()).toHaveValue("");
    expect(signButton()).toBeDisabled();
    fireEvent.change(codeInput(), { target: { value: "482915" } });
    expect(codeInput()).toHaveValue("482915");
    expect(signButton()).toBeEnabled();
  });

  it("checks the code, then signs with the tidied name, and reports the result", async () => {
    api.signAgreement.mockResolvedValue("executed");
    const { onSigned } = renderDialog();
    fireEvent.click(readBox());
    fireEvent.click(continueButton());
    fireEvent.change(await screen.findByLabelText("Your full legal name"), { target: { value: "  Priya   Nair " } });
    fireEvent.click(consentBox());
    fireEvent.click(codeButton());
    await screen.findByTestId("sent-to");
    fireEvent.change(codeInput(), { target: { value: "482915" } });
    fireEvent.click(signButton());

    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("executed"));
    expect(api.verifySigningCode).toHaveBeenCalledWith(AGREEMENT_ID, 2, "482915");
    expect(api.signAgreement).toHaveBeenCalledWith(AGREEMENT_ID, 2, "Priya Nair", true);
    expect(api.verifySigningCode.mock.invocationCallOrder[0]).toBeLessThan(api.signAgreement.mock.invocationCallOrder[0]);
  });

  it("does not sign when the code is wrong, says how many tries are left, and clears the box", async () => {
    api.verifySigningCode.mockRejectedValueOnce(new SigningError("That code is not correct", "wrong_code", 3));
    const { onSigned } = renderDialog();
    await toCodeStep();
    fireEvent.change(codeInput(), { target: { value: "000000" } });
    fireEvent.click(signButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("That code is not correct. 3 tries left.");
    expect(api.signAgreement).not.toHaveBeenCalled();
    expect(onSigned).not.toHaveBeenCalled();
    expect(codeInput()).toHaveValue("");
  });

  it("says '1 try left' in the singular", async () => {
    api.verifySigningCode.mockRejectedValueOnce(new SigningError("That code is not correct", "wrong_code", 1));
    renderDialog();
    await toCodeStep();
    fireEvent.change(codeInput(), { target: { value: "000000" } });
    fireEvent.click(signButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("1 try left.");
  });

  it.each([["locked", "Too many wrong tries. Ask for a new code"], ["expired", "That code has expired. Ask for a new one"]])(
    "clears the box and tells the person to ask again when the code is %s", async (code, message) => {
      api.verifySigningCode.mockRejectedValueOnce(new SigningError(message, code));
      renderDialog();
      await toCodeStep();
      fireEvent.change(codeInput(), { target: { value: "123456" } });
      fireEvent.click(signButton());
      expect(await screen.findByRole("alert")).toHaveTextContent(message);
      expect(codeInput()).toHaveValue("");
      expect(api.signAgreement).not.toHaveBeenCalled();
    });

  it("when the email is verified but signing then fails, a second try only signs: the code is not asked for again", async () => {
    api.signAgreement.mockRejectedValueOnce(new Error("The terms changed. Please review the latest version before signing"));
    const { onSigned } = renderDialog();
    await toCodeStep();
    fireEvent.change(codeInput(), { target: { value: "482915" } });
    fireEvent.click(signButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("The terms changed");
    expect(screen.getByRole("button", { name: "Sign version 2" })).toBeEnabled();    // no longer "Verify and sign"

    fireEvent.click(screen.getByRole("button", { name: "Sign version 2" }));
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("draft"));
    expect(api.verifySigningCode).toHaveBeenCalledTimes(1);
    expect(api.signAgreement).toHaveBeenCalledTimes(2);
  });

  it("makes the person wait a minute before another code, then lets them ask", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderDialog();
    await toCodeStep();
    const again = () => screen.getByRole("button", { name: /Send a new code/ });
    expect(again()).toBeDisabled();
    expect(again()).toHaveTextContent("Send a new code in 60s");
    for (let i = 0; i < 30; i++) act(() => { vi.advanceTimersByTime(1000); });   // one second at a time, as the clock runs
    expect(again()).toHaveTextContent("in 30s");
    for (let i = 0; i < 30; i++) act(() => { vi.advanceTimersByTime(1000); });
    expect(again()).toBeEnabled();
    expect(again()).toHaveTextContent("Send a new code");

    api.sendSigningCode.mockResolvedValueOnce({ ...sent, sentTo: "pr******@demo.pitchbridge.test" });
    fireEvent.click(again());
    await waitFor(() => expect(api.sendSigningCode).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(again()).toBeDisabled());     // the wait starts over
  });

  it("lets the person go back and change their name", async () => {
    renderDialog();
    await toCodeStep();
    fireEvent.click(screen.getByRole("button", { name: "Change my name" }));
    expect(await screen.findByLabelText("Your full legal name")).toHaveValue("Priya Nair");
  });
});

describe("sign dialog: leaving and starting over", () => {
  it("can be cancelled at any step without signing", async () => {
    const { onClose, onSigned } = renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
    expect(onSigned).not.toHaveBeenCalled();
    expect(api.signAgreement).not.toHaveBeenCalled();
  });

  it("asks everything again for a new version, instead of carrying anything over", async () => {
    const { rerender } = renderDialog();
    await toCodeStep();
    fireEvent.change(codeInput(), { target: { value: "482915" } });

    rerender(<SignAgreementDialog agreement={pendingAgreement({ version: 3 })} otherName="Tahrem Khan" onSigned={() => {}} onClose={() => {}} />);
    expect(screen.getByText("$40,000 for 9% equity for SkillSwap. Version 3.")).toBeInTheDocument();
    expect(screen.getByLabelText(/I have read the whole of version 3/)).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    expect(screen.queryByTestId("sent-to")).not.toBeInTheDocument();
  });

  it("cannot be dismissed or repeated while it is working", async () => {
    let finish: (v: string) => void = () => {};
    api.signAgreement.mockReturnValue(new Promise<string>(resolve => { finish = resolve; }));
    const { onClose, onSigned } = renderDialog();
    await toCodeStep();
    fireEvent.change(codeInput(), { target: { value: "482915" } });
    fireEvent.click(signButton());
    await waitFor(() => expect(api.signAgreement).toHaveBeenCalled());

    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(signButton()).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).not.toHaveBeenCalled();
    expect(api.signAgreement).toHaveBeenCalledTimes(1);

    await act(async () => { finish("draft"); });
    expect(onSigned).toHaveBeenCalledWith("draft");
  });

  it("shows nothing when there is no agreement", () => {
    renderDialog({ agreement: null });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
