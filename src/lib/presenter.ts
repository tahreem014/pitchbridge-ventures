import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { AVATAR_BUCKET } from "@/lib/avatar";
import {
  AchievementItem, cleanAchievements, cleanEducation, cleanExperience, cleanSkills, EducationItem, ExperienceItem, isValidYear,
  readAchievements, readEducation, readExperience, readSkills, safeHttpUrl,
} from "@/lib/microsite";

// Who presents a pitch: the entrepreneur as an individual, or a company. ideas.presenter_type holds the
// choice; idea_presenters holds the public presenter profile shown on the pitch page. Everything here is
// public whenever the idea is public, so nothing confidential belongs in it (that stays in the detailed pitch).

export type PresenterType = Database["public"]["Enums"]["idea_presenter_type"];
export type CompanyStage = Database["public"]["Enums"]["company_stage"];
type PresenterRow = Database["public"]["Tables"]["idea_presenters"]["Row"];

export const PRESENTER_TYPES: { value: PresenterType; label: string; short: string; description: string }[] = [
  { value: "individual", label: "Individual entrepreneur", short: "Individual", description: "Present the idea under your own name, with your background and experience." },
  { value: "company", label: "Company", short: "Company", description: "Present the idea on behalf of an existing or newly established company." },
];

export type PresenterFilter = "all" | PresenterType;
export const PRESENTER_FILTERS: { value: PresenterFilter; label: string }[] = [
  { value: "all", label: "All presenters" },
  { value: "individual", label: "Individuals" },
  { value: "company", label: "Companies" },
];

export const COMPANY_STAGES: { value: CompanyStage; label: string }[] = [
  { value: "idea", label: "Idea stage" },
  { value: "startup", label: "Startup" },
  { value: "early_stage", label: "Early stage" },
  { value: "established", label: "Established" },
];

export const IDEA_STAGE_LABELS: Record<string, string> = {
  idea: "Idea", prototype: "Prototype", mvp: "MVP", early_revenue: "Early revenue", scaling: "Scaling",
};

export const companyStageLabel = (stage: string | null | undefined) => COMPANY_STAGES.find(s => s.value === stage)?.label ?? "";
export const ideaStageLabel = (stage: string | null | undefined) => (stage ? IDEA_STAGE_LABELS[stage] ?? stage.replace(/_/g, " ") : "");

// Anything that is not exactly "company" (including ideas from before this feature) is an individual pitch.
export const presenterTypeOf = (value: unknown): PresenterType => (value === "company" ? "company" : "individual");

export const MAX_INTRO = 2000;
export const MAX_COMPANY_NAME = 120;
export const MAX_COMPANY_INDUSTRY = 120;
export const MAX_COMPANY_TEXT = 2000;
export const MAX_WEBSITE = 300;
export const MAX_TEAM = 12;

export type TeamMember = { name: string; role: string; background: string };
export const emptyTeamMember = (): TeamMember => ({ name: "", role: "", background: "" });

export type PresenterForm = {
  // individual
  intro: string;
  skills: string[];
  experience: ExperienceItem[];
  education: EducationItem[];
  // both: personal achievements, or the company's achievements and progress
  achievements: AchievementItem[];
  // company
  company_name: string;
  company_logo_url: string;
  company_description: string;
  company_industry: string;
  company_stage: CompanyStage | "";
  company_business_model: string;
  company_products: string;
  company_website: string;
  founding_team: TeamMember[];
};

export const emptyPresenter = (): PresenterForm => ({
  intro: "", skills: [], experience: [], education: [], achievements: [],
  company_name: "", company_logo_url: "", company_description: "", company_industry: "", company_stage: "",
  company_business_model: "", company_products: "", company_website: "", founding_team: [],
});

// ---------- reading what the database returns ----------

const text = (value: unknown, max = 1000): string => (typeof value === "string" ? value.trim().slice(0, max) : "");
const objects = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter((v): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v)) : [];

export const readTeam = (value: unknown): TeamMember[] =>
  objects(value)
    .map(o => ({ name: text(o.name, 120), role: text(o.role, 120), background: text(o.background, 600) }))
    .filter(m => m.name || m.role || m.background)
    .slice(0, MAX_TEAM);

