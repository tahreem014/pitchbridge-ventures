-- Demo data for company microsites: a published company page for each demo company pitch.
--
-- Run AFTER migration 20261128090000_company_microsites and the seed file demo-presenters.sql (which turns six
-- demo ideas into company pitches). Touches ONLY the demo founders (ids d0000000-0000-4000-8000-...); a real
-- user's data is never changed. Safe to run more than once (every write is an upsert on founder + company name).
--
-- The company details are copied from each company's newest pitch, so the pitch page and the company page agree.
-- The tagline, founding year and location exist only on the page.
--
-- To undo:
--   DELETE FROM public.company_microsites WHERE user_id::text LIKE 'd0000000-0000-4000-8000-%';

WITH extra (name, slug, tagline, founded, hq) AS (
  VALUES
  ('PayRoute Technologies Ltd', 'payroute', 'Payments between mobile wallets and banks across West Africa', 2021, 'Lagos, Nigeria'),
  ('HeatLoop Systems Pte Ltd', 'heatloop', 'Heat pumps that recover waste heat from apartment blocks', 2023, 'Singapore'),
  ('ShiftSync S.r.l.', 'shiftsync', 'Shift planning that staff can swap from their phones', 2024, 'Milan, Italy'),
  ('ClinicQueue Health Pvt Ltd', 'clinicqueue', 'Book a place in the clinic queue by SMS', 2022, 'Pune, India'),
  ('FleetShare S.A.', 'fleetshare', 'Rent an idle delivery van for a day or a week', 2024, 'Bogotá, Colombia'),
  ('StackPulse GmbH', 'stackpulse', 'Tells small engineering teams what broke and why, in plain language', 2019, 'Berlin, Germany')
), source AS (
  SELECT DISTINCT ON (i.user_id, lower(btrim(p.company_name)))
    i.user_id, p.company_name, p.company_logo_url, p.company_description, p.company_industry, p.company_stage,
    p.company_business_model, p.company_products, p.company_website, p.founding_team, p.achievements
  FROM public.ideas i
  JOIN public.idea_presenters p ON p.idea_id = i.id
  WHERE i.presenter_type = 'company'
    AND i.user_id::text LIKE 'd0000000-0000-4000-8000-%'
    AND p.company_name IS NOT NULL
  ORDER BY i.user_id, lower(btrim(p.company_name)), i.updated_at DESC
)
INSERT INTO public.company_microsites (
  user_id, slug, is_published, company_name, tagline, company_logo_url, company_description, company_industry, company_stage,
  company_business_model, company_products, company_website, founded_year, headquarters, founding_team, achievements
)
SELECT s.user_id, e.slug, true, s.company_name, e.tagline, s.company_logo_url, s.company_description, s.company_industry, s.company_stage,
       s.company_business_model, s.company_products, s.company_website, e.founded, e.hq, s.founding_team, s.achievements
FROM source s
JOIN extra e ON lower(e.name) = lower(btrim(s.company_name))
ON CONFLICT (user_id, lower(btrim(company_name))) DO UPDATE SET
  slug = EXCLUDED.slug,
  is_published = true,
  tagline = EXCLUDED.tagline,
  company_logo_url = EXCLUDED.company_logo_url,
  company_description = EXCLUDED.company_description,
  company_industry = EXCLUDED.company_industry,
  company_stage = EXCLUDED.company_stage,
  company_business_model = EXCLUDED.company_business_model,
  company_products = EXCLUDED.company_products,
  company_website = EXCLUDED.company_website,
  founded_year = EXCLUDED.founded_year,
  headquarters = EXCLUDED.headquarters,
  founding_team = EXCLUDED.founding_team,
  achievements = EXCLUDED.achievements;
