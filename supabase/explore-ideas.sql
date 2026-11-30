-- PitchBridge: ideas for the Explore page (NOT a migration - run manually).
--
-- Adds 18 public, published ideas (two per Explore category, all five stages) owned by 9 fake founders,
-- with a description, funding figures, equity, cover image and view count, and the confidential
-- "detailed pitch" for 9 of them (shown to investors after access is approved). Standalone: it needs no
-- other demo script and no real user. Section 4 also gives each founder a published public microsite, so the
-- "View microsite" button shows on every idea; it needs the entrepreneur_microsites table (migration
-- 20261124090000, applied to the live project on 2026-11-24). Safe to re-run: nothing is added twice.
--
-- The founders use @demo.pitchbridge.test emails, are banned from signing in, and get their profile and
-- entrepreneur role from the handle_new_user trigger, like the users in demo-data.sql.
--
-- Remove everything this file added (the ideas and pitch details go with their founders):
--   DELETE FROM auth.users WHERE id::text ~ '^d0000000-0000-4000-8000-00000000001[1-9]$';

-- 1. Founders
INSERT INTO auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change, banned_until
)
SELECT
  '00000000-0000-0000-0000-000000000000', d.id, 'authenticated', 'authenticated', d.email, '', now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object('full_name', d.full_name, 'role', 'entrepreneur', 'avatar_url', d.avatar_url),
  now(), now(), '', '', '', '', '2999-12-31'
FROM (VALUES
  ('d0000000-0000-4000-8000-000000000011'::uuid, 'chloe.dubois@demo.pitchbridge.test',    'Chloe Dubois',    'https://i.pravatar.cc/150?img=5'),
  ('d0000000-0000-4000-8000-000000000012'::uuid, 'aisha.bello@demo.pitchbridge.test',     'Aisha Bello',     'https://i.pravatar.cc/150?img=20'),
  ('d0000000-0000-4000-8000-000000000013'::uuid, 'rahul.deshmukh@demo.pitchbridge.test',  'Rahul Deshmukh',  'https://i.pravatar.cc/150?img=8'),
  ('d0000000-0000-4000-8000-000000000014'::uuid, 'meilin.tan@demo.pitchbridge.test',      'Mei Lin Tan',     'https://i.pravatar.cc/150?img=23'),
  ('d0000000-0000-4000-8000-000000000015'::uuid, 'isabella.rossi@demo.pitchbridge.test',  'Isabella Rossi',  'https://i.pravatar.cc/150?img=36'),
  ('d0000000-0000-4000-8000-000000000016'::uuid, 'tomas.herrera@demo.pitchbridge.test',   'Tomas Herrera',   'https://i.pravatar.cc/150?img=11'),
  ('d0000000-0000-4000-8000-000000000017'::uuid, 'noah.fischer@demo.pitchbridge.test',    'Noah Fischer',    'https://i.pravatar.cc/150?img=60'),
  ('d0000000-0000-4000-8000-000000000018'::uuid, 'hana.yamamoto@demo.pitchbridge.test',   'Hana Yamamoto',   'https://i.pravatar.cc/150?img=29'),
  ('d0000000-0000-4000-8000-000000000019'::uuid, 'omar.haddad@demo.pitchbridge.test',     'Omar Haddad',     'https://i.pravatar.cc/150?img=14')
) AS d(id, email, full_name, avatar_url)
ON CONFLICT (id) DO NOTHING;

UPDATE public.profiles p SET
  headline = d.headline, bio = d.bio, company = d.company, website = d.website, location = d.location
FROM (VALUES
  ('d0000000-0000-4000-8000-000000000011'::uuid, 'Founder at ContractLens',                          'Former procurement lawyer building contract tools for small manufacturers.',               'ContractLens', 'https://contractlens.example', 'Montreal, Canada'),
  ('d0000000-0000-4000-8000-000000000012'::uuid, 'Founder in African payments and credit',           'Ten years in mobile money, now making online payments work for local merchants.',           'PayRoute',     'https://payroute.example',     'Abuja, Nigeria'),
  ('d0000000-0000-4000-8000-000000000013'::uuid, 'Doctor and founder building software for clinics','Has seen first-hand how small clinics run on paper and wants to change that.',                'ClinicQueue',  'https://clinicqueue.example',  'Pune, India'),
  ('d0000000-0000-4000-8000-000000000014'::uuid, 'Climate engineer and hardware founder',            'Marine engineer working on affordable sensors and cleaner building heat.',                   'Tidewise',     'https://tidewise.example',     'Singapore'),
  ('d0000000-0000-4000-8000-000000000015'::uuid, 'Product founder in hospitality and consumer apps','Former restaurant manager turned builder of scheduling and household apps.',                 'ShiftSync',    'https://shiftsync.example',    'Milan, Italy'),
  ('d0000000-0000-4000-8000-000000000016'::uuid, 'Marketplace founder',                              'Builds two-sided marketplaces for under-used assets and skills.',                            'FleetShare',   'https://fleetshare.example',   'Bogota, Colombia'),
  ('d0000000-0000-4000-8000-000000000017'::uuid, 'Materials scientist and chip designer',            'PhD researcher turned founder, working on protective coatings and ultra-low-power chips.',   'NanoShield',   'https://nanoshield.example',   'Zurich, Switzerland'),
  ('d0000000-0000-4000-8000-000000000018'::uuid, 'Machine-learning engineer and outdoor enthusiast', 'Speech researcher who also builds consumer apps for the outdoors.',                         'VoiceBridge',  'https://voicebridge.example',  'Tokyo, Japan'),
  ('d0000000-0000-4000-8000-000000000019'::uuid, 'Blockchain founder',                               'Building ledgers that make royalties and land records trustworthy.',                         'RoyaltyRail',  'https://royaltyrail.example',  'Dubai, UAE')
) AS d(id, headline, bio, company, website, location)
WHERE p.id = d.id;

