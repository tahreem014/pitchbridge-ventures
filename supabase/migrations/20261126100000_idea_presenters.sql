-- Individual or company presentation of a pitch.
--
-- An entrepreneur publishes each idea either under their own name (individual) or on behalf of a
-- company. ideas.presenter_type says which, so lists and cards can show it cheaply. The presenter
-- profile shown on the pitch page lives in idea_presenters, one row per idea: the entrepreneur's
-- introduction, skills, experience and education for an individual pitch, or the company's details
-- and founding team for a company pitch. Everything here is public whenever the idea itself is public:
-- nothing confidential belongs in this table. The confidential pitch stays in idea_pitch_details.
--
-- The app keeps only the fields of the chosen type (it clears the other type's fields when it saves),
-- and achievements are shared: personal achievements for an individual, the company's achievements and
-- progress for a company.

CREATE TYPE public.idea_presenter_type AS ENUM ('individual', 'company');
CREATE TYPE public.company_stage AS ENUM ('idea', 'startup', 'early_stage', 'established');

-- Every existing idea was published by a person, so they all start as individual pitches.
ALTER TABLE public.ideas ADD COLUMN presenter_type public.idea_presenter_type NOT NULL DEFAULT 'individual';
CREATE INDEX idx_ideas_presenter_type ON public.ideas (presenter_type);

CREATE TABLE public.idea_presenters (
  idea_id uuid PRIMARY KEY REFERENCES public.ideas(id) ON DELETE CASCADE,
  -- Individual: a professional introduction plus the same skills, experience and education lists
  -- the entrepreneur microsite uses (same shape, same checks).
  intro text,
  skills text[] NOT NULL DEFAULT '{}',
  experience jsonb NOT NULL DEFAULT '[]'::jsonb,
  education jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- Both: [{title, description}]
  achievements jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- Company
  company_name text,
  company_logo_url text,
  company_description text,
  company_industry text,
  company_stage public.company_stage,
  -- A public summary only. Detailed figures belong in the private idea_pitch_details.business_model.
  company_business_model text,
  company_products text,
  company_website text,
  -- [{name, role, background}]
  founding_team jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT idea_presenters_text_length CHECK (
    char_length(COALESCE(intro, '')) <= 2000
    AND char_length(COALESCE(company_name, '')) <= 120
    AND char_length(COALESCE(company_description, '')) <= 2000
    AND char_length(COALESCE(company_industry, '')) <= 120
    AND char_length(COALESCE(company_business_model, '')) <= 2000
    AND char_length(COALESCE(company_products, '')) <= 2000
  ),
  CONSTRAINT idea_presenters_skills_valid CHECK (public.microsite_skills_valid(skills)),
  CONSTRAINT idea_presenters_experience_valid CHECK (public.microsite_list_valid(experience, 15, ARRAY['role', 'organization', 'start_year', 'end_year', 'description'])),
  CONSTRAINT idea_presenters_education_valid CHECK (public.microsite_list_valid(education, 10, ARRAY['school', 'degree', 'field', 'start_year', 'end_year'])),
  CONSTRAINT idea_presenters_achievements_valid CHECK (public.microsite_list_valid(achievements, 15, ARRAY['title', 'description'])),
  CONSTRAINT idea_presenters_team_valid CHECK (public.microsite_list_valid(founding_team, 12, ARRAY['name', 'role', 'background'])),
  -- Both links end up in the page (<img src>, <a href>), so only plain web addresses are accepted.
  CONSTRAINT idea_presenters_logo_url CHECK (
    company_logo_url IS NULL OR (char_length(company_logo_url) <= 2048 AND company_logo_url ~* '^https?://')
  ),
  CONSTRAINT idea_presenters_website CHECK (
    company_website IS NULL OR (char_length(company_website) <= 300 AND company_website ~* '^https?://[^\s/]+\.[^\s]*$')
  )
);

CREATE TRIGGER idea_presenters_updated BEFORE UPDATE ON public.idea_presenters
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.idea_presenters ENABLE ROW LEVEL SECURITY;

-- Readable exactly when the idea is readable: the subquery runs under the caller's own ideas policies,
-- so a published public idea's presenter is public, and a draft or private idea's is the owner's only.
CREATE POLICY "presenters follow their idea" ON public.idea_presenters FOR SELECT TO anon, authenticated
USING (EXISTS (SELECT 1 FROM public.ideas i WHERE i.id = idea_id));

-- Only the idea's owner writes its presenter profile.
CREATE POLICY "owners add a presenter" ON public.idea_presenters FOR INSERT TO authenticated
WITH CHECK (EXISTS (SELECT 1 FROM public.ideas i WHERE i.id = idea_id AND i.user_id = (SELECT auth.uid())));

CREATE POLICY "owners edit their presenter" ON public.idea_presenters FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.ideas i WHERE i.id = idea_id AND i.user_id = (SELECT auth.uid())))
WITH CHECK (EXISTS (SELECT 1 FROM public.ideas i WHERE i.id = idea_id AND i.user_id = (SELECT auth.uid())));

CREATE POLICY "owners remove their presenter" ON public.idea_presenters FOR DELETE TO authenticated
USING (EXISTS (SELECT 1 FROM public.ideas i WHERE i.id = idea_id AND i.user_id = (SELECT auth.uid())));

REVOKE ALL ON public.idea_presenters FROM anon, authenticated;
GRANT SELECT ON public.idea_presenters TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.idea_presenters TO authenticated;
GRANT ALL ON public.idea_presenters TO service_role;
