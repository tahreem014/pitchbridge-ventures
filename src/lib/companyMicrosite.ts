import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import {
  cleanAchievements, normalizeLinkedIn, PublicIdea, PublicProfile, safeHttpUrl, slugify, validateSlug, withSuffix,
} from "@/lib/microsite";
import {
  companyColumns, emptyPresenter, MAX_COMPANY_NAME, PresenterForm, PublicCompany, rowToPresenter, validatePresenter,
} from "@/lib/presenter";

// Public company microsite. When an idea is pitched on behalf of a company, that company gets its own page at
// /companies/<slug>, next to the entrepreneur's personal page at /entrepreneurs/<slug>. The company details use
// the same fields (and the same editor) as a company pitch; the page adds an address, a publish switch, a
// tagline, the founding year, where the company is based and a LinkedIn page. A pitch belongs on a company's
// page when its company name matches the page's, ignoring case and surrounding spaces.

export const COMPANY_BASE_PATH = "/companies";
export const MAX_TAGLINE = 160;
export const MAX_HEADQUARTERS = 120;
export const FOUNDED_MIN = 1800;

type CompanyRow = Database["public"]["Tables"]["company_microsites"]["Row"];
type PresenterRow = Database["public"]["Tables"]["idea_presenters"]["Row"];

export type CompanyExtras = { tagline: string; founded_year: string; headquarters: string; linkedin_url: string };

export type CompanyPage = {
  // null until the page has been saved once.
  id: string | null;
  user_id: string;
  slug: string;
  is_published: boolean;
  // The company's details, in the same shape a company pitch uses (its individual fields stay empty).
  company: PresenterForm;
  extras: CompanyExtras;
};

export const emptyExtras = (): CompanyExtras => ({ tagline: "", founded_year: "", headquarters: "", linkedin_url: "" });

export const companyPath = (slug: string) => `${COMPANY_BASE_PATH}/${slug}`;
export const companyUrl = (slug: string, origin = typeof window !== "undefined" ? window.location.origin : "") =>
  `${origin}${companyPath(slug)}`;

// How a company is recognised across pitches and pages: the database's unique index uses lower(btrim(name)).
export const companyKey = (name: string | null | undefined) => (name ?? "").trim().toLowerCase();

const text = (value: unknown, max: number): string => (typeof value === "string" ? value.trim().slice(0, max) : "");

// ---------- reading what the database returns ----------

// Never trusts a stored value: rowToPresenter already cleans every company field and list.
export const rowToCompanyPage = (row: Partial<CompanyRow>): CompanyPage => ({
  id: row.id ?? null,
  user_id: row.user_id ?? "",
  slug: text(row.slug, 40),
  is_published: row.is_published === true,
  company: rowToPresenter(row),
  extras: {
    tagline: text(row.tagline, MAX_TAGLINE),
    founded_year: typeof row.founded_year === "number" && Number.isInteger(row.founded_year) ? String(row.founded_year) : "",
    headquarters: text(row.headquarters, MAX_HEADQUARTERS),
    linkedin_url: text(row.linkedin_url, 300),
  },
});

// A new page for a company, started from one of its pitches. It stays hidden until it is published.
export const newCompanyPage = (userId: string, company: PresenterForm, published = false): CompanyPage => ({
  id: null,
  user_id: userId,
  slug: slugify(company.company_name),
  is_published: published,
  company: { ...emptyPresenter(), ...pickCompany(company) },
  extras: emptyExtras(),
});

// Only the company part of a pitch's presenter details (and its achievements, which are the company's progress).
const COMPANY_FIELDS = [
  "company_name", "company_logo_url", "company_description", "company_industry", "company_stage",
  "company_business_model", "company_products", "company_website", "founding_team", "achievements",
] as const;
type CompanyFields = Pick<PresenterForm, (typeof COMPANY_FIELDS)[number]>;