const isCompanyStage = (value: unknown): value is CompanyStage => COMPANY_STAGES.some(s => s.value === value);

// Never trusts a stored value: anything unexpected becomes empty, and empty list entries are dropped.
export const rowToPresenter = (row: Partial<PresenterRow> | null | undefined): PresenterForm => ({
  intro: text(row?.intro, MAX_INTRO),
  skills: readSkills(row?.skills),
  experience: readExperience(row?.experience),
  education: readEducation(row?.education),
  achievements: readAchievements(row?.achievements),
  company_name: text(row?.company_name, MAX_COMPANY_NAME),
  company_logo_url: safeHttpUrl(row?.company_logo_url) ?? "",
  company_description: text(row?.company_description, MAX_COMPANY_TEXT),
  company_industry: text(row?.company_industry, MAX_COMPANY_INDUSTRY),
  company_stage: isCompanyStage(row?.company_stage) ? row!.company_stage! : "",
  company_business_model: text(row?.company_business_model, MAX_COMPANY_TEXT),
  company_products: text(row?.company_products, MAX_COMPANY_TEXT),
  company_website: text(row?.company_website, MAX_WEBSITE),
  founding_team: readTeam(row?.founding_team),
});

// ---------- preparing what the editor saves ----------

export const cleanTeam = (items: TeamMember[]): TeamMember[] =>
  items
    .map(m => ({ name: m.name.trim(), role: m.role.trim(), background: m.background.trim() }))
    .filter(m => m.name || m.role || m.background)
    .slice(0, MAX_TEAM);

// Returns a message for the first problem, or null when the presenter can be saved.
export const validatePresenter = (type: PresenterType, form: PresenterForm): string | null => {
  if (type === "company") {
    const name = form.company_name.trim();
    if (name.length < 2) return "Enter the company's name.";
    if (name.length > MAX_COMPANY_NAME) return `The company name can be at most ${MAX_COMPANY_NAME} characters.`;
    const website = form.company_website.trim();
    if (website && (!safeHttpUrl(website) || website.length > MAX_WEBSITE)) return "Enter a valid company website, for example https://yourcompany.com";
    if (cleanTeam(form.founding_team).some(m => !m.name)) return "Each founding team member needs a name.";
    return null;
  }
  const periods: [string, { start_year: string; end_year: string }][] = [
    ...form.experience.map(i => ["experience", i] as [string, typeof i]),
    ...form.education.map(i => ["education", i] as [string, typeof i]),
  ];
  for (const [label, item] of periods) {
    if (!isValidYear(item.start_year.trim()) || !isValidYear(item.end_year.trim())) return `Years in your ${label} must be four digits, like 2021.`;
    if (item.start_year.trim() && item.end_year.trim() && Number(item.end_year) < Number(item.start_year)) return `An end year in your ${label} is before its start year.`;
  }
  return null;
};

// The company columns as stored, shared by a company pitch (idea_presenters) and a company page
// (company_microsites), which use the same column names. Achievements are stored separately by each.
export const companyColumns = (form: PresenterForm) => ({
  company_name: form.company_name.trim() || null,
  company_logo_url: safeHttpUrl(form.company_logo_url),
  company_description: form.company_description.trim() || null,
  company_industry: form.company_industry.trim() || null,
  company_stage: form.company_stage || null,
  company_business_model: form.company_business_model.trim() || null,
  company_products: form.company_products.trim() || null,
  company_website: safeHttpUrl(form.company_website),
  founding_team: cleanTeam(form.founding_team),
});

const NO_COMPANY: ReturnType<typeof companyColumns> = {
  company_name: null, company_logo_url: null, company_description: null, company_industry: null, company_stage: null,
  company_business_model: null, company_products: null, company_website: null, founding_team: [],
};

