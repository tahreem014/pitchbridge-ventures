import { supabase } from "@/integrations/supabase/client";
import { EducationItem, ExperienceItem, isValidYear, normalizeLinkedIn, safeHttpUrl } from "@/lib/microsite";
import { validateLegalName, type VerificationStatus } from "@/lib/identityVerification";

// The entrepreneur profile & identity form that must be complete before a pitch can be published.
//
// The rule lives in the database (public.entrepreneur_profile_gaps in
// supabase/migrations/20261203090000_entrepreneur_profile_gate.sql) and is enforced there when a pitch is published.
// profileGaps() below repeats it so the form can show progress while typing; a test keeps the two in step.
// Nothing here is new data: the form writes to profiles, entrepreneur_microsites and identity_verifications.

export const NAME_MIN = 3;
export const BIO_MIN = 50;

export type ProfileGap = "name" | "photo" | "bio" | "skills" | "education" | "experience" | "identity";
export const PROFILE_GAPS: ProfileGap[] = ["name", "photo", "bio", "skills", "education", "experience", "identity"];

export type ProfileSection = "personal" | "professional" | "links" | "identity";

export const GAP_INFO: Record<ProfileGap, { label: string; section: ProfileSection }> = {
  name: { label: "Your full legal name", section: "personal" },
  photo: { label: "A profile photo", section: "personal" },
  bio: { label: `A professional introduction (at least ${BIO_MIN} characters)`, section: "personal" },
  skills: { label: "At least one skill", section: "professional" },
  education: { label: "Your education (at least one school or university)", section: "professional" },
  experience: { label: "Your work experience (at least one role and organization)", section: "professional" },
  identity: { label: "Identity verification (CNIC)", section: "identity" },
};

export const SECTION_IDS: Record<ProfileSection, string> = {
  personal: "profile-personal",
  professional: "profile-professional",
  links: "profile-links",
  identity: "profile-identity",
};

export const isProfileSection = (value: string | null | undefined): value is ProfileSection =>
  value === "personal" || value === "professional" || value === "links" || value === "identity";

const filled = (value: string | null | undefined) => (value ?? "").trim() !== "";

// Education counts with a school; work experience with a role and an organization (same as the database).
export const educationCounts = (item: Pick<EducationItem, "school">) => filled(item.school);
export const experienceCounts = (item: Pick<ExperienceItem, "role" | "organization">) => filled(item.role) && filled(item.organization);

export type ProfileFacts = {
  fullName: string | null | undefined;
  avatarUrl: string | null | undefined;
  bio: string | null | undefined;
  skills: string[];
  education: Pick<EducationItem, "school">[];
  experience: Pick<ExperienceItem, "role" | "organization">[];
  identity: VerificationStatus;
};

// What is still missing, in the same order as the database lists it.
export const profileGaps = (f: ProfileFacts): ProfileGap[] => {
  const gaps: ProfileGap[] = [];
  if ((f.fullName ?? "").trim().length < NAME_MIN) gaps.push("name");
  if (!filled(f.avatarUrl)) gaps.push("photo");
  if ((f.bio ?? "").trim().length < BIO_MIN) gaps.push("bio");
  if (!f.skills.some(filled)) gaps.push("skills");
  if (!f.education.some(educationCounts)) gaps.push("education");
  if (!f.experience.some(experienceCounts)) gaps.push("experience");
  if (f.identity !== "pending" && f.identity !== "verified") gaps.push("identity");
  return gaps;
};

// Unknown keys (from a newer database) are kept out rather than shown as raw text.
export const readGaps = (value: unknown): ProfileGap[] =>
  Array.isArray(value) ? PROFILE_GAPS.filter(gap => value.includes(gap)) : [];

export type ProfileCompletion = { complete: boolean; missing: ProfileGap[] };

// The signed-in user's completion as the database sees it (the same check that guards publishing).
export async function loadMyProfileCompletion(): Promise<ProfileCompletion> {
  const { data, error } = await supabase.rpc("my_profile_completion");
  if (error) throw new Error(error.message);
  const answer = data as { complete?: unknown; missing?: unknown } | null;
  if (!answer || typeof answer.complete !== "boolean") throw new Error("Could not read your profile completion.");
  const missing = readGaps(answer.missing);
  return { complete: answer.complete && missing.length === 0, missing };
}

// The publishing guard's error carries the missing items in its details ("missing: photo,bio").
export const gapsFromError = (err: unknown): ProfileGap[] => {
  const details = typeof err === "object" && err && "details" in err ? String((err as { details: unknown }).details ?? "") : "";
  const list = details.match(/missing:\s*([a-z,]+)/)?.[1];
  return list ? readGaps(list.split(",")) : [];
};

// ---------- the form ----------

export type ProfileFormInput = {
  fullName: string;
  website: string;
  linkedin: string;
  education: EducationItem[];
  experience: ExperienceItem[];
};

const blankEntry = (item: Record<string, string>) => Object.values(item).every(v => v.trim() === "");

// Returns a message for the first problem, or null when the form can be saved. Missing optional or not-yet-filled
// required items are fine here (progress shows them); only wrong or half-filled entries stop a save.
export const validateProfileForm = (f: ProfileFormInput): string | null => {
  const name = validateLegalName(f.fullName);
  if (name) return name;
  if (f.website.trim() && !safeHttpUrl(f.website)) return "Enter a valid website address, for example https://example.com";
  const linkedin = normalizeLinkedIn(f.linkedin).error;
  if (linkedin) return linkedin;
  for (const item of f.education) {
    if (blankEntry(item)) continue;
    if (!educationCounts(item)) return "Each education entry needs a school or university.";
  }
  for (const item of f.experience) {
    if (blankEntry(item)) continue;
    if (!experienceCounts(item)) return "Each work experience entry needs a role and an organization.";
  }
  const periods: [string, { start_year: string; end_year: string }][] = [
    ...f.experience.map(i => ["work experience", i] as [string, typeof i]),
    ...f.education.map(i => ["education", i] as [string, typeof i]),
  ];
  for (const [label, item] of periods) {
    const start = item.start_year.trim(), end = item.end_year.trim();
    if (!isValidYear(start) || !isValidYear(end)) return `Years in your ${label} must be four digits, like 2021.`;
    if (start && end && Number(end) < Number(start)) return `An end year in your ${label} is before its start year.`;
  }
  return null;
};

// Only places inside the app are followed after saving.
export const safeAppPath = (next: string | null | undefined) =>
  next && /^\/app\/[\w\-/?=&]*$/.test(next) && !next.includes("//") ? next : null;

// Where to send someone to fix the first missing item; `next` brings them back afterwards.
export const profileLink = (missing: ProfileGap[] = [], next?: string) => {
  const params = new URLSearchParams();
  if (missing.length) params.set("section", GAP_INFO[missing[0]].section);
  if (next) params.set("next", next);
  const query = params.toString();
  return `/app/profile${query ? `?${query}` : ""}`;
};
