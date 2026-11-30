import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";

// Public entrepreneur microsite. The page address, skills, experience and so on live in
// entrepreneur_microsites; the name, photo, headline, bio, company, website and location are reused
// from profiles (edited on /app/profile) and the ideas from ideas. Nothing private is read here.

export const MICROSITE_BASE_PATH = "/entrepreneurs";

export const MAX_SKILLS = 20;
export const MAX_SKILL_LENGTH = 40;
export const MAX_EXPERIENCE = 15;
export const MAX_EDUCATION = 10;
export const MAX_ACHIEVEMENTS = 15;
export const SLUG_MIN = 3;
export const SLUG_MAX = 40;

// type aliases (not interfaces) so they can be stored in a jsonb column without a cast.
export type ExperienceItem = { role: string; organization: string; start_year: string; end_year: string; description: string };
export type EducationItem = { school: string; degree: string; field: string; start_year: string; end_year: string };
export type AchievementItem = { title: string; description: string };

export type MicrositeForm = {
  slug: string;
  is_published: boolean;
  skills: string[];
  experience: ExperienceItem[];
  education: EducationItem[];
  achievements: AchievementItem[];
  company_role: string;
  company_industry: string;
  company_description: string;
  linkedin_url: string;
};

export type PublicProfile = {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  headline: string | null;
  bio: string | null;
  company: string | null;
  website: string | null;
  location: string | null;
};

export type PublicIdea = {
  id: string;
  title: string;
  tagline: string | null;
  category: string | null;
  stage: string | null;
  funding_target: number;
  funding_raised: number;
  cover_image_url: string | null;
  views_count: number;
  // "individual" or "company"; company pitches get their company name added after loading.
  presenter_type?: string | null;
  company_name?: string | null;
};

export type PublicMicrosite = MicrositeForm & { user_id: string };

export const emptyExperience = (): ExperienceItem => ({ role: "", organization: "", start_year: "", end_year: "", description: "" });
export const emptyEducation = (): EducationItem => ({ school: "", degree: "", field: "", start_year: "", end_year: "" });
export const emptyAchievement = (): AchievementItem => ({ title: "", description: "" });

export const micrositePath = (slug: string) => `${MICROSITE_BASE_PATH}/${slug}`;
export const micrositeUrl = (slug: string, origin = typeof window !== "undefined" ? window.location.origin : "") =>
  `${origin}${micrositePath(slug)}`;

// ---------- page address ----------

// "Tahreem Nisa" -> "tahreem-nisa". Always returns something that passes validateSlug.
export const slugify = (text: string | null | undefined): string => {
  const base = (text ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX)
    .replace(/-+$/g, "");
  if (base.length >= SLUG_MIN) return base;
  return base ? `${base}-founder`.slice(0, SLUG_MAX) : "founder";
};

// Used when an address is already taken: "tahreem-nisa" -> "tahreem-nisa-4f2a".
export const withSuffix = (slug: string, suffix = Math.random().toString(36).slice(2, 6)): string =>
  `${slug.slice(0, SLUG_MAX - 5).replace(/-+$/g, "")}-${suffix.toLowerCase().replace(/[^a-z0-9]/g, "").padEnd(4, "x").slice(0, 4)}`;

// Returns a message for the user, or null when the address is acceptable.
export const validateSlug = (slug: string): string | null => {
  if (slug.length < SLUG_MIN) return `Your page address needs at least ${SLUG_MIN} characters.`;
  if (slug.length > SLUG_MAX) return `Your page address can be at most ${SLUG_MAX} characters.`;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return "Use only lower-case letters, numbers and single hyphens in your page address.";
  return null;
};

// ---------- links ----------

// A link is only ever rendered when it is a plain web address. Anything else (javascript:, data:, mailto:...)
// returns null. A bare "example.com" is accepted and gets https://.
export const safeHttpUrl = (value: string | null | undefined): string | null => {
  const raw = (value ?? "").trim();
  if (!raw || raw.length > 2048) return null;
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw);
  if (hasScheme && !/^https?:\/\//i.test(raw)) return null;
  try {
    const url = new URL(hasScheme ? raw : `https://${raw}`);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (!url.hostname.includes(".")) return null;
    return url.href;
  } catch {
    return null;
  }
};

const isLinkedInHost = (host: string) => host === "linkedin.com" || host.endsWith(".linkedin.com");

// Empty is fine (no link). Otherwise it has to be a https LinkedIn address, which is what the database accepts.
export const normalizeLinkedIn = (value: string): { url: string | null; error?: string } => {
  const raw = value.trim();
  if (!raw) return { url: null };
  const href = safeHttpUrl(raw);
  if (!href) return { url: null, error: "Enter a valid LinkedIn link, for example https://www.linkedin.com/in/your-name" };
  const url = new URL(href);
  if (!isLinkedInHost(url.hostname.toLowerCase())) return { url: null, error: "The link must be a linkedin.com address." };
  url.protocol = "https:";
  return { url: url.href };
};

// ---------- years and periods ----------

export const isValidYear = (value: string) => value === "" || (/^\d{4}$/.test(value) && Number(value) >= 1900 && Number(value) <= 2100);

// "2019 - 2022", "2019 - Present", "2019", "" ; education leaves an open end blank instead of "Present".
export const formatPeriod = (start: string, end: string, openEnd: "Present" | "" = "Present"): string => {
  if (start && end) return start === end ? start : `${start} – ${end}`;
  if (start) return openEnd ? `${start} – ${openEnd}` : start;
  return end;
};

// ---------- reading what the database returns ----------

const text = (value: unknown, max = 1000): string => (typeof value === "string" ? value.trim().slice(0, max) : "");