-- 2. Ideas: ids 'a5000000-...-01' to '-18'. The Explore page lists newest first, so the created_at dates are
--    spread over the last five weeks and mix the categories.
INSERT INTO public.ideas (
  id, user_id, title, tagline, description, category, stage,
  funding_target, funding_raised, equity_offered, cover_image_url, video_url,
  status, visibility, views_count, created_at
) VALUES
('a5000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000011', 'ContractLens',
 'AI that reads supplier contracts and flags risky clauses before you sign.',
 'Small manufacturers sign supplier contracts they rarely have the budget to review. ContractLens reads each agreement, highlights unusual payment terms, automatic renewals and liability clauses, and suggests plain-language alternatives.

Used by 28 manufacturers in Canada and the UK. Funds go to a clause library for three more countries and a word-processor add-in.',
 'AI / ML', 'mvp', 400000, 120000, 7.50, 'https://picsum.photos/seed/contractlens/1200/675', 'https://example.com/contractlens-pitch',
 'published', 'public', 2140, now() - interval '3 days'),

('a5000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000011', 'DocuNest',
 'Branded client portals for accounting firms: documents, requests and reminders in one place.',
 'Accountants spend hours chasing clients for receipts and signatures over email. DocuNest gives each firm a branded portal where clients upload documents, answer requests and receive automatic reminders.

12 firms are paying for it today. The round funds integrations with the most common accounting packages and a mobile upload app.',
 'SaaS', 'mvp', 250000, 60000, 8.00, 'https://picsum.photos/seed/docunest/1200/675', NULL,
 'published', 'public', 780, now() - interval '14 days'),

('a5000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000012', 'PayRoute',
 'One integration that routes online payments across local methods in nine African markets.',
 'Online stores lose sales when customers cannot pay with the method they trust: mobile money, bank transfer or local cards. PayRoute connects a store once and sends every payment through the cheapest local method that will succeed, with automatic retries.

Processing USD 3.1M a month for 240 merchants. We are raising to open four more markets and build a dedicated compliance team.',
 'FinTech', 'scaling', 1500000, 920000, 4.00, 'https://picsum.photos/seed/payroute/1200/675', 'https://example.com/payroute-pitch',
 'published', 'public', 3860, now() - interval '6 days'),

('a5000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000012', 'KinCredit',
 'Micro-loans for small groups, scored on how the community repays.',
 'Informal savings groups already lend to each other with excellent repayment rates, but banks cannot see that history. KinCredit records group contributions and repayments and turns them into a credit record that each member owns.

Concept stage: two paper pilots with 60 members reached a 97% repayment rate. We are looking for seed funding to build the first app.',
 'FinTech', 'idea', 120000, 8000, 12.00, 'https://picsum.photos/seed/kincredit/1200/675', NULL,
 'published', 'public', 310, now() - interval '21 days'),

('a5000000-0000-4000-8000-000000000005', 'd0000000-0000-4000-8000-000000000013', 'ClinicQueue',
 'Walk-in queues and appointments for small clinics, with SMS updates for patients.',
 'Small clinics manage waiting rooms with paper notebooks, and patients wait without knowing how long it will take. ClinicQueue lets patients join a queue from a phone or a shared tablet and sends an SMS when their turn is near.

Live in 85 clinics with USD 22K in monthly recurring revenue. Funds go to a lab-booking module and onboarding in two new cities.',
 'HealthTech', 'early_revenue', 600000, 310000, 6.00, 'https://picsum.photos/seed/clinicqueue/1200/675', NULL,
 'published', 'public', 1520, now() - interval '9 days'),

('a5000000-0000-4000-8000-000000000006', 'd0000000-0000-4000-8000-000000000013', 'SleepNest',
 'A six-week insomnia program that combines wearable data with text-message coaching.',
 'Cognitive behavioural therapy is the recommended first treatment for insomnia, but most people never get access to it. SleepNest turns the program into short daily messages and adjusts the advice to sleep data from the wearables people already own.

A pilot with 150 users improved average sleep efficiency by 14%. Funding supports a clinical study with a university sleep lab.',
 'HealthTech', 'mvp', 300000, 95000, 8.00, 'https://picsum.photos/seed/sleepnest/1200/675', NULL,
 'published', 'public', 940, now() - interval '17 days'),

