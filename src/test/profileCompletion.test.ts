/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  BIO_MIN, GAP_INFO, gapsFromError, loadMyProfileCompletion, NAME_MIN, PROFILE_GAPS, profileGaps, profileLink, readGaps,
  safeAppPath, validateProfileForm, type ProfileFacts,
} from "@/lib/profileCompletion";

const rpc = vi.hoisted(() => ({ result: { data: null as any, error: null as any }, calls: [] as string[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: async (name: string) => { rpc.calls.push(name); return rpc.result; } },
}));

const complete: ProfileFacts = {
  fullName: "Tahreem Nisa",
  avatarUrl: "https://x.supabase.co/storage/v1/object/public/avatars/me/a.webp",
  bio: "I build tools that help students in Pakistan find paid work while they study.",
  skills: ["Product strategy"],
  education: [{ school: "LUMS" }],
  experience: [{ role: "Founder", organization: "SkillSwap" }],
  identity: "pending",
};

const SQL = readFileSync(join(process.cwd(), "supabase/migrations/20261203090000_entrepreneur_profile_gate.sql"), "utf8");

beforeEach(() => { rpc.result = { data: null, error: null }; rpc.calls = []; });

describe("what is required before publishing", () => {
  it("nothing is missing for a complete profile with a pending identity", () => {
    expect(profileGaps(complete)).toEqual([]);
  });

  it("a verified identity counts too, but not submitted or rejected does not", () => {
    expect(profileGaps({ ...complete, identity: "verified" })).toEqual([]);
    expect(profileGaps({ ...complete, identity: "not_submitted" })).toEqual(["identity"]);
    expect(profileGaps({ ...complete, identity: "rejected" })).toEqual(["identity"]);
  });

  it("lists every gap of an empty profile in the database's order", () => {
    expect(profileGaps({ fullName: "", avatarUrl: null, bio: null, skills: [], education: [], experience: [], identity: "not_submitted" }))
      .toEqual(PROFILE_GAPS);
  });

  it("needs a name of at least 3 characters and a bio of at least 50, ignoring spaces around them", () => {
    expect(profileGaps({ ...complete, fullName: "  Ab  " })).toEqual(["name"]);
    expect(profileGaps({ ...complete, bio: `  ${"x".repeat(BIO_MIN - 1)}  ` })).toEqual(["bio"]);
    expect(profileGaps({ ...complete, bio: "x".repeat(BIO_MIN) })).toEqual([]);
  });

  it("counts education only with a school, and experience only with a role and an organization", () => {
    expect(profileGaps({ ...complete, education: [{ school: " " }] })).toEqual(["education"]);
    expect(profileGaps({ ...complete, experience: [{ role: "Founder", organization: "" }] })).toEqual(["experience"]);
    expect(profileGaps({ ...complete, experience: [{ role: "", organization: "Acme" }, { role: "Intern", organization: "Acme" }] })).toEqual([]);
  });

  it("ignores blank skills", () => {
    expect(profileGaps({ ...complete, skills: ["  "] })).toEqual(["skills"]);
  });

  it("uses the same minimums and order as the database rule", () => {
    expect(SQL).toContain(`char_length(btrim(COALESCE(p.full_name, ''))) < ${NAME_MIN} THEN 'name'`);
    expect(SQL).toContain(`char_length(btrim(COALESCE(p.bio, ''))) < ${BIO_MIN} THEN 'bio'`);
    const order = PROFILE_GAPS.map(g => SQL.indexOf(`THEN '${g}' END`));
    expect(order.every(i => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(SQL).toContain("e.item ->> 'school'");
    expect(SQL).toContain("x.item ->> 'role'");
    expect(SQL).toContain("x.item ->> 'organization'");
    expect(SQL).toContain("v.status IN ('pending', 'verified')");
  });

  it("every gap has a label and a section", () => {
    for (const gap of PROFILE_GAPS) {
      expect(GAP_INFO[gap].label.length).toBeGreaterThan(5);
      expect(["personal", "professional", "identity"]).toContain(GAP_INFO[gap].section);
    }
  });
});

describe("reading the database's answers", () => {
  it("asks my_profile_completion and keeps only known items", async () => {
    rpc.result = { data: { complete: false, missing: ["photo", "something_new", "identity"] }, error: null };
    await expect(loadMyProfileCompletion()).resolves.toEqual({ complete: false, missing: ["photo", "identity"] });
    expect(rpc.calls).toEqual(["my_profile_completion"]);
  });

  it("reports a complete profile", async () => {
    rpc.result = { data: { complete: true, missing: [] }, error: null };
    await expect(loadMyProfileCompletion()).resolves.toEqual({ complete: true, missing: [] });
  });

  it("throws when the call fails or the answer is not understood", async () => {
    rpc.result = { data: null, error: { message: "permission denied for function my_profile_completion" } };
    await expect(loadMyProfileCompletion()).rejects.toThrow(/permission denied/);
    rpc.result = { data: "yes", error: null };
    await expect(loadMyProfileCompletion()).rejects.toThrow(/could not read/i);
  });

  it("reads the missing items from the publishing guard's error details", () => {
    expect(gapsFromError({ message: "PBID20: Complete your profile…", details: "missing: photo,bio,identity" })).toEqual(["photo", "bio", "identity"]);
    expect(gapsFromError({ message: "PBID20" })).toEqual([]);
    expect(gapsFromError(null)).toEqual([]);
  });

  it("readGaps accepts only arrays", () => {
    expect(readGaps("photo")).toEqual([]);
    expect(readGaps(["bio", "name"])).toEqual(["name", "bio"]);
  });
});

describe("links and the form", () => {
  it("links to the section of the first missing item and brings the user back", () => {
    expect(profileLink(["skills", "identity"], "/app/ideas/new")).toBe("/app/profile?section=professional&next=%2Fapp%2Fideas%2Fnew");
    expect(profileLink(["identity"])).toBe("/app/profile?section=identity");
    expect(profileLink()).toBe("/app/profile");
  });

  it("only follows addresses inside the app", () => {
    expect(safeAppPath("/app/ideas/new")).toBe("/app/ideas/new");
    expect(safeAppPath("//evil.example/app/")).toBeNull();
    expect(safeAppPath("https://evil.example")).toBeNull();
    expect(safeAppPath("/app//x")).toBeNull();
    expect(safeAppPath(null)).toBeNull();
  });

  const form = { fullName: "Tahreem Nisa", website: "", linkedin: "", education: [], experience: [] };
  const edu = (o: Record<string, string>) => ({ school: "", degree: "", field: "", start_year: "", end_year: "", ...o });
  const exp = (o: Record<string, string>) => ({ role: "", organization: "", start_year: "", end_year: "", description: "", ...o });

  it("accepts a form with only a valid name (the rest can be filled in later)", () => {
    expect(validateProfileForm(form)).toBeNull();
  });

  it("refuses a name that is not a legal name", () => {
    expect(validateProfileForm({ ...form, fullName: "T" })).toMatch(/full legal name/);
    expect(validateProfileForm({ ...form, fullName: "Tahreem 2" })).toMatch(/letters/);
  });

  it("refuses a website or LinkedIn link that is not a proper address", () => {
    expect(validateProfileForm({ ...form, website: "javascript:alert(1)" })).toMatch(/valid website/);
    expect(validateProfileForm({ ...form, linkedin: "https://example.com/me" })).toMatch(/linkedin\.com/);
    expect(validateProfileForm({ ...form, website: "tahreem.dev", linkedin: "linkedin.com/in/t" })).toBeNull();
  });

  it("refuses half-filled entries but lets blank ones through (they are dropped on save)", () => {
    expect(validateProfileForm({ ...form, education: [edu({ degree: "BSc" })] })).toMatch(/school or university/);
    expect(validateProfileForm({ ...form, experience: [exp({ role: "Founder" })] })).toMatch(/role and an organization/);
    expect(validateProfileForm({ ...form, education: [edu({})], experience: [exp({})] })).toBeNull();
  });

  it("checks years", () => {
    expect(validateProfileForm({ ...form, education: [edu({ school: "LUMS", start_year: "20" })] })).toMatch(/four digits/);
    expect(validateProfileForm({ ...form, experience: [exp({ role: "Founder", organization: "Acme", start_year: "2022", end_year: "2020" })] }))
      .toMatch(/before its start year/);
  });
});