export const pickCompany = (form: PresenterForm): CompanyFields =>
  Object.fromEntries(COMPANY_FIELDS.map(key => [key, form[key]])) as CompanyFields;

const isFilled = (value: unknown) => (Array.isArray(value) ? value.length > 0 : typeof value === "string" ? value.trim() !== "" : !!value);

// Brings a page up to date with a pitch that was just saved: whatever the pitch says replaces the page's
// value, and whatever the pitch leaves empty keeps the page's, so saving a pitch never erases page content.
export const mergeCompanyDetails = (page: PresenterForm, pitch: PresenterForm): PresenterForm => {
  const next: PresenterForm = { ...page };
  for (const key of COMPANY_FIELDS) {
    if (isFilled(pitch[key])) (next as Record<string, unknown>)[key] = pitch[key];
  }
  return next;
};

// ---------- checking and preparing what the editor saves ----------

export const validateFoundedYear = (value: string): string | null => {
  const year = value.trim();
  if (!year) return null;
  const thisYear = new Date().getFullYear();
  if (!/^\d{4}$/.test(year) || Number(year) < FOUNDED_MIN || Number(year) > thisYear) return `The founding year must be between ${FOUNDED_MIN} and ${thisYear}.`;
  return null;
};

// Returns a message for the first problem, or null when the page can be saved.
export const validateCompanyPage = (page: Pick<CompanyPage, "slug" | "company" | "extras">): string | null => {
  const slugProblem = validateSlug(page.slug);
  if (slugProblem) return slugProblem;
  const companyProblem = validatePresenter("company", page.company);
  if (companyProblem) return companyProblem;
  if (page.extras.tagline.trim().length > MAX_TAGLINE) return `The tagline can be at most ${MAX_TAGLINE} characters.`;
  if (page.extras.headquarters.trim().length > MAX_HEADQUARTERS) return `The location can be at most ${MAX_HEADQUARTERS} characters.`;
  return validateFoundedYear(page.extras.founded_year) ?? normalizeLinkedIn(page.extras.linkedin_url).error ?? null;
};

// The row to store. The company columns are prepared exactly as for a company pitch.
export const companyPagePayload = (userId: string, page: Pick<CompanyPage, "slug" | "is_published" | "company" | "extras">) => {
  const columns = companyColumns(page.company);
  const year = page.extras.founded_year.trim();
  return {
    user_id: userId,
    slug: page.slug,
    is_published: page.is_published,
    ...columns,
    company_name: columns.company_name ?? "",
    achievements: cleanAchievements(page.company.achievements),
    tagline: page.extras.tagline.trim() || null,
    founded_year: year ? Number(year) : null,
    headquarters: page.extras.headquarters.trim() || null,
    linkedin_url: normalizeLinkedIn(page.extras.linkedin_url).url,
  };
};

// Postgres reports a clash on the address (company_microsite_slug_unique) and on the owner's company name
// (company_microsites_owner_name) with the same code; the constraint name tells them apart.
export const isSlugClash = (error: { code?: string; message?: string } | null) =>
  !!error && error.code === "23505" && /slug/i.test(error.message ?? "");
export const isNameClash = (error: { code?: string; message?: string } | null) =>
  !!error && error.code === "23505" && /owner_name/i.test(error.message ?? "");

type SaveResult = { id: string; slug: string } | { error: { code?: string; message: string } };

// Saves a page. A generated address that someone else already uses is retried with a short suffix; an address
// the entrepreneur typed or saved before is never changed behind their back (the clash is reported instead).
export const saveCompanyPage = async (
  userId: string, page: Pick<CompanyPage, "id" | "slug" | "is_published" | "company" | "extras">, slugLocked: boolean,
): Promise<SaveResult> => {
  let slug = page.slug;
  let error: { code?: string; message: string } | null = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const payload = companyPagePayload(userId, { ...page, slug });
    const result = page.id
      ? await supabase.from("company_microsites").update(payload).eq("id", page.id).select("id, slug").single()
      : await supabase.from("company_microsites").insert(payload).select("id, slug").single();
    error = result.error;
    if (!error && result.data) return { id: result.data.id, slug: result.data.slug };
    if (!isSlugClash(error) || slugLocked) break;
    slug = withSuffix(page.slug);
  }
  return { error: error ?? { message: "The page could not be saved." } };
};