('a5000000-0000-4000-8000-000000000007', 'd0000000-0000-4000-8000-000000000014', 'Tidewise',
 'Low-cost sensors that warn fish farms about dangerous water conditions hours early.',
 'A sudden drop in oxygen can wipe out a fish farm overnight, and professional monitoring costs more than most small farms can afford. Tidewise sensors cost a tenth of the usual price and send alerts straight to a phone.

The prototype has run on two farms for four months with no missed events. Seed funding covers a first batch of 200 sensors.',
 'ClimateTech', 'prototype', 280000, 30000, 11.00, 'https://picsum.photos/seed/tidewise/1200/675', NULL,
 'published', 'public', 520, now() - interval '25 days'),

('a5000000-0000-4000-8000-000000000008', 'd0000000-0000-4000-8000-000000000014', 'HeatLoop',
 'Heat-pump retrofits for apartment buildings, paid for through a monthly lease.',
 'Old gas boilers keep thousands of small apartment buildings locked into high bills and high emissions, and owners cannot afford the upfront cost of replacing them. HeatLoop installs shared heat pumps and charges a monthly lease that is lower than the energy savings.

62 buildings installed and USD 2.4M in contracted lease revenue. The round finances equipment for the next 150 buildings.',
 'ClimateTech', 'scaling', 3500000, 2100000, 3.50, 'https://picsum.photos/seed/heatloop/1200/675', 'https://example.com/heatloop-pitch',
 'published', 'public', 4180, now() - interval '2 days'),

('a5000000-0000-4000-8000-000000000009', 'd0000000-0000-4000-8000-000000000015', 'ShiftSync',
 'Shift scheduling for multi-location cafes, built around WhatsApp.',
 'Cafe managers build rosters in spreadsheets and chase staff over chat. ShiftSync builds the schedule, lets staff swap shifts inside WhatsApp and produces payroll-ready timesheets.

310 locations, USD 14K in monthly recurring revenue and 3% monthly churn. We are raising to add payroll integrations and launch in Spain and Mexico.',
 'SaaS', 'early_revenue', 450000, 180000, 9.00, 'https://picsum.photos/seed/shiftsync/1200/675', NULL,
 'published', 'public', 1260, now() - interval '12 days'),

('a5000000-0000-4000-8000-000000000010', 'd0000000-0000-4000-8000-000000000015', 'PocketPantry',
 'Shared household grocery lists with expiry reminders that cut food waste.',
 'The average household throws away about a quarter of the food it buys. PocketPantry keeps a shared list and a quick pantry inventory, and nudges the household to use items before they expire.

14,000 downloads, a 4.6 store rating and 38% weekly retention. Funds go to receipt scanning and a grocery-delivery partnership.',
 'Consumer', 'mvp', 180000, 40000, 12.00, 'https://picsum.photos/seed/pocketpantry/1200/675', NULL,
 'published', 'public', 690, now() - interval '19 days'),

('a5000000-0000-4000-8000-000000000011', 'd0000000-0000-4000-8000-000000000018', 'TrailMates',
 'Matches solo hikers into small, verified groups for weekend trails.',
 'Many people want to hike but will not go alone, and open social groups can feel unsafe. TrailMates matches solo hikers by pace, route difficulty and location, verifies every member and shares a safety plan with the group.

Idea stage: 400 people have joined the waiting list. Funding will pay for the first version and an identity-verification partner.',
 'Consumer', 'idea', 90000, 3000, 15.00, 'https://picsum.photos/seed/trailmates/1200/675', NULL,
 'published', 'public', 240, now() - interval '31 days'),

('a5000000-0000-4000-8000-000000000012', 'd0000000-0000-4000-8000-000000000016', 'FleetShare',
 'Rent idle delivery vans by the day from local businesses.',
 'Small businesses own vans that sit unused two or three days a week, while other businesses scramble for a vehicle on busy days. FleetShare lists idle vans with insurance and handover built in, and takes a commission on each rental.

420 vans listed in Bogota and Medellin and 1,900 rentals last quarter. Funds go to a damage-protection product and a third city.',
 'Marketplace', 'early_revenue', 700000, 260000, 7.00, 'https://picsum.photos/seed/fleetshare/1200/675', NULL,
 'published', 'public', 1880, now() - interval '8 days'),

('a5000000-0000-4000-8000-000000000013', 'd0000000-0000-4000-8000-000000000016', 'TutorTrail',
 'Vetted tutors for national exams, with payments held in escrow until the lesson happens.',
 'Parents struggle to find reliable exam tutors, and tutors struggle to get paid on time. TutorTrail vets tutors, lists them by exam board and holds payment in escrow until each lesson is confirmed.

The prototype has 40 tutors and 150 students. Funding covers verification, a payments licence and a mobile app.',
 'Marketplace', 'prototype', 200000, 25000, 12.00, 'https://picsum.photos/seed/tutortrail/1200/675', NULL,
 'published', 'public', 470, now() - interval '27 days'),