// The row to store. Only the chosen type's fields are kept, so what investors can read through the API is
// exactly what the page shows; achievements belong to whoever presents and are kept either way.
export const presenterPayload = (ideaId: string, type: PresenterType, form: PresenterForm) => {
  const company = type === "company";
  return {
    idea_id: ideaId,
    intro: company ? null : form.intro.trim() || null,
    skills: company ? [] : cleanSkills(form.skills),
    experience: company ? [] : cleanExperience(form.experience),
    education: company ? [] : cleanEducation(form.education),
    achievements: cleanAchievements(form.achievements),
    ...(company ? companyColumns(form) : NO_COMPANY),
  };
};

// ---------- reusing what the entrepreneur already wrote ----------

export type ProfileSource = {
  bio?: string | null;
  headline?: string | null;
  microsite?: { skills?: unknown; experience?: unknown; education?: unknown; achievements?: unknown } | null;
};

// Fills only what is still empty from the profile and microsite, so nothing typed is ever overwritten.
export const fillFromProfile = (form: PresenterForm, source: ProfileSource): PresenterForm => ({
  ...form,
  intro: form.intro.trim() ? form.intro : text(source.bio, MAX_INTRO) || text(source.headline, MAX_INTRO),
  skills: form.skills.length ? form.skills : readSkills(source.microsite?.skills),
  experience: form.experience.length ? form.experience : readExperience(source.microsite?.experience),
  education: form.education.length ? form.education : readEducation(source.microsite?.education),
  achievements: form.achievements.length ? form.achievements : readAchievements(source.microsite?.achievements),
});

export const profileHasAnythingToFill = (form: PresenterForm, source: ProfileSource) =>
  JSON.stringify(fillFromProfile(form, source)) !== JSON.stringify(form);

const COMPANY_KEYS = [
  "company_name", "company_logo_url", "company_description", "company_industry", "company_stage",
  "company_business_model", "company_products", "company_website", "founding_team",
] as const;

// Copies another pitch's company details. Achievements come along only when none have been entered here.
export const copyCompany = (form: PresenterForm, from: PresenterForm): PresenterForm => {
  const next: PresenterForm = { ...form };
  for (const key of COMPANY_KEYS) (next as Record<string, unknown>)[key] = from[key];
  if (!form.achievements.length) next.achievements = from.achievements;
  return next;
};

// ---------- what a page shows ----------

export const hasIndividualDetails = (p: PresenterForm) =>
  !!(p.intro || p.skills.length || p.experience.length || p.education.length || p.achievements.length);

export const hasCompanyDetails = (p: PresenterForm) =>
  !!(p.company_name || p.company_description || p.company_business_model || p.company_products || p.founding_team.length);

// ---------- loading ----------

export const loadPresenter = async (ideaId: string): Promise<PresenterForm | null> => {
  const { data } = await supabase.from("idea_presenters").select("*").eq("idea_id", ideaId).maybeSingle();
  return data ? rowToPresenter(data) : null;
};

type WithPresenter = { id: string; presenter_type?: string | null };
export type CompanyCardInfo = { company_name?: string | null; company_logo_url?: string | null };

// Adds the company name and logo to company pitches for cards and lists. Best effort: if the lookup fails,
// the ideas come back unchanged and the cards simply say "Company".
export const withCompanyNames = async <T extends WithPresenter>(ideas: T[]): Promise<(T & CompanyCardInfo)[]> => {
  const ids = ideas.filter(i => i.presenter_type === "company").map(i => i.id);
  if (!ids.length) return ideas;
  try {
    const { data, error } = await supabase.from("idea_presenters").select("idea_id, company_name, company_logo_url").in("idea_id", ids);
    if (error || !data) return ideas;
    const byIdea = new Map(data.map(r => [r.idea_id, r]));
    return ideas.map(i => {
      const row = byIdea.get(i.id);
      return row ? { ...i, company_name: text(row.company_name, MAX_COMPANY_NAME) || null, company_logo_url: safeHttpUrl(row.company_logo_url) } : i;
    });
  } catch {
    return ideas;
  }
};

// ---------- companies on the public microsite ----------

export const MICROSITE_COMPANY_COLUMNS = "idea_id, company_name, company_logo_url, company_industry, company_stage, company_website, company_description";

