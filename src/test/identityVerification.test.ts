/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  badgeShowing, canPublishWith, CONSENT_TEXT, formatCnic, forgetVerifiedEntrepreneurs, identityErrorMessage, isPublishBlockedError,
  isVerifiedEntrepreneur, loadMyVerification, MAX_PHOTO_BYTES, NOT_SUBMITTED, submitIdentityVerification, validateCnic,
  validateIdentityForm, validateLegalName, validatePhoto,
} from "@/lib/identityVerification";

const ME = "11111111-1111-4111-8111-111111111111";

const db = vi.hoisted(() => ({
  row: null as any,
  error: null as any,
  calls: [] as { table: string; method: string; args: any[] }[],
  rpc: [] as [string, any][],
  rpcResult: {} as Record<string, { data?: any; error?: any } | (() => never)>,
}));
const builder = (table: string): any =>
  new Proxy({}, {
    get: (_t, prop) => {
      if (prop === "then") return (resolve: any) => resolve({ data: db.row, error: db.error });
      return (...args: any[]) => { db.calls.push({ table, method: String(prop), args }); return builder(table); };
    },
  });
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => builder(table),
    rpc: (name: string, args: any) => {
      db.rpc.push([name, args]);
      const r = db.rpcResult[name];
      if (typeof r === "function") return r();
      return Promise.resolve(r ?? { data: null, error: null });
    },
  },
}));
const uploads = vi.hoisted(() => ({ calls: [] as any[], fail: null as null | Error }));
vi.mock("@/lib/storageUpload", async importOriginal => ({
  ...(await importOriginal<typeof import("@/lib/storageUpload")>()),
  uploadWithProgress: vi.fn(async (opts: any) => {
    uploads.calls.push(opts);
    if (uploads.fail) throw uploads.fail;
    opts.onProgress?.(1);
  }),
}));

const photo = (name = "front.jpg", type = "image/jpeg", size = 200_000) => new File([new Uint8Array(size)], name, { type });
const fullForm = () => ({
  legalName: "  Tahreem   Nisa ", cnic: "35202-1234567-1", consent: true,
  photos: { front: photo("f.jpg"), back: photo("b.png", "image/png"), selfie: photo("s.webp", "image/webp") },
});

beforeEach(() => {
  db.row = null; db.error = null; db.calls = []; db.rpc = []; db.rpcResult = {};
  uploads.calls = []; uploads.fail = null;
  forgetVerifiedEntrepreneurs();
});

describe("identity form rules", () => {
  it("formats a CNIC number as it is typed and accepts only 13 digits", () => {
    expect(formatCnic("35202")).toBe("35202");
    expect(formatCnic("352021234")).toBe("35202-1234");
    expect(formatCnic("3520212345671")).toBe("35202-1234567-1");
    expect(formatCnic("35202-1234567-1999")).toBe("35202-1234567-1");
    expect(validateCnic("35202-1234567-1")).toBeNull();
    expect(validateCnic("3520212345671")).toBeNull();
    expect(validateCnic("35202-123456-1")).toMatch(/13-digit/);
    expect(validateCnic("35202-12345A7-1")).toMatch(/digits only/);
  });

  it("wants a legal name of letters, as on the CNIC", () => {
    expect(validateLegalName("Tahreem Nisa")).toBeNull();
    expect(validateLegalName("Muhammad Ali O'Neil-Khan Jr.")).toBeNull();
    expect(validateLegalName("Zoë Ångström")).toBeNull();
    expect(validateLegalName("Al")).toMatch(/full legal name/);
    expect(validateLegalName("Tahreem 2")).toMatch(/letters/);
    expect(validateLegalName("<script>")).toMatch(/letters/);
    expect(validateLegalName("a".repeat(101))).toMatch(/100 characters/);
  });

  it("accepts JPG, PNG and WebP photos up to 5 MB only", () => {
    expect(validatePhoto(photo(), "front")).toBeNull();
    expect(validatePhoto(null, "selfie")).toMatch(/yourself holding your CNIC/);
    expect(validatePhoto(photo("a.pdf", "application/pdf"), "front")).toMatch(/JPG, PNG or WebP/);
    expect(validatePhoto(photo("a.heic", "image/heic"), "front")).toMatch(/JPG, PNG or WebP/);
    expect(validatePhoto(photo("big.jpg", "image/jpeg", MAX_PHOTO_BYTES + 1), "back")).toMatch(/5 MB/);
    expect(validatePhoto(photo("empty.jpg", "image/jpeg", 0), "back")).toMatch(/empty/);
  });

  it("lists every problem of an incomplete form at once", () => {
    const errors = validateIdentityForm({ legalName: "", cnic: "123", photos: {}, consent: false });
    expect(Object.keys(errors).sort()).toEqual(["back", "cnic", "consent", "front", "legalName", "selfie"]);
    expect(validateIdentityForm(fullForm())).toEqual({});
  });

  it("asks for the same consent wording the database stores with each submission", () => {
    const sql = readFileSync(join(process.cwd(), "supabase/migrations/20261201090000_identity_verification.sql"), "utf8");
    expect(sql).toContain(`'${CONSENT_TEXT}'`);
  });
});