('a5000000-0000-4000-8000-000000000014', 'd0000000-0000-4000-8000-000000000017', 'NanoShield',
 'A self-healing protective coating that extends the life of offshore wind blades.',
 'Wind blades at sea are eroded by salt and rain, and repairs need expensive rope-access crews. NanoShield is a coating that seals micro-cracks as they form, reducing maintenance trips.

Lab tests show a 60% lower erosion rate after accelerated ageing. Seed funding pays for a field trial on a real turbine and two materials scientists.',
 'DeepTech', 'prototype', 1500000, 150000, 6.00, 'https://picsum.photos/seed/nanoshield/1200/675', 'https://example.com/nanoshield-pitch',
 'published', 'public', 610, now() - interval '35 days'),

('a5000000-0000-4000-8000-000000000015', 'd0000000-0000-4000-8000-000000000017', 'SynapseSort',
 'Ultra-low-power firmware that lets small camera sensors recognise objects without the cloud.',
 'Battery-powered cameras either stream video to the cloud or drain their batteries running models. SynapseSort compresses vision models to run in a few milliwatts on chips that cost under two dollars.

Concept stage with a simulated benchmark and two letters of interest from sensor makers. Funding builds the first reference design.',
 'DeepTech', 'idea', 900000, 0, 8.00, 'https://picsum.photos/seed/synapsesort/1200/675', NULL,
 'published', 'public', 180, now() - interval '38 days'),

('a5000000-0000-4000-8000-000000000016', 'd0000000-0000-4000-8000-000000000018', 'VoiceBridge',
 'Real-time speech translation for customer support teams in emerging markets.',
 'Support teams that serve customers in several local languages need multilingual agents, who are hard to hire. VoiceBridge translates calls and chats in real time, tuned for local accents and mixed-language speech.

The prototype handles 5 languages and scored above 4 out of 5 for agent satisfaction in a pilot with one call centre. Funds go to 6 more languages and a CRM plug-in.',
 'AI / ML', 'prototype', 350000, 45000, 10.00, 'https://picsum.photos/seed/voicebridge/1200/675', NULL,
 'published', 'public', 880, now() - interval '15 days'),

('a5000000-0000-4000-8000-000000000017', 'd0000000-0000-4000-8000-000000000019', 'RoyaltyRail',
 'Automatic royalty splits for independent musicians and their collaborators.',
 'When several people share a song, splitting income means spreadsheets, delays and disputes. RoyaltyRail records each split on a public ledger and pays collaborators automatically when income arrives.

Used by 160 artists across 410 releases. Funding goes to streaming-platform integrations and a legal review of the split agreements.',
 'Web3', 'mvp', 350000, 70000, 10.00, 'https://picsum.photos/seed/royaltyrail/1200/675', 'https://example.com/royaltyrail-pitch',
 'published', 'public', 1050, now() - interval '5 days'),

('a5000000-0000-4000-8000-000000000018', 'd0000000-0000-4000-8000-000000000019', 'LandLedger',
 'A tamper-proof land title registry pilot for local governments.',
 'Land records kept on paper are slow to search and easy to forge, which blocks loans and fuels disputes. LandLedger digitises titles and records every transfer on a ledger that cannot be quietly altered.

The prototype was tested with two municipalities on 8,000 historic records. Funding supports a supervised pilot and a security audit.',
 'Web3', 'prototype', 1000000, 120000, 5.00, 'https://picsum.photos/seed/landledger/1200/675', NULL,
 'published', 'public', 560, now() - interval '22 days')
ON CONFLICT (id) DO NOTHING;

-- 3. The confidential detailed pitch for 9 of the ideas. Investors only see it after the founder approves
--    their access and they accept the confidentiality terms; the Explore page never shows it.
INSERT INTO public.idea_pitch_details (idea_id, business_model, target_customers, market_research, financial_estimates) VALUES
('a5000000-0000-4000-8000-000000000001',
 'Subscription of USD 150 per month per company for up to 40 contracts, with a USD 400 per month plan for unlimited contracts and the clause library.',
 'Manufacturers and wholesalers with 10 to 200 employees that sign supplier agreements but have no in-house lawyer.',
 'We interviewed 35 owners and 29 said they sign contracts without a legal review. A law-firm review costs USD 300 to 900 per contract, so most small firms skip it. No competitor targets companies of this size.',
 'Year 1: 120 paying companies, revenue USD 190,000. Year 2: 600 companies, revenue USD 1.0M. Gross margin 82%. Break-even in month 19.'),
('a5000000-0000-4000-8000-000000000003',
 'A fee of 0.4% on top of the payment method cost on every transaction, plus a monthly platform fee of USD 99 for stores above USD 50,000 in monthly volume.',
 'Online retailers, ticketing sites and subscription businesses that sell to local customers in nine African markets.',
 'Merchants lose an estimated 12% of checkouts because the preferred payment method is not offered. Our routing raised successful payments from 81% to 93% in a trial with 40 merchants.',
 'Current volume is USD 3.1M a month at a 0.4% margin, about USD 150,000 a year in fees. Target volume is USD 25M a month within 18 months, which supports a team of 30. Break-even in month 14.'),
