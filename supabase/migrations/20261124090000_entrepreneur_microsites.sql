-- Public entrepreneur microsite: one optional, public page per entrepreneur.
--
-- Reused, not duplicated: the person's name, photo, headline, bio, company, website and location
-- already live in public.profiles (edited on /app/profile), and their published ideas in public.ideas.
-- This table adds only what a profile does not have: the page address, a publish switch, skills,
-- experience, education, achievements and a few company details. Every column here is meant to be
-- public once the page is published, so nothing private (no email, CNIC, documents or pitch details)
-- is ever stored in it. The confidential pitch stays in idea_pitch_details, which has no public access.

-- Checks the shape of a list stored as jsonb: an array of flat objects whose keys are on the allowed
-- list and whose values are short text (or null). CASE guarantees a non-array never reaches
-- jsonb_array_elements, so a bad value is rejected by the constraint, not by a confusing error.
CREATE OR REPLACE FUNCTION public.microsite_list_valid(_list jsonb, _max_items integer, _allowed_keys text[])
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE
    WHEN jsonb_typeof(_list) IS DISTINCT FROM 'array' THEN false
    WHEN jsonb_array_length(_list) > _max_items THEN false
    WHEN octet_length(_list::text) > 20000 THEN false
    ELSE NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(_list) AS t(item)
      WHERE CASE
        WHEN jsonb_typeof(t.item) <> 'object' THEN true
        ELSE EXISTS (
          SELECT 1 FROM jsonb_each(t.item) AS kv(key, value)
          WHERE kv.key <> ALL (_allowed_keys)
             OR jsonb_typeof(kv.value) NOT IN ('string', 'null')
             OR (jsonb_typeof(kv.value) = 'string' AND char_length(kv.value #>> '{}') > 1000)
        )
      END
    )
  END
$$;

-- At most 20 skills, each 1 to 40 characters.
CREATE OR REPLACE FUNCTION public.microsite_skills_valid(_skills text[])
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT cardinality(_skills) <= 20
     AND NOT EXISTS (SELECT 1 FROM unnest(_skills) AS s(skill) WHERE s.skill IS NULL OR char_length(btrim(s.skill)) NOT BETWEEN 1 AND 40)
$$;

CREATE TABLE public.entrepreneur_microsites (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  -- The public address: /entrepreneurs/<slug>. Lower-case letters, digits and single hyphens.
  slug text NOT NULL,
  -- Nothing is visible to the public until the entrepreneur switches this on.
  is_published boolean NOT NULL DEFAULT false,
  skills text[] NOT NULL DEFAULT '{}',
  experience jsonb NOT NULL DEFAULT '[]'::jsonb,
  education jsonb NOT NULL DEFAULT '[]'::jsonb,
  achievements jsonb NOT NULL DEFAULT '[]'::jsonb,
  company_role text,
  company_industry text,
  company_description text,
  linkedin_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT microsite_slug_unique UNIQUE (slug),
  CONSTRAINT microsite_slug_format CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) BETWEEN 3 AND 40),
  CONSTRAINT microsite_skills_valid CHECK (public.microsite_skills_valid(skills)),
  CONSTRAINT microsite_experience_valid CHECK (public.microsite_list_valid(experience, 15, ARRAY['role', 'organization', 'start_year', 'end_year', 'description'])),
  CONSTRAINT microsite_education_valid CHECK (public.microsite_list_valid(education, 10, ARRAY['school', 'degree', 'field', 'start_year', 'end_year'])),
  CONSTRAINT microsite_achievements_valid CHECK (public.microsite_list_valid(achievements, 15, ARRAY['title', 'description'])),
  CONSTRAINT microsite_company_text_length CHECK (
    char_length(COALESCE(company_role, '')) <= 120
    AND char_length(COALESCE(company_industry, '')) <= 120
    AND char_length(COALESCE(company_description, '')) <= 2000
  ),
  -- The link ends up in <a href>, so it must be a plain https LinkedIn address (never javascript: or data:).
  CONSTRAINT microsite_linkedin_url CHECK (
    linkedin_url IS NULL
    OR (char_length(linkedin_url) <= 300 AND linkedin_url ~* '^https://([a-z0-9-]+\.)*linkedin\.com(/|$)')
  )
);

CREATE TRIGGER entrepreneur_microsites_updated BEFORE UPDATE ON public.entrepreneur_microsites
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.entrepreneur_microsites ENABLE ROW LEVEL SECURITY;

-- Anyone, signed in or not, may read a PUBLISHED microsite. An entrepreneur can always read their own,
-- published or not, so they can preview a draft.
CREATE POLICY "published microsites are public" ON public.entrepreneur_microsites FOR SELECT TO anon, authenticated
USING (is_published OR user_id = (SELECT auth.uid()));

-- Only the entrepreneur themselves can create, change or remove their microsite, and only while they
-- hold the entrepreneur role (an investor-only account has no microsite).
CREATE POLICY "entrepreneurs create their microsite" ON public.entrepreneur_microsites FOR INSERT TO authenticated
WITH CHECK (user_id = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'entrepreneur'));

CREATE POLICY "entrepreneurs edit their microsite" ON public.entrepreneur_microsites FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'entrepreneur'));

CREATE POLICY "entrepreneurs delete their microsite" ON public.entrepreneur_microsites FOR DELETE TO authenticated
USING (user_id = (SELECT auth.uid()));

-- Visitors who are not signed in can only read; signed-in users can read and write (RLS decides which rows).
REVOKE ALL ON public.entrepreneur_microsites FROM anon, authenticated;
GRANT SELECT ON public.entrepreneur_microsites TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.entrepreneur_microsites TO authenticated;
GRANT ALL ON public.entrepreneur_microsites TO service_role;