// ---------- keeping a company's page in step with its pitches ----------

export type CompanyPageSync = { slug: string; published: boolean; created: boolean; name: string };

// Runs after a company pitch is saved. The company gets a page if it has none yet: published straight away
// when the pitch itself is public (the page then shows only what the pitch already shows), hidden otherwise.
// An existing page is brought up to date with the pitch's company details (never erasing anything, never
// changing whether it is published). When the company was renamed in this pitch and no other pitch still uses
// the old name, its page follows the new name instead of a second page being created.
export const syncCompanyPage = async (opts: {
  userId: string; company: PresenterForm; previousName?: string | null; publishIfNew: boolean;
}): Promise<{ page: CompanyPageSync | null; error?: string }> => {
  const { userId, company, previousName, publishIfNew } = opts;
  const name = company.company_name.trim();
  if (name.length < 2) return { page: null };
  try {
    const { data, error } = await supabase.from("company_microsites").select("*").eq("user_id", userId);
    if (error) return { page: null, error: error.message };
    const pages = (Array.isArray(data) ? data : []).map(rowToCompanyPage);
    let target = pages.find(p => companyKey(p.company.company_name) === companyKey(name));

    const oldKey = companyKey(previousName);
    if (!target && oldKey && oldKey !== companyKey(name)) {
      const old = pages.find(p => companyKey(p.company.company_name) === oldKey);
      if (old && !(await companyStillPitched(userId, oldKey))) target = old;
    }

    if (target) {
      const merged = { ...target, company: { ...mergeCompanyDetails(target.company, company), company_name: name } };
      const saved = await saveCompanyPage(userId, merged, true);
      if ("error" in saved) return { page: null, error: saved.error.message };
      return { page: { slug: saved.slug, published: target.is_published, created: false, name } };
    }

    const created = await saveCompanyPage(userId, newCompanyPage(userId, company, publishIfNew), false);
    if ("error" in created) return { page: null, error: created.error.message };
    return { page: { slug: created.slug, published: publishIfNew, created: true, name } };
  } catch (err) {
    return { page: null, error: err instanceof Error ? err.message : "Unknown error" };
  }
};

// Whether any of the entrepreneur's company pitches still uses this company name.
const companyStillPitched = async (userId: string, key: string): Promise<boolean> => {
  const { data: ideas } = await supabase.from("ideas").select("id").eq("user_id", userId).eq("presenter_type", "company");
  const ids = (Array.isArray(ideas) ? ideas : []).map(i => i.id);
  if (!ids.length) return false;
  const { data: rows } = await supabase.from("idea_presenters").select("idea_id, company_name").in("idea_id", ids);
  // When the lookup fails, assume it is still in use: a second page is better than taking over a page.
  if (!Array.isArray(rows)) return true;
  return rows.some(r => companyKey(r.company_name) === key);
};

// ---------- the entrepreneur's companies (editor) ----------

export type CompanyPitch = { id: string; title: string; status: string | null; visibility: string | null };

export type MyCompany = {
  key: string;
  name: string;
  // The company's page, or null when it has none yet.
  page: CompanyPage | null;
  // The pitches presented on behalf of this company, newest first.
  pitches: CompanyPitch[];
  // The newest pitch's company details, used to start a page.
  latest: PresenterForm | null;
};