('a5000000-0000-4000-8000-000000000005',
 'Monthly subscription of USD 260 per clinic, with an SMS bundle charged at cost plus 20%.',
 'Independent clinics and small group practices with 3 to 15 staff that take walk-ins.',
 'In a survey of 120 patients, the main complaint about small clinics was not knowing how long the wait would be. About 1.4 million small clinics operate in our first four countries.',
 'Year 1: 110 clinics, revenue USD 340,000. Year 2: 400 clinics, revenue USD 1.2M. Break-even in month 16.'),
('a5000000-0000-4000-8000-000000000006',
 'Consumer subscription of USD 12 per month after a free first week, plus an employer plan at USD 4 per employee per month.',
 'Adults with chronic insomnia who own a wearable, and employers that want to support employee wellbeing.',
 'About 1 in 10 adults has chronic insomnia and fewer than 1 in 20 receives behavioural therapy. In our pilot 61% of users finished the program, well above typical wellness apps.',
 'Year 1: 6,000 subscribers, revenue USD 520,000. Year 2: 25,000 subscribers and 8 employer contracts, revenue USD 2.4M. Break-even in month 21.'),
('a5000000-0000-4000-8000-000000000007',
 'Sensors sold at USD 140 each with a USD 6 monthly alert subscription per sensor.',
 'Small and mid-sized fish and shrimp farms in Southeast Asia that cannot afford professional monitoring.',
 'A single oxygen-crash event can cost a small farm USD 20,000 to 80,000. There are about 300,000 small aquaculture farms in our first three target countries and none of the products we found sells sensors below USD 500.',
 'Year 1: 1,200 sensors sold, revenue USD 190,000. Year 2: 7,000 sensors, revenue USD 1.3M including subscriptions. Break-even in month 24.'),
('a5000000-0000-4000-8000-000000000008',
 'We own the heat pumps and lease them to building owners for 12 years at a monthly fee set 10% below their current heating bill. Installation is financed by infrastructure lenders.',
 'Owners and housing associations of apartment buildings with 8 to 60 units that still use gas or oil boilers.',
 'Heating is the largest source of emissions in small residential buildings in our markets, and subsidies now cover 20 to 40% of installation costs. The 62 installed buildings report a 94% satisfaction score.',
 'Contracted lease revenue is USD 2.4M over 12 years from the first 62 buildings. Each new building adds about USD 38,000 of lifetime revenue at a 22% margin. Positive operating cash flow in month 11.'),
('a5000000-0000-4000-8000-000000000009',
 'USD 3 per employee per month with a minimum of USD 29 per location.',
 'Cafe and restaurant groups with 3 to 30 locations and many part-time staff.',
 'Managers told us they spend 5 hours a week on rosters. In our pilot 71% of staff swapped shifts through chat instead of calling the manager.',
 'Current monthly recurring revenue is USD 14,000 across 310 locations. Year 2 target: 1,500 locations and USD 75,000 monthly recurring revenue. Break-even in month 13.'),
('a5000000-0000-4000-8000-000000000012',
 'A 15% commission on every rental plus an optional damage-protection plan priced at 8% of the rental.',
 'Small businesses with one to five delivery vans, and businesses that need a van for a few days.',
 'Listed vans sit idle on 46% of weekdays on average. Renters save about 35% compared with traditional van hire.',
 'Last quarter: 1,900 rentals, gross rental volume USD 310,000 and platform revenue USD 46,500. Year 2 target: three cities and revenue USD 1.1M. Break-even in month 15.'),
('a5000000-0000-4000-8000-000000000017',
 'A 2% fee on income paid out through the platform, with free split agreements for the first three releases of each artist.',
 'Independent musicians, producers and small labels that share income from collaborations.',
 'In a survey of 90 independent artists, 64% had a disagreement or a delay over splits in the last year. 160 artists and 410 releases use the product today.',
 'Income processed so far is USD 210,000, with platform revenue of USD 4,200. Year 2 target: USD 6M processed and USD 120,000 in revenue. Break-even in month 26.')
ON CONFLICT (idea_id) DO NOTHING;

-- 4. Public microsites for the 9 founders, so the "View microsite" button shows on every idea above. All nine are
--    published. Name, photo, headline, bio, company, website and location come from the profiles above, and the
--    page lists each founder's published ideas. Only facts already in an idea's PUBLIC description are repeated
--    here, never anything from the confidential detailed pitches. Needs the entrepreneur_microsites table
--    (migration 20261124090000). Safe to re-run. The LinkedIn addresses are made-up placeholders, and Noah has none.
INSERT INTO public.entrepreneur_microsites (
  user_id, slug, is_published, skills, experience, education, achievements,
  company_role, company_industry, company_description, linkedin_url
)
SELECT m.user_id, m.slug, m.is_published, m.skills, m.experience, m.education, m.achievements,
       m.company_role, m.company_industry, m.company_description, m.linkedin_url
