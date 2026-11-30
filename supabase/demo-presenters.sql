-- Demo data for "Presented by": individual and company pitches.
--
-- Run AFTER migration 20261126100000_idea_presenters and the seed files explore-ideas.sql and demo-data.sql.
-- Touches ONLY ideas owned by the demo founders (ids d0000000-0000-4000-8000-...); a real user's ideas are never
-- changed. Safe to run more than once (every write is an upsert).
--
--   * Six of the more mature demo ideas become company pitches, with the company's details, founding team and
--     progress (no logos: the page shows the company's initials).
--   * Every other public demo idea gets an individual presenter profile, copied from its founder's microsite
--     (skills, experience, education, achievements) and profile bio, so the pitch page and the microsite agree.
--
-- To undo:
--   DELETE FROM public.idea_presenters WHERE idea_id IN (SELECT id FROM public.ideas WHERE user_id::text LIKE 'd0000000-0000-4000-8000-%');
--   UPDATE public.ideas SET presenter_type = 'individual' WHERE user_id::text LIKE 'd0000000-0000-4000-8000-%';

-- 1. Company pitches.
WITH company (founder, title, name, industry, stage, website, description, model, products, team, progress) AS (
  VALUES
  ('d0000000-0000-4000-8000-000000000012'::uuid, 'PayRoute', 'PayRoute Technologies Ltd', 'Payments', 'established'::public.company_stage,
   'https://payroute.example',
   'PayRoute moves money between mobile wallets and banks across West Africa for small businesses that sell online.',
   'A fee of 0.8% on each transfer, with lower rates for businesses that move more than $50,000 a month.',
   'PayRoute Business (a web dashboard and API for collecting and paying out) and PayRoute Links (payment links shared over WhatsApp).',
   '[{"name":"Aisha Bello","role":"Co-founder & CEO","background":"Eight years in payments at a pan-African bank."},
     {"name":"Kunle Adebayo","role":"Co-founder & CTO","background":"Built settlement systems for two mobile-money operators."},
     {"name":"Grace Mensah","role":"Head of Compliance","background":"Former central bank examiner."}]'::jsonb,
   '[{"title":"$4.2M processed every month","description":"Across 3,100 active merchants in Nigeria and Ghana."},
     {"title":"Licensed payment service provider","description":"Approved by the Central Bank of Nigeria in 2025."}]'::jsonb),
  ('d0000000-0000-4000-8000-000000000014'::uuid, 'HeatLoop', 'HeatLoop Systems Pte Ltd', 'Clean energy', 'early_stage'::public.company_stage,
   'https://heatloop.example',
   'HeatLoop designs heat pumps that recover waste heat from apartment blocks in South-East Asia.',
   'Building owners lease the units with a monthly service fee; HeatLoop keeps a share of the energy savings.',
   'HeatLoop One, a 12 kW heat pump with remote monitoring, and HeatLoop Cloud for building managers.',
   '[{"name":"Mei Lin Tan","role":"Founder & CEO","background":"Ten years designing HVAC systems for commercial buildings."},
     {"name":"Arjun Pillai","role":"Head of Engineering","background":"Power electronics engineer, formerly at a solar inverter maker."}]'::jsonb,
   '[{"title":"200 units installed","description":"In 14 residential blocks in Singapore and Kuala Lumpur."},
     {"title":"Green Mark pilot partner","description":"Selected for a national building-efficiency pilot."}]'::jsonb),
  ('d0000000-0000-4000-8000-000000000015'::uuid, 'ShiftSync', 'ShiftSync S.r.l.', 'Workforce software', 'startup'::public.company_stage,
   'https://shiftsync.example',
   'ShiftSync helps restaurants and shops plan staff shifts, swap them by phone and keep within labour rules.',
   'A monthly subscription per location, priced by the number of staff.',
   'ShiftSync Planner for managers and the ShiftSync app for staff to see and swap shifts.',
   '[{"name":"Isabella Rossi","role":"Founder & CEO","background":"Ran operations for a chain of 30 cafés in northern Italy."},
     {"name":"Marco Bianchi","role":"Co-founder & CTO","background":"Previously built scheduling tools for hospitals."}]'::jsonb,
   '[{"title":"420 paying locations","description":"Monthly recurring revenue grew 12% a month in 2026."}]'::jsonb),
  ('d0000000-0000-4000-8000-000000000013'::uuid, 'ClinicQueue', 'ClinicQueue Health Pvt Ltd', 'Healthcare software', 'early_stage'::public.company_stage,
   'https://clinicqueue.example',
   'ClinicQueue lets patients at busy clinics in India book a place in the queue by SMS and arrive when it is their turn.',
   'Clinics pay a monthly subscription; hospitals pay per department.',
   'ClinicQueue Desk for reception staff and ClinicQueue SMS for patients, in seven languages.',
   '[{"name":"Rahul Deshmukh","role":"Founder & CEO","background":"Doctor turned product manager; ran outpatient services at a 400-bed hospital."},
     {"name":"Priyanka Iyer","role":"Head of Partnerships","background":"Sold software to hospital groups for six years."}]'::jsonb,
   '[{"title":"1.2 million patients served","description":"Average waiting room time down from 95 to 30 minutes."},
     {"title":"Partnership with two state health missions","description":"Rolling out to 60 public clinics in 2027."}]'::jsonb),
  ('d0000000-0000-4000-8000-000000000016'::uuid, 'FleetShare', 'FleetShare S.A.', 'Logistics', 'startup'::public.company_stage,
   NULL,
   'FleetShare rents out idle delivery vans from small fleets to businesses that need one for a day or a week.',
   'A 15% commission on each rental, plus optional insurance sold with it.',
   'The FleetShare marketplace (web and Android) with built-in insurance and digital hand-over checks.',
   '[{"name":"Tomas Herrera","role":"Founder & CEO","background":"Ran a 40-van courier company in Bogotá."}]'::jsonb,
   '[{"title":"900 vans listed","description":"Average van now earns an extra $310 a month for its owner."}]'::jsonb),
  ('d0000000-0000-4000-8000-000000000004'::uuid, 'StackPulse', 'StackPulse GmbH', 'Developer tools', 'established'::public.company_stage,
   'https://stackpulse.example',
   'StackPulse watches cloud infrastructure and tells small engineering teams what broke and why, in plain language.',
   'A monthly subscription per team, with a free tier for open-source projects.',
   'StackPulse Monitor, StackPulse Incidents and an integration for every major cloud provider.',
   '[{"name":"Lukas Brandt","role":"Founder & CEO","background":"Site reliability engineer for eight years."},
     {"name":"Jana Novak","role":"VP Engineering","background":"Led the monitoring team at a large European marketplace."}]'::jsonb,
   '[{"title":"1,800 paying teams","description":"Profitable since early 2026."}]'::jsonb)
), target AS (
  SELECT i.id, c.* FROM company c JOIN public.ideas i ON i.user_id = c.founder AND i.title = c.title
), switched AS (
  UPDATE public.ideas SET presenter_type = 'company' FROM target t WHERE public.ideas.id = t.id RETURNING public.ideas.id
)
INSERT INTO public.idea_presenters (
  idea_id, company_name, company_industry, company_stage, company_website, company_description,
  company_business_model, company_products, founding_team, achievements
)
SELECT t.id, t.name, t.industry, t.stage, t.website, t.description, t.model, t.products, t.team, t.progress FROM target t
ON CONFLICT (idea_id) DO UPDATE SET
  intro = NULL, skills = '{}', experience = '[]'::jsonb, education = '[]'::jsonb,
  company_name = EXCLUDED.company_name, company_industry = EXCLUDED.company_industry, company_stage = EXCLUDED.company_stage,
  company_website = EXCLUDED.company_website, company_description = EXCLUDED.company_description,
  company_business_model = EXCLUDED.company_business_model, company_products = EXCLUDED.company_products,
  founding_team = EXCLUDED.founding_team, achievements = EXCLUDED.achievements;

-- 2. Individual pitches: every other public demo idea, presented by its founder with their microsite background.
INSERT INTO public.idea_presenters (idea_id, intro, skills, experience, education, achievements)
SELECT i.id, NULLIF(btrim(COALESCE(p.bio, p.headline, '')), ''),
       COALESCE(m.skills, '{}'), COALESCE(m.experience, '[]'::jsonb), COALESCE(m.education, '[]'::jsonb), COALESCE(m.achievements, '[]'::jsonb)
FROM public.ideas i
JOIN public.profiles p ON p.id = i.user_id
LEFT JOIN public.entrepreneur_microsites m ON m.user_id = i.user_id
WHERE i.user_id::text LIKE 'd0000000-0000-4000-8000-%'
  AND i.status = 'published' AND i.visibility = 'public'
  AND i.presenter_type = 'individual'
ON CONFLICT (idea_id) DO UPDATE SET
  intro = EXCLUDED.intro, skills = EXCLUDED.skills, experience = EXCLUDED.experience,
  education = EXCLUDED.education, achievements = EXCLUDED.achievements;