// One entry per company: every page the entrepreneur has, plus every company they pitch for that has no page.
export const groupMyCompanies = (
  pageRows: Partial<CompanyRow>[],
  ideas: (CompanyPitch & { updated_at?: string | null })[],
  presenterRows: Partial<PresenterRow>[],
): MyCompany[] => {
  const companies = new Map<string, MyCompany>();
  for (const row of pageRows) {
    const page = rowToCompanyPage(row);
    const key = companyKey(page.company.company_name);
    if (!key) continue;
    companies.set(key, { key, name: page.company.company_name, page, pitches: [], latest: null });
  }
  const byIdea = new Map(presenterRows.filter(r => r.idea_id).map(r => [r.idea_id!, r]));
  for (const idea of ideas) {
    const presenter = byIdea.get(idea.id);
    const name = text(presenter?.company_name, MAX_COMPANY_NAME);
    if (!presenter || !name) continue;
    const key = companyKey(name);
    const entry = companies.get(key) ?? { key, name, page: null, pitches: [], latest: null };
    entry.pitches.push({ id: idea.id, title: idea.title, status: idea.status ?? null, visibility: idea.visibility ?? null });
    entry.latest ??= rowToPresenter(presenter);
    companies.set(key, entry);
  }
  return [...companies.values()];
};

export const loadMyCompanies = async (userId: string): Promise<MyCompany[]> => {
  const [{ data: pages }, { data: ideas }] = await Promise.all([
    supabase.from("company_microsites").select("*").eq("user_id", userId).order("created_at", { ascending: true }),
    supabase.from("ideas").select("id, title, status, visibility, updated_at").eq("user_id", userId).eq("presenter_type", "company")
      .order("updated_at", { ascending: false }),
  ]);
  const ideaList = Array.isArray(ideas) ? ideas : [];
  let presenters: Partial<PresenterRow>[] = [];
  if (ideaList.length) {
    const { data } = await supabase.from("idea_presenters").select("*").in("idea_id", ideaList.map(i => i.id));
    presenters = Array.isArray(data) ? data : [];
  }
  return groupMyCompanies(Array.isArray(pages) ? pages : [], ideaList, presenters);
};

// ---------- the public page ----------

const PAGE_COLUMNS =
  "id, user_id, slug, is_published, company_name, tagline, company_logo_url, company_description, company_industry, company_stage, company_business_model, company_products, company_website, linkedin_url, founded_year, headquarters, founding_team, achievements";
const IDEA_COLUMNS = "id, title, tagline, category, stage, funding_target, funding_raised, cover_image_url, views_count, presenter_type";

export type CompanyRepresentative = Pick<PublicProfile, "id" | "full_name" | "avatar_url" | "headline">;
export type PublicCompanyBundle = {
  page: CompanyPage;
  representative: CompanyRepresentative | null;
  // The address of the representing entrepreneur's own page, when it is published.
  founderSlug: string | null;
  ideas: PublicIdea[];
};

// Keeps the ideas that were pitched for this company and gives each its company name for the card.
export const ideasOfCompany = <T extends { id: string }>(ideas: T[], presenters: Partial<PresenterRow>[], name: string): (T & { company_name: string })[] => {
  const key = companyKey(name);
  const names = new Map(presenters.filter(r => r.idea_id).map(r => [r.idea_id!, text(r.company_name, MAX_COMPANY_NAME)]));
  return ideas.flatMap(i => {
    const ideaCompany = names.get(i.id);
    return ideaCompany && companyKey(ideaCompany) === key ? [{ ...i, company_name: ideaCompany }] : [];
  });
};