const objects = (value: Json | unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter((v): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v)) : [];

// The database already enforces the shape, but the page still never trusts a stored value: anything
// unexpected becomes an empty string and empty entries are dropped.
export const readExperience = (value: unknown): ExperienceItem[] =>
  objects(value)
    .map(o => ({ role: text(o.role), organization: text(o.organization), start_year: text(o.start_year, 4), end_year: text(o.end_year, 4), description: text(o.description) }))
    .filter(i => i.role || i.organization || i.description);

export const readEducation = (value: unknown): EducationItem[] =>
  objects(value)
    .map(o => ({ school: text(o.school), degree: text(o.degree), field: text(o.field), start_year: text(o.start_year, 4), end_year: text(o.end_year, 4) }))
    .filter(i => i.school || i.degree || i.field);

export const readAchievements = (value: unknown): AchievementItem[] =>
  objects(value)
    .map(o => ({ title: text(o.title), description: text(o.description) }))
    .filter(i => i.title || i.description);

export const readSkills = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((s): s is string => typeof s === "string" && s.trim().length > 0).map(s => s.trim()).slice(0, MAX_SKILLS) : [];

type MicrositeRow = {
  user_id: string; slug: string; is_published: boolean; skills: unknown; experience: unknown; education: unknown; achievements: unknown;
  company_role: string | null; company_industry: string | null; company_description: string | null; linkedin_url: string | null;
};

export const rowToMicrosite = (row: MicrositeRow): PublicMicrosite => ({
  user_id: row.user_id,
  slug: row.slug,
  is_published: row.is_published,
  skills: readSkills(row.skills),
  experience: readExperience(row.experience),
  education: readEducation(row.education),
  achievements: readAchievements(row.achievements),
  company_role: row.company_role ?? "",
  company_industry: row.company_industry ?? "",
  company_description: row.company_description ?? "",
  linkedin_url: row.linkedin_url ?? "",
});

// ---------- preparing what the editor saves ----------

export const cleanSkills = (skills: string[]): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of skills) {
    const skill = raw.trim().replace(/\s+/g, " ").slice(0, MAX_SKILL_LENGTH);
    const key = skill.toLowerCase();
    if (!skill || seen.has(key)) continue;
    seen.add(key);
    out.push(skill);
  }
  return out.slice(0, MAX_SKILLS);
};

const trimAll = <T extends Record<string, string>>(item: T): T =>
  Object.fromEntries(Object.entries(item).map(([k, v]) => [k, v.trim()])) as T;
const isBlank = (item: Record<string, string>) => Object.values(item).every(v => v === "");

export const cleanExperience = (items: ExperienceItem[]): ExperienceItem[] => items.map(trimAll).filter(i => !isBlank(i)).slice(0, MAX_EXPERIENCE);
export const cleanEducation = (items: EducationItem[]): EducationItem[] => items.map(trimAll).filter(i => !isBlank(i)).slice(0, MAX_EDUCATION);
export const cleanAchievements = (items: AchievementItem[]): AchievementItem[] => items.map(trimAll).filter(i => !isBlank(i)).slice(0, MAX_ACHIEVEMENTS);

// Returns a message for the first problem, or null when the form can be saved.
export const validateMicrosite = (form: MicrositeForm): string | null => {
  const slugProblem = validateSlug(form.slug);
  if (slugProblem) return slugProblem;
  if (cleanSkills(form.skills).length > MAX_SKILLS) return `You can list up to ${MAX_SKILLS} skills.`;
  const periods: [string, { start_year: string; end_year: string }][] = [
    ...form.experience.map(i => ["experience", i] as [string, typeof i]),
    ...form.education.map(i => ["education", i] as [string, typeof i]),
  ];
  for (const [label, item] of periods) {
    if (!isValidYear(item.start_year.trim()) || !isValidYear(item.end_year.trim())) return `Years in your ${label} must be four digits, like 2021.`;
    if (item.start_year.trim() && item.end_year.trim() && Number(item.end_year) < Number(item.start_year)) return `An end year in your ${label} is before its start year.`;
  }
  return normalizeLinkedIn(form.linkedin_url).error ?? null;
};

// ---------- loading ----------

const PROFILE_COLUMNS = "id, full_name, avatar_url, headline, bio, company, website, location";
const IDEA_COLUMNS = "id, title, tagline, category, stage, funding_target, funding_raised, cover_image_url, views_count, presenter_type";

export type PublicMicrositeBundle = { site: PublicMicrosite; profile: PublicProfile | null; ideas: PublicIdea[] };

// Everything the public page shows. Column lists are explicit so a column added to these tables later is
// never shown by accident. Row level security returns the microsite only when it is published (or when the
// signed-in viewer is its owner, who is previewing), and the ideas query repeats the public-only filter so
// an owner previewing their page never sees their own drafts or private ideas there either.
export const loadPublicMicrosite = async (slug: string): Promise<PublicMicrositeBundle | null> => {
  const { data: row } = await supabase.from("entrepreneur_microsites").select("*").eq("slug", slug.toLowerCase()).maybeSingle();
  if (!row) return null;
  const [{ data: profile }, { data: ideas }] = await Promise.all([
    supabase.from("profiles").select(PROFILE_COLUMNS).eq("id", row.user_id).maybeSingle(),
    supabase.from("ideas").select(IDEA_COLUMNS).eq("user_id", row.user_id).eq("status", "published").eq("visibility", "public").order("created_at", { ascending: false }),
  ]);
  return { site: rowToMicrosite(row), profile: (profile as PublicProfile | null) ?? null, ideas: (ideas as PublicIdea[] | null) ?? [] };
};