describe("status rules", () => {
  it("lets an entrepreneur publish once their identity is submitted, not before or after a rejection", () => {
    expect(canPublishWith("not_submitted")).toBe(false);
    expect(canPublishWith("pending")).toBe(true);
    expect(canPublishWith("verified")).toBe(true);
    expect(canPublishWith("rejected")).toBe(false);
  });

  it("shows the badge only while the profile still has the approved name (any case or spacing)", () => {
    const verified = { ...NOT_SUBMITTED, status: "verified" as const, verifiedName: "Tahreem Nisa" };
    expect(badgeShowing(verified, "  tahreem   NISA ")).toBe(true);
    expect(badgeShowing(verified, "Someone Famous")).toBe(false);
    expect(badgeShowing({ ...verified, status: "pending" }, "Tahreem Nisa")).toBe(false);
  });

  it("turns database and storage errors into plain messages", () => {
    expect(identityErrorMessage({ message: "PBID07: Enter your 13-digit CNIC number, for example 35202-1234567-1." }))
      .toBe("Enter your 13-digit CNIC number, for example 35202-1234567-1.");
    expect(identityErrorMessage(new Error("This file is larger than storage allows for this kind of material."))).toBe("Each photo can be at most 5 MB.");
    expect(identityErrorMessage(new Error("You can only upload files to your own pitches. Try signing in again."))).toMatch(/entrepreneur accounts/);
    expect(isPublishBlockedError({ message: "PBID20: Verify your identity before publishing a pitch." })).toBe(true);
    expect(isPublishBlockedError({ message: "duplicate key" })).toBe(false);
  });
});

describe("reading your own status", () => {
  it("reads only the owner's safe columns of their latest submission", async () => {
    db.row = { status: "pending", legal_name: "Tahreem Nisa", cnic_last4: "5671", submitted_at: "2026-11-30T10:00:00Z", reviewed_at: null, verified_name: null, rejection_reason: null };
    const v = await loadMyVerification(ME);
    expect(v).toMatchObject({ status: "pending", legalName: "Tahreem Nisa", cnicLast4: "5671" });
    const select = db.calls.find(c => c.method === "select");
    expect(select?.table).toBe("identity_verifications");
    expect(select?.args[0]).not.toMatch(/cnic_number|cnic_hash|path|\*/);
    expect(db.calls).toContainEqual({ table: "identity_verifications", method: "eq", args: ["user_id", ME] });
    expect(db.calls).toContainEqual({ table: "identity_verifications", method: "order", args: ["submitted_at", { ascending: false }] });
  });

  it("is 'not submitted' without a row, and fails loudly when the read fails", async () => {
    expect((await loadMyVerification(ME)).status).toBe("not_submitted");
    db.error = { message: "network down" };
    await expect(loadMyVerification(ME)).rejects.toThrow("network down");
  });
});