FROM (VALUES
  -- Chloe Dubois: contract tools (ContractLens, DocuNest)
  ('d0000000-0000-4000-8000-000000000011'::uuid, 'chloe-dubois', true,
   ARRAY['Contract law', 'Procurement', 'Legal technology', 'Natural language processing', 'SaaS product design', 'Customer discovery']::text[],
   '[
     {"role": "Founder", "organization": "ContractLens", "start_year": "2024", "end_year": "",
      "description": "AI that reads supplier contracts and flags risky clauses for small manufacturers. Used by 28 manufacturers in Canada and the UK."},
     {"role": "Founder", "organization": "DocuNest", "start_year": "2025", "end_year": "",
      "description": "Branded client portals that save accounting firms hours of chasing clients for documents."},
     {"role": "Procurement Counsel", "organization": "Northern Supply Group", "start_year": "2016", "end_year": "2024",
      "description": "Negotiated and reviewed supplier agreements for a network of regional manufacturers."}
   ]'::jsonb,
   '[
     {"school": "Saint-Laurent Faculty of Law", "degree": "LLB", "field": "Law", "start_year": "2010", "end_year": "2014"}
   ]'::jsonb,
   '[
     {"title": "28 manufacturers on ContractLens", "description": "Manufacturers in Canada and the UK use it to review supplier contracts."},
     {"title": "Paying customers for DocuNest", "description": "12 accounting firms are paying for DocuNest today."}
   ]'::jsonb,
   'Founder', 'Legal technology',
   'ContractLens reads each supplier agreement, highlights unusual payment terms, automatic renewals and liability clauses, and suggests plain-language alternatives for companies that cannot afford a legal review of every contract.',
   'https://www.linkedin.com/in/demo-chloe-dubois'),

  -- Aisha Bello: payments and credit (PayRoute, KinCredit)
  ('d0000000-0000-4000-8000-000000000012'::uuid, 'aisha-bello', true,
   ARRAY['Mobile money', 'Payments', 'Credit scoring', 'Merchant partnerships', 'Regulatory compliance', 'Fundraising']::text[],
   '[
     {"role": "Founder & CEO", "organization": "PayRoute", "start_year": "2023", "end_year": "",
      "description": "One integration that routes online payments across local methods in nine African markets."},
     {"role": "Founder", "organization": "KinCredit", "start_year": "2026", "end_year": "",
      "description": "Micro-loans for small savings groups, scored on how the community repays."},
     {"role": "Head of Merchant Partnerships", "organization": "Savannah Mobile Money", "start_year": "2014", "end_year": "2023",
      "description": "Grew a merchant network that accepted mobile money across several West African markets."}
   ]'::jsonb,
   '[
     {"school": "Abuja Institute of Management", "degree": "BSc", "field": "Economics", "start_year": "2006", "end_year": "2010"}
   ]'::jsonb,
   '[
     {"title": "USD 3.1M processed a month", "description": "PayRoute processes USD 3.1M a month for 240 merchants."},
     {"title": "97% repayment in paper pilots", "description": "Two KinCredit paper pilots with 60 members reached a 97% repayment rate."}
   ]'::jsonb,
   'Founder & CEO', 'Fintech',
   'PayRoute connects an online store once and sends every payment through the cheapest local method that will succeed, with automatic retries, so merchants stop losing sales to missing payment options.',
   'https://www.linkedin.com/in/demo-aisha-bello'),

  -- Rahul Deshmukh: clinics and sleep (ClinicQueue, SleepNest)
  ('d0000000-0000-4000-8000-000000000013'::uuid, 'rahul-deshmukh', true,
   ARRAY['Clinical operations', 'Healthcare software', 'Behavioural therapy', 'SMS and messaging', 'Patient experience', 'Mobile apps']::text[],
   '[
     {"role": "Founder", "organization": "ClinicQueue", "start_year": "2023", "end_year": "",
      "description": "Walk-in queues and appointments for small clinics, with SMS updates for patients. Live in 85 clinics."},
     {"role": "Founder", "organization": "SleepNest", "start_year": "2025", "end_year": "",
      "description": "A six-week insomnia program that combines wearable data with text-message coaching."},
     {"role": "Medical Officer", "organization": "Deccan Community Clinic", "start_year": "2015", "end_year": "2022",
      "description": "Worked as a general practitioner and saw first-hand how patients wait without knowing how long it will take."}
   ]'::jsonb,
   '[
     {"school": "Western Deccan Medical College", "degree": "MBBS", "field": "Medicine", "start_year": "2008", "end_year": "2014"}
   ]'::jsonb,
   '[
     {"title": "Live in 85 clinics", "description": "ClinicQueue is used by 85 clinics, with USD 22K in monthly recurring revenue."},
     {"title": "14% better sleep efficiency", "description": "A pilot with 150 SleepNest users improved average sleep efficiency by 14%."}
   ]'::jsonb,
   'Founder', 'Healthcare software',
   'ClinicQueue lets patients join a queue from a phone or a shared tablet and sends an SMS when their turn is near, replacing the paper notebooks most small clinics still use.',
   'https://www.linkedin.com/in/demo-rahul-deshmukh'),

  -- Mei Lin Tan: climate hardware (Tidewise, HeatLoop)
  ('d0000000-0000-4000-8000-000000000014'::uuid, 'mei-lin-tan', true,
   ARRAY['Marine engineering', 'Sensors and IoT', 'Heat pumps', 'Energy efficiency', 'Project finance', 'Hardware prototyping', 'Climate technology']::text[],
   '[
     {"role": "Co-founder", "organization": "HeatLoop", "start_year": "2022", "end_year": "",
      "description": "Heat-pump retrofits for apartment buildings, paid for through a monthly lease. 62 buildings installed."},
     {"role": "Founder", "organization": "Tidewise", "start_year": "2025", "end_year": "",
      "description": "Low-cost sensors that warn fish farms about dangerous water conditions hours early."},
     {"role": "Marine Engineer", "organization": "Harbourline Engineering", "start_year": "2014", "end_year": "2022",
      "description": "Designed monitoring systems for offshore and coastal installations."}
   ]'::jsonb,
   '[
     {"school": "Pacific Institute of Technology", "degree": "BEng", "field": "Marine Engineering", "start_year": "2009", "end_year": "2013"}
   ]'::jsonb,
   '[
     {"title": "62 buildings installed", "description": "HeatLoop has USD 2.4M in contracted lease revenue from the buildings it has retrofitted."},
     {"title": "Four months with no missed events", "description": "The Tidewise prototype ran on two fish farms for four months without missing a dangerous event."}
   ]'::jsonb,
   'Founder', 'Climate technology',
   'Tidewise sensors cost a tenth of the usual price and send alerts straight to a phone, giving small fish farms an early warning when the water turns dangerous.',
   'https://www.linkedin.com/in/demo-mei-lin-tan'),

  -- Isabella Rossi: hospitality and household apps (ShiftSync, PocketPantry)
  ('d0000000-0000-4000-8000-000000000015'::uuid, 'isabella-rossi', true,
   ARRAY['Hospitality operations', 'Workforce scheduling', 'Consumer apps', 'Product design', 'Growth', 'WhatsApp integrations']::text[],
   '[
     {"role": "Founder & CEO", "organization": "ShiftSync", "start_year": "2023", "end_year": "",
      "description": "Shift scheduling for multi-location cafes, built around WhatsApp. 310 locations."},
     {"role": "Founder", "organization": "PocketPantry", "start_year": "2025", "end_year": "",
      "description": "Shared household grocery lists with expiry reminders that cut food waste."},
     {"role": "Restaurant Manager", "organization": "Trattoria Group Milano", "start_year": "2012", "end_year": "2022",
      "description": "Built the weekly roster and managed a team of 40 across three locations."}
   ]'::jsonb,
   '[
     {"school": "Milan Institute of Hospitality", "degree": "Diploma", "field": "Hospitality Management", "start_year": "2008", "end_year": "2011"}
   ]'::jsonb,
   '[
     {"title": "310 locations on ShiftSync", "description": "Cafe and restaurant locations build their rosters in ShiftSync, with 3% monthly churn."},
     {"title": "14,000 PocketPantry downloads", "description": "A 4.6 store rating and 38% weekly retention."}
   ]'::jsonb,
   'Founder & CEO', 'Software for hospitality',
   'ShiftSync builds the schedule, lets staff swap shifts inside WhatsApp and produces payroll-ready timesheets for cafe managers who used to build rosters in spreadsheets.',
   'https://www.linkedin.com/in/demo-isabella-rossi'),

  -- Tomas Herrera: marketplaces (FleetShare, TutorTrail)
  ('d0000000-0000-4000-8000-000000000016'::uuid, 'tomas-herrera', true,
   ARRAY['Marketplaces', 'Logistics', 'Trust and safety', 'Payments and escrow', 'Operations', 'Spanish and English']::text[],
   '[
     {"role": "Co-founder & CEO", "organization": "FleetShare", "start_year": "2023", "end_year": "",
      "description": "Rent idle delivery vans by the day from local businesses. 420 vans listed in Bogota and Medellin."},
     {"role": "Founder", "organization": "TutorTrail", "start_year": "2025", "end_year": "",
      "description": "Vetted tutors for national exams, with payments held in escrow until the lesson happens."},
     {"role": "Operations Lead", "organization": "Andes Last-Mile", "start_year": "2016", "end_year": "2023",
      "description": "Ran dispatch for a delivery network of 300 drivers."}
   ]'::jsonb,
   '[
     {"school": "Andean Technical University", "degree": "BSc", "field": "Industrial Engineering", "start_year": "2009", "end_year": "2014"}
   ]'::jsonb,
   '[
     {"title": "1,900 rentals in a quarter", "description": "FleetShare handled 1,900 van rentals last quarter."},
     {"title": "40 tutors and 150 students", "description": "The TutorTrail prototype is live with its first tutors and students."}
   ]'::jsonb,
   'Co-founder & CEO', 'Marketplaces',
   'FleetShare lists idle vans with insurance and handover built in, helping small businesses earn from vehicles that sit unused while others scramble for one on busy days.',
   'https://www.linkedin.com/in/demo-tomas-herrera'),

  -- Noah Fischer: materials and chips (NanoShield, SynapseSort); no LinkedIn link
  ('d0000000-0000-4000-8000-000000000017'::uuid, 'noah-fischer', true,
   ARRAY['Materials science', 'Protective coatings', 'Embedded systems', 'Low-power chip design', 'Edge machine learning', 'Research and development']::text[],
   '[
     {"role": "Founder", "organization": "NanoShield", "start_year": "2024", "end_year": "",
      "description": "A self-healing protective coating that extends the life of offshore wind blades."},
     {"role": "Founder", "organization": "SynapseSort", "start_year": "2026", "end_year": "",
      "description": "Ultra-low-power firmware that lets small camera sensors recognise objects without the cloud."},
     {"role": "Research Scientist", "organization": "Alpine Materials Lab", "start_year": "2017", "end_year": "2024",
      "description": "Developed self-healing polymer coatings and tested them under accelerated ageing."}
   ]'::jsonb,
   '[
     {"school": "Rhine Valley Institute of Technology", "degree": "PhD", "field": "Materials Science", "start_year": "2013", "end_year": "2017"},
     {"school": "Alpine Technical University", "degree": "MSc", "field": "Electrical Engineering", "start_year": "2011", "end_year": "2013"}
   ]'::jsonb,
   '[
     {"title": "60% lower erosion in lab tests", "description": "The NanoShield coating eroded 60% less after accelerated ageing."},
     {"title": "Two letters of interest", "description": "SynapseSort has two letters of interest from sensor makers."}
   ]'::jsonb,
   'Founder', 'Deep technology',
   'NanoShield is a coating that seals micro-cracks as they form, reducing the expensive rope-access repair trips that offshore wind blades need.',
   NULL),

  -- Hana Yamamoto: speech and outdoors (VoiceBridge, TrailMates)
  ('d0000000-0000-4000-8000-000000000018'::uuid, 'hana-yamamoto', true,
   ARRAY['Speech recognition', 'Machine translation', 'Natural language processing', 'Customer support technology', 'Consumer apps', 'Python']::text[],
   '[
     {"role": "Founder", "organization": "VoiceBridge", "start_year": "2025", "end_year": "",
      "description": "Real-time speech translation for customer support teams in emerging markets."},
     {"role": "Founder", "organization": "TrailMates", "start_year": "2026", "end_year": "",
      "description": "Matches solo hikers into small, verified groups for weekend trails."},
     {"role": "Speech Researcher", "organization": "Kanto Language Labs", "start_year": "2016", "end_year": "2025",
      "description": "Worked on speech recognition for mixed-language conversations."}
   ]'::jsonb,
   '[
     {"school": "Tokyo Institute of Language Technology", "degree": "MSc", "field": "Computer Science", "start_year": "2014", "end_year": "2016"}
   ]'::jsonb,
   '[
     {"title": "Five languages in the VoiceBridge prototype", "description": "Agent satisfaction scored above 4 out of 5 in a pilot with one call centre."},
     {"title": "400 people on the TrailMates waiting list", "description": "Interest before a first version exists."}
   ]'::jsonb,
   'Founder', 'AI and language technology',
   'VoiceBridge translates calls and chats in real time, tuned for local accents and mixed-language speech, so support teams do not need a multilingual agent for every language.',
   'https://www.linkedin.com/in/demo-hana-yamamoto'),

  -- Omar Haddad: ledgers (RoyaltyRail, LandLedger)
  ('d0000000-0000-4000-8000-000000000019'::uuid, 'omar-haddad', true,
   ARRAY['Blockchain', 'Smart contracts', 'Digital rights', 'Public-sector technology', 'Security audits', 'Solidity']::text[],
   '[
     {"role": "Founder", "organization": "RoyaltyRail", "start_year": "2024", "end_year": "",
      "description": "Automatic royalty splits for independent musicians and their collaborators. Used by 160 artists."},
     {"role": "Founder", "organization": "LandLedger", "start_year": "2025", "end_year": "",
      "description": "A tamper-proof land title registry pilot for local governments."},
     {"role": "Blockchain Engineer", "organization": "Gulf Ledger Labs", "start_year": "2017", "end_year": "2024",
      "description": "Built ledger-based record systems for payments and registries."}
   ]'::jsonb,
   '[
     {"school": "Gulf Technical University", "degree": "BSc", "field": "Computer Engineering", "start_year": "2010", "end_year": "2014"}
   ]'::jsonb,
   '[
     {"title": "160 artists, 410 releases", "description": "RoyaltyRail pays collaborators automatically when income arrives."},
     {"title": "8,000 historic land records", "description": "LandLedger was tested with two municipalities on 8,000 historic records."}
   ]'::jsonb,
   'Founder', 'Blockchain',
   'RoyaltyRail records each royalty split on a public ledger and pays collaborators automatically, ending the spreadsheets, delays and disputes that follow a shared song.',
   'https://www.linkedin.com/in/demo-omar-haddad')
) AS m(user_id, slug, is_published, skills, experience, education, achievements, company_role, company_industry, company_description, linkedin_url)
JOIN auth.users u ON u.id = m.user_id
ON CONFLICT DO NOTHING;
