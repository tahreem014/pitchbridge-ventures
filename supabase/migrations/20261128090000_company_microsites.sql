-- Public company microsite: one optional, public page per company an entrepreneur pitches for.
--
-- When an idea is presented on behalf of a company (ideas.presenter_type = 'company'), that company gets its
-- own page at /companies/<slug>, next to the entrepreneur's personal page at /entrepreneurs/<slug>. The app
-- creates it when a company pitch is saved, starting from that pitch's company details, and the entrepreneur
-- manages it from their microsite editor.
--
-- The company columns use the same names, limits and checks as idea_presenters, so the same editor and the
-- same reading code serve both. The page adds only what a pitch does not have: the address, a publish switch,
-- a tagline, the year it was founded, where it is based and a LinkedIn page. Every column here is meant to be
-- public once the page is published; nothing confidential (figures, documents, the detailed pitch) belongs here.
--
-- A page belongs to the entrepreneur who manages it. Pitches are shown on it when their company name matches
-- the page's (ignoring case and surrounding spaces), so each entrepreneur has at most one page per company name.

CREATE TABLE public.company_microsites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  -- The public address: /companies/<slug>. Lower-case letters, digits and single hyphens.
  slug text NOT NULL,
  -- Nothing is visible to the public until this is on.
  is_published boolean NOT NULL DEFAULT false,
  company_name text NOT NULL,
  tagline text,
  company_logo_url text,
  company_description text,
  company_industry text,
  company_stage public.company_stage,
  -- A public summary only. Detailed figures belong in the private idea_pitch_details.business_model.
  company_business_model text,
  company_products text,
  company_website text,
  linkedin_url text,
  founded_year smallint,
  headquarters text,
  -- [{name, role, background}]
  founding_team jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- [{title, description}]: the company's achievements and progress
  achievements jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT company_microsite_slug_unique UNIQUE (slug),
  CONSTRAINT company_microsite_slug_format CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) BETWEEN 3 AND 40),
  CONSTRAINT company_microsite_name_length CHECK (char_length(btrim(company_name)) BETWEEN 2 AND 120),
  CONSTRAINT company_microsite_text_length CHECK (
    char_length(COALESCE(tagline, '')) <= 160
    AND char_length(COALESCE(company_description, '')) <= 2000
    AND char_length(COALESCE(company_industry, '')) <= 120
    AND char_length(COALESCE(company_business_model, '')) <= 2000
    AND char_length(COALESCE(company_products, '')) <= 2000
    AND char_length(COALESCE(headquarters, '')) <= 120
  ),
  CONSTRAINT company_microsite_founded_year CHECK (founded_year IS NULL OR founded_year BETWEEN 1800 AND 2100),
  CONSTRAINT company_microsite_team_valid CHECK (public.microsite_list_valid(founding_team, 12, ARRAY['name', 'role', 'background'])),
  CONSTRAINT company_microsite_achievements_valid CHECK (public.microsite_list_valid(achievements, 15, ARRAY['title', 'description'])),
  -- These links end up in the page (<img src>, <a href>), so only plain web addresses are accepted.
  CONSTRAINT company_microsite_logo_url CHECK (
    company_logo_url IS NULL OR (char_length(company_logo_url) <= 2048 AND company_logo_url ~* '^https?://')
  ),
  CONSTRAINT company_microsite_website CHECK (
    company_website IS NULL OR (char_length(company_website) <= 300 AND company_website ~* '^https?://[^\s/]+\.[^\s]*$')
  ),
  CONSTRAINT company_microsite_linkedin_url CHECK (
    linkedin_url IS NULL
    OR (char_length(linkedin_url) <= 300 AND linkedin_url ~* '^https://([a-z0-9-]+\.)*linkedin\.com(/|$)')
  )
);

-- One page per company name for each entrepreneur.
CREATE UNIQUE INDEX company_microsites_owner_name ON public.company_microsites (user_id, lower(btrim(company_name)));

CREATE TRIGGER company_microsites_updated BEFORE UPDATE ON public.company_microsites
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.company_microsites ENABLE ROW LEVEL SECURITY;

-- Anyone, signed in or not, may read a PUBLISHED company page. Its entrepreneur can always read their own,
-- published or not, so they can preview a hidden one.
CREATE POLICY "published company pages are public" ON public.company_microsites FOR SELECT TO anon, authenticated
USING (is_published OR user_id = (SELECT auth.uid()));

-- Only the entrepreneur who manages a company page can create, change or remove it, and only while they hold
-- the entrepreneur role, exactly like the personal microsite.
CREATE POLICY "entrepreneurs create company pages" ON public.company_microsites FOR INSERT TO authenticated
WITH CHECK (user_id = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'entrepreneur'));

CREATE POLICY "entrepreneurs edit their company pages" ON public.company_microsites FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'entrepreneur'));

CREATE POLICY "entrepreneurs delete their company pages" ON public.company_microsites FOR DELETE TO authenticated
USING (user_id = (SELECT auth.uid()));

-- Visitors who are not signed in can only read; signed-in users can read and write (RLS decides which rows).
REVOKE ALL ON public.company_microsites FROM anon, authenticated;
GRANT SELECT ON public.company_microsites TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_microsites TO authenticated;
GRANT ALL ON public.company_microsites TO service_role;