export type PublicCompany = {
  name: string;
  logo_url: string | null;
  industry: string;
  stage: CompanyStage | "";
  website: string | null;
  description: string;
  ideas: { id: string; title: string }[];
  // The address of the company's own public page, when it has a published one.
  slug?: string | null;
  tagline?: string;
};

// One entry per company (matched by name, ignoring case), in the order of the ideas (newest first), so the
// newest pitch's details describe the company; any detail it lacks is taken from an older pitch.
export const groupCompanies = (
  rows: Partial<PresenterRow>[],
  ideas: { id: string; title: string; presenter_type?: string | null }[],
): PublicCompany[] => {
  const byIdea = new Map(rows.filter(r => r.idea_id).map(r => [r.idea_id!, r]));
  const companies = new Map<string, PublicCompany>();
  for (const idea of ideas) {
    if (idea.presenter_type !== "company") continue;
    const row = byIdea.get(idea.id);
    const name = text(row?.company_name, MAX_COMPANY_NAME);
    if (!row || !name) continue;
    const key = name.toLowerCase();
    const company = companies.get(key) ?? {
      name, logo_url: null, industry: "", stage: "", website: null, description: "", ideas: [],
    };
    company.logo_url ??= safeHttpUrl(row.company_logo_url);
    company.industry ||= text(row.company_industry, MAX_COMPANY_INDUSTRY);
    company.stage ||= isCompanyStage(row.company_stage) ? row.company_stage : "";
    company.website ??= safeHttpUrl(row.company_website);
    company.description ||= text(row.company_description, MAX_COMPANY_TEXT);
    company.ideas.push({ id: idea.id, title: idea.title });
    companies.set(key, company);
  }
  return [...companies.values()];
};

// The company pitches on a public microsite: each idea gets its company name for its card, and the
// companies are grouped for the "Companies" section. Only explicit, public company columns are read, and
// row level security returns them only for ideas the visitor can already see. Best effort, like the cards.
export const loadMicrositeCompanies = async <T extends { id: string; title: string; presenter_type?: string | null }>(ideas: T[]) => {
  const ids = ideas.filter(i => i.presenter_type === "company").map(i => i.id);
  const none = { ideas: ideas as (T & CompanyCardInfo)[], companies: [] as PublicCompany[] };
  if (!ids.length) return none;
  try {
    const { data, error } = await supabase.from("idea_presenters").select(MICROSITE_COMPANY_COLUMNS).in("idea_id", ids);
    if (error || !data) return none;
    const byIdea = new Map(data.map(r => [r.idea_id, r]));
    return {
      ideas: ideas.map(i => {
        const row = byIdea.get(i.id);
        return row ? { ...i, company_name: text(row.company_name, MAX_COMPANY_NAME) || null } : i;
      }),
      companies: groupCompanies(data, ideas),
    };
  } catch {
    return none;
  }
};

// ---------- company logo ----------

export const COMPANY_LOGO_SIZE = 512;

// Scales a logo down to fit inside a square (never up, never cropped, transparency kept).
export const resizeToFit = async (file: Blob, size = COMPANY_LOGO_SIZE): Promise<Blob> => {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Image processing is not supported in this browser.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/webp", 0.9));
  if (!blob) throw new Error("Could not process that image.");
  return blob;
};

// Logos go in the existing public image bucket, inside the uploader's own folder (its storage policies
// already allow exactly that), under company-logos/. A new file name each time keeps caches honest.
export const companyLogoPath = (userId: string, type = "image/webp", now = Date.now()) =>
  `${userId}/company-logos/${now}.${type === "image/png" ? "png" : type === "image/jpeg" ? "jpg" : "webp"}`;

export const uploadCompanyLogo = async (userId: string, blob: Blob): Promise<string> => {
  // Browsers that cannot encode WebP hand back a PNG instead; the name follows what was really produced.
  const path = companyLogoPath(userId, blob.type);
  const { error } = await supabase.storage.from(AVATAR_BUCKET).upload(path, blob, { contentType: blob.type || "image/webp", cacheControl: "31536000" });
  if (error) throw error;
  return supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path).data.publicUrl;
};