describe("submitting", () => {
  it("uploads the three photos into one new private folder, then records the submission with clean details", async () => {
    const progress: number[] = [];
    await submitIdentityVerification({ userId: ME, form: fullForm(), onProgress: p => progress.push(p) });
    expect(uploads.calls.map(c => c.bucket)).toEqual(["identity-documents", "identity-documents", "identity-documents"]);
    const paths = uploads.calls.map(c => c.path as string);
    const folder = paths[0].split("/")[1];
    expect(paths).toEqual([`${ME}/${folder}/front.jpg`, `${ME}/${folder}/back.png`, `${ME}/${folder}/selfie.webp`]);
    expect(uploads.calls.map(c => c.contentType)).toEqual(["image/jpeg", "image/png", "image/webp"]);
    expect(db.rpc).toEqual([["submit_identity_verification", {
      _legal_name: "Tahreem Nisa", _cnic: "3520212345671", _front_path: paths[0], _back_path: paths[1], _selfie_path: paths[2], _consent: true,
    }]]);
    expect(progress.at(-1)).toBe(1);
  });

  it("uses a different folder for every submission", async () => {
    await submitIdentityVerification({ userId: ME, form: fullForm() });
    await submitIdentityVerification({ userId: ME, form: fullForm() });
    expect(uploads.calls[0].path.split("/")[1]).not.toBe(uploads.calls[3].path.split("/")[1]);
  });

  it("checks the form before uploading anything", async () => {
    await expect(submitIdentityVerification({ userId: ME, form: { ...fullForm(), consent: false } })).rejects.toThrow(/Confirm/);
    expect(uploads.calls).toEqual([]);
    expect(db.rpc).toEqual([]);
  });

  it("names the photo that failed to upload and does not record a submission", async () => {
    uploads.fail = new Error("This file is larger than storage allows for this kind of material.");
    await expect(submitIdentityVerification({ userId: ME, form: fullForm() })).rejects.toThrow("Front of your CNIC: Each photo can be at most 5 MB.");
    expect(db.rpc).toEqual([]);
  });

  it("shows the database's reason when the submission is refused", async () => {
    db.rpcResult.submit_identity_verification = { data: null, error: { message: "PBID03: Your identity verification is already waiting for review." } };
    await expect(submitIdentityVerification({ userId: ME, form: fullForm() })).rejects.toThrow("Your identity verification is already waiting for review.");
  });
});

describe("Verified badge lookups", () => {
  const flush = () => new Promise(r => setTimeout(r, 5));

  it("answers every card on a page with one request, and remembers the answers", async () => {
    db.rpcResult.verified_entrepreneurs = { data: [{ user_id: "a", verified_at: "2026-11-30T12:00:00Z" }], error: null };
    const answers = await Promise.all(["a", "b", "a", "c"].map(isVerifiedEntrepreneur));
    expect(answers).toEqual([true, false, true, false]);
    expect(db.rpc).toEqual([["verified_entrepreneurs", { _user_ids: ["a", "b", "c"] }]]);
    expect(await isVerifiedEntrepreneur("b")).toBe(false);
    await flush();
    expect(db.rpc).toHaveLength(1);
  });

  it("shows no badge when the lookup fails, and asks again later", async () => {
    db.rpcResult.verified_entrepreneurs = { data: null, error: { message: "offline" } };
    expect(await isVerifiedEntrepreneur("a")).toBe(false);
    db.rpcResult.verified_entrepreneurs = { data: [{ user_id: "a" }], error: null };
    expect(await isVerifiedEntrepreneur("a")).toBe(true);
    expect(db.rpc).toHaveLength(2);
  });

  it("survives a client without rpc support (shows no badge)", async () => {
    db.rpcResult.verified_entrepreneurs = () => { throw new TypeError("rpc is not a function"); };
    expect(await isVerifiedEntrepreneur("a")).toBe(false);
  });
});
