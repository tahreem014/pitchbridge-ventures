-- Demo data for the contribution history (migration 20261129090000_idea_contributions.sql).
-- Milestones, tasks and contributions on the two demo ideas that already have fully signed agreements:
--   * Lumora Health (founder Amara Okafor; signed investors Priya Nair and the first real user)
--   * SkillSwap (sample) (the first real user is the founder; signed investor Elena Petrova)
-- so both sides can be tried: the first real user has a contribution waiting for their review as a founder (Elena's),
-- and one of their own waiting for Amara's review as a participant. It also describes SkillSwap's version 3.
-- Run after demo-data.sql. Safe to run again: rows have fixed ids and are skipped when they exist.
--
-- Undo (in this order):
--   DELETE FROM public.idea_contributions WHERE id::text LIKE '9b000000-%';
--   DELETE FROM public.idea_milestones WHERE id::text LIKE '9a000000-%';
--   DELETE FROM public.notifications WHERE id::text LIKE 'e0000000-0000-4000-8000-0000000002%';
--   UPDATE public.pitch_versions SET change_note = NULL, is_major = false, noted_at = NULL
--    WHERE idea_id = 'a0000000-0000-4000-8000-000000000012' AND version = 3;

DO $do$
DECLARE
  me uuid;
  amara constant uuid := 'd0000000-0000-4000-8000-000000000001';
  priya constant uuid := 'd0000000-0000-4000-8000-000000000005';
  elena constant uuid := 'd0000000-0000-4000-8000-000000000007';
  lumora constant uuid := 'a0000000-0000-4000-8000-000000000001';
  skillswap constant uuid := 'a0000000-0000-4000-8000-000000000012';
BEGIN
  SELECT id INTO me FROM auth.users WHERE email NOT LIKE '%@demo.pitchbridge.test' ORDER BY created_at LIMIT 1;

  -- Lumora Health: the founder's milestones and the work of both investors.
  IF EXISTS (SELECT 1 FROM public.agreements WHERE id = 'f0000000-0000-4000-8000-000000000001' AND status = 'executed') THEN
    INSERT INTO public.idea_milestones (id, idea_id, kind, title, description, due_date, status, created_by, created_at, closed_by, closed_at, closing_note) VALUES
    ('9a000000-0000-4000-8000-000000000001', lumora, 'milestone', 'Pilot in three rural clinics',
     'Run the symptom check for four weeks in three clinics with one nurse each, and measure how often urgent patients are seen first.',
     current_date - 26, 'completed', amara, now() - interval '45 days', amara, now() - interval '25 days',
     'Ran in three clinics in Ogun State. Urgent patients were seen first in 92% of cases.'),
    ('9a000000-0000-4000-8000-000000000002', lumora, 'task', 'Offline mode for low-signal areas',
     'Keep the symptom check working with no network and sync when the phone is back online.',
     current_date + 20, 'planned', amara, now() - interval '20 days', NULL, NULL, NULL),
    ('9a000000-0000-4000-8000-000000000003', lumora, 'milestone', 'Nurse training video series',
     'Five short videos that teach new staff the triage steps.', current_date + 45, 'planned', amara, now() - interval '10 days', NULL, NULL, NULL)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.idea_contributions (id, idea_id, contributor_id, contributor_name, contributor_role, agreement_id, category, title, description,
                                           contributed_on, pitch_version, milestone_id, status, reviewed_by, reviewed_at, review_note, created_at) VALUES
    ('9b000000-0000-4000-8000-000000000001', lumora, amara, 'Amara Okafor', 'founder', NULL, 'research_planning', 'Wrote the triage protocol',
     'Turned the WHO emergency triage guidance into twelve yes/no questions a nurse can answer in under two minutes.',
     current_date - 50, 1, NULL, 'recorded', NULL, NULL, NULL, now() - interval '48 days'),
    ('9b000000-0000-4000-8000-000000000002', lumora, priya, 'Priya Nair', 'investor', 'f0000000-0000-4000-8000-000000000001', 'business_strategy',
     'Introduced two NGO partners for the pilot',
     'Connected Lumora with two health NGOs that already work with rural clinics; both agreed to host the pilot and share their patient flow data.',
     current_date - 36, NULL, '9a000000-0000-4000-8000-000000000001', 'acknowledged', amara, now() - interval '33 days',
     'Both partners joined the pilot. Thank you!', now() - interval '35 days'),
    ('9b000000-0000-4000-8000-000000000003', lumora, amara, 'Amara Okafor', 'founder', NULL, 'product_development', 'Ran the clinic pilot',
     'Trained the three nurses, ran the pilot for four weeks and wrote the pilot report.',
     current_date - 25, NULL, '9a000000-0000-4000-8000-000000000001', 'recorded', NULL, NULL, NULL, now() - interval '25 days')
    ON CONFLICT (id) DO NOTHING;
  END IF;

  -- The first real user's own contribution to Lumora, waiting for Amara's review.
  IF me IS NOT NULL AND EXISTS (SELECT 1 FROM public.agreements WHERE id = 'f0000000-0000-4000-8000-000000000002' AND status = 'executed' AND investor_id = me) THEN
    INSERT INTO public.idea_contributions (id, idea_id, contributor_id, contributor_name, contributor_role, agreement_id, category, title, description,
                                           contributed_on, status, created_at)
    SELECT '9b000000-0000-4000-8000-000000000004', lumora, me, NULLIF(btrim(p.full_name), ''), 'investor', 'f0000000-0000-4000-8000-000000000002', 'marketing',
           'Drafted the clinic outreach email',
           'Wrote the email and one-page flyer used to invite the next ten clinics to the offline-mode trial.',
           current_date - 3, 'pending', now() - interval '3 days'
      FROM public.profiles p WHERE p.id = me
    ON CONFLICT (id) DO NOTHING;
  END IF;

  -- SkillSwap (sample): the founder is the first real user.
  IF me IS NOT NULL AND EXISTS (SELECT 1 FROM public.ideas WHERE id = skillswap AND user_id = me)
     AND EXISTS (SELECT 1 FROM public.agreements WHERE id = 'f0000000-0000-4000-8000-000000000003' AND status = 'executed') THEN
    INSERT INTO public.idea_milestones (id, idea_id, kind, title, description, due_date, status, created_by, created_at, closed_by, closed_at, closing_note) VALUES
    ('9a000000-0000-4000-8000-000000000011', skillswap, 'task', 'Matching algorithm, first version',
     'Match students by what they offer, what they want to learn and when they are free.', current_date - 5, 'completed', me,
     now() - interval '13 days', me, now() - interval '6 days', 'Matches 80% of test students within a day.'),
    ('9a000000-0000-4000-8000-000000000012', skillswap, 'milestone', 'Campus pilot at one university',
     'Launch with one student union and reach 300 active students in the first month.', current_date + 18, 'planned', me,
     now() - interval '12 days', NULL, NULL, NULL)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.idea_contributions (id, idea_id, contributor_id, contributor_name, contributor_role, agreement_id, category, title, description,
                                           contributed_on, pitch_version, milestone_id, status, reviewed_by, reviewed_at, review_note, created_at)
    SELECT v.* FROM (VALUES
      ('9b000000-0000-4000-8000-000000000011'::uuid, skillswap, me, (SELECT NULLIF(btrim(full_name), '') FROM public.profiles WHERE id = me), 'founder', NULL::uuid,
       'technical'::public.contribution_category, 'Built the matching prototype',
       'Built the first version of the matching algorithm and tested it with 40 students from two departments.',
       current_date - 6, NULL::integer, '9a000000-0000-4000-8000-000000000011'::uuid, 'recorded', NULL::uuid, NULL::timestamptz, NULL::text, now() - interval '6 days'),
      ('9b000000-0000-4000-8000-000000000012'::uuid, skillswap, elena, 'Elena Petrova', 'investor', 'f0000000-0000-4000-8000-000000000003'::uuid,
       'marketing'::public.contribution_category, 'Introduced the student union',
       'Introduced SkillSwap to the student union at her former university, which agreed to host the campus pilot.',
       current_date - 9, NULL::integer, '9a000000-0000-4000-8000-000000000012'::uuid, 'acknowledged', me, now() - interval '8 days',
       'The union confirmed the pilot. Great introduction.', now() - interval '9 days'),
      ('9b000000-0000-4000-8000-000000000013'::uuid, skillswap, elena, 'Elena Petrova', 'investor', 'f0000000-0000-4000-8000-000000000003'::uuid,
       'business_strategy'::public.contribution_category, 'Credit model for skill hours',
       'Proposed that each hour taught earns one credit and that campuses pay a licence for premium features, so students never pay per hour.',
       current_date - 2, (SELECT max(version) FROM public.pitch_versions WHERE idea_id = skillswap), NULL::uuid, 'pending', NULL::uuid, NULL::timestamptz, NULL::text, now() - interval '2 days')
    ) AS v(id, idea_id, contributor_id, contributor_name, contributor_role, agreement_id, category, title, description,
           contributed_on, pitch_version, milestone_id, status, reviewed_by, reviewed_at, review_note, created_at)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.notifications (id, user_id, title, body, link, type, read_at, created_at) VALUES
    ('e0000000-0000-4000-8000-000000000201', me, 'Contribution to review on SkillSwap (sample)',
     'Elena Petrova recorded a contribution: "Credit model for skill hours". Acknowledge it or decline it.',
     '/app/ideas/' || skillswap::text || '/history', 'contribution', NULL, now() - interval '2 days')
    ON CONFLICT (id) DO NOTHING;

    -- Version 3 made by demo-data.sql (revised financial estimates) is described as an important change of direction.
    UPDATE public.pitch_versions
       SET change_note = 'Moved the revenue plan to campus licences; financial estimates revised to match.', is_major = true, noted_at = created_at
     WHERE idea_id = skillswap AND version = 3 AND noted_at IS NULL AND changed_fields = ARRAY['details.financial_estimates'];
  END IF;
END
$do$;