// Everything the public page shows. Column lists are explicit so a column added later is never shown by
// accident. Row level security returns the page only when it is published (or to its entrepreneur, who is
// previewing), and the ideas query repeats the public-only filter so a preview never shows drafts either.
export const loadPublicCompanyPage = async (slug: string): Promise<PublicCompanyBundle | null> => {
  const { data: row } = await supabase.from("company_microsites").select(PAGE_COLUMNS).eq("slug", slug.toLowerCase()).maybeSingle();
  if (!row) return null;
  const page = rowToCompanyPage(row);
  const [{ data: profile }, { data: founder }, { data: ideas }] = await Promise.all([
    supabase.from("profiles").select("id, full_name, avatar_url, headline").eq("id", page.user_id).maybeSingle(),
    supabase.from("entrepreneur_microsites").select("slug").eq("user_id", page.user_id).eq("is_published", true).maybeSingle(),
    supabase.from("ideas").select(IDEA_COLUMNS).eq("user_id", page.user_id).eq("status", "published").eq("visibility", "public")
      .eq("presenter_type", "company").order("created_at", { ascending: false }),
  ]);
  const ideaList = (Array.isArray(ideas) ? ideas : []) as PublicIdea[];
  let presenters: Partial<PresenterRow>[] = [];
  if (ideaList.length) {
    const { data } = await supabase.from("idea_presenters").select("idea_id, company_name").in("idea_id", ideaList.map(i => i.id));
    presenters = Array.isArray(data) ? data : [];
  }
  return {
    page,
    representative: (profile as CompanyRepresentative | null) ?? null,
    founderSlug: (founder as { slug?: string } | null)?.slug ?? null,
    ideas: ideasOfCompany(ideaList, presenters, page.company.company_name),
  };
};

// ---------- company pages elsewhere ----------

export type CompanyPageLink = { slug: string; company_name: string; is_published: boolean };

// The entrepreneur's company pages, for linking from a pitch or their personal page. Row level security
// returns the published ones (and, to the entrepreneur themselves, the hidden ones too).
export const loadCompanyPageLinks = async (userId: string, publishedOnly = true): Promise<CompanyPageLink[]> => {
  try {
    let query = supabase.from("company_microsites").select("slug, company_name, is_published").eq("user_id", userId);
    if (publishedOnly) query = query.eq("is_published", true);
    const { data } = await query;
    return Array.isArray(data) ? data.filter(p => p && typeof p.slug === "string" && typeof p.company_name === "string") : [];
  } catch {
    return [];
  }
};

export const findCompanyPage = <T extends { company_name: string }>(pages: T[], name: string | null | undefined): T | null => {
  const key = companyKey(name);
  return key ? pages.find(p => companyKey(p.company_name) === key) ?? null : null;
};

const PUBLIC_PAGE_SUMMARY = "slug, company_name, tagline, company_logo_url, company_industry, company_stage, company_website, company_description";

// The personal page lists the companies behind the entrepreneur's company pitches. Each one with a published
// page links to it and fills any detail its pitches lack; a published page whose pitches are not public is
// still listed, so every company the entrepreneur shows to the world can be found from their page.
export const mergeCompanyPages = (companies: PublicCompany[], pages: Partial<CompanyRow>[]): PublicCompany[] => {
  const merged = companies.map(c => ({ ...c }));
  for (const row of pages) {
    const page = rowToCompanyPage(row);
    if (!page.slug || !page.company.company_name) continue;
    const existing = merged.find(c => companyKey(c.name) === companyKey(page.company.company_name));
    const target = existing ?? {
      name: page.company.company_name, logo_url: null, industry: "", stage: "" as const, website: null, description: "", ideas: [],
    };
    target.slug = page.slug;
    target.tagline ||= page.extras.tagline;
    target.logo_url ??= page.company.company_logo_url || null;
    target.industry ||= page.company.company_industry;
    target.stage ||= page.company.company_stage;
    target.website ??= safeHttpUrl(page.company.company_website);
    target.description ||= page.company.company_description;
    if (!existing) merged.push(target);
  }
  return merged;
};

export const loadPublishedCompanyPages = async (userId: string): Promise<Partial<CompanyRow>[]> => {
  try {
    const { data } = await supabase.from("company_microsites").select(PUBLIC_PAGE_SUMMARY).eq("user_id", userId).eq("is_published", true)
      .order("created_at", { ascending: true });
    return Array.isArray(data) ? (data as Partial<CompanyRow>[]) : [];
  } catch {
    return [];
  }
};
