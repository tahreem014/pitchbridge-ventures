-- Entrepreneur profile & identity form: what an entrepreneur must complete before publishing a pitch.
--
-- Nothing new is stored. The form on /app/profile writes to tables that already exist:
--   public.profiles                full legal name (also the public name), photo, headline, bio, location, company,
--                                  website. Public, as before.
--   public.entrepreneur_microsites skills, education, work experience, achievements, LinkedIn. Public once published.
--   public.identity_verifications  the CNIC submission and its status. Private, as before
--                                  (20261201090000_identity_verification.sql).
-- This migration adds the rules that tie them together:
--   1. entrepreneur_profile_gaps(): what is still missing. The single definition, used by everything below.
--   2. my_profile_completion(): the same answer for the signed-in user only (the form and the new-pitch page).
--   3. ideas_identity_guard() now also needs a complete profile before a pitch can BECOME published. Pitches that are
--      already published stay published and editable, as before. API requests only (seeds and dashboard SQL pass).
--   4. The legal name is the public name: a submission's legal name must match the profile name, and while a
--      submission is pending or verified the profile name cannot be changed through the API. To correct it, the
--      reviewer rejects the submission (identity_review.decide) and the entrepreneur submits again.
--
-- Required (kept the same in src/lib/profileCompletion.ts):
--   name: at least 3 characters; photo; bio (professional introduction): at least 50 characters; at least one skill;
--   at least one education entry with a school; at least one work experience entry with a role and an organization;
--   an identity submission that is pending or verified (uploading a CNIC never makes anyone verified by itself).
-- Optional: headline, location, company, achievements, website, LinkedIn.
--
-- Error codes: PBID11 (legal name differs from the profile name), PBID20 (publishing blocked; DETAIL lists the
-- missing items), PBID30 (name locked).

-- 1. What is missing, as a list of keys: name, photo, bio, skills, education, experience, identity.
--    Reads the private identity table, so nobody can call it directly (it would reveal a pending submission).
CREATE OR REPLACE FUNCTION public.entrepreneur_profile_gaps(_uid uuid)
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT array_remove(ARRAY[
    CASE WHEN char_length(btrim(COALESCE(p.full_name, ''))) < 3 THEN 'name' END,
    CASE WHEN btrim(COALESCE(p.avatar_url, '')) = '' THEN 'photo' END,
    CASE WHEN char_length(btrim(COALESCE(p.bio, ''))) < 50 THEN 'bio' END,
    CASE WHEN NOT EXISTS (
      SELECT 1 FROM unnest(COALESCE(m.skills, '{}'::text[])) AS s(skill) WHERE btrim(COALESCE(s.skill, '')) <> ''
    ) THEN 'skills' END,
    CASE WHEN NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(COALESCE(m.education, '[]'::jsonb)) AS e(item)
       WHERE jsonb_typeof(e.item) = 'object' AND btrim(COALESCE(e.item ->> 'school', '')) <> ''
    ) THEN 'education' END,
    CASE WHEN NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(COALESCE(m.experience, '[]'::jsonb)) AS x(item)
       WHERE jsonb_typeof(x.item) = 'object'
         AND btrim(COALESCE(x.item ->> 'role', '')) <> '' AND btrim(COALESCE(x.item ->> 'organization', '')) <> ''
    ) THEN 'experience' END,
    CASE WHEN NOT EXISTS (
      SELECT 1 FROM public.identity_verifications v WHERE v.user_id = u.id AND v.status IN ('pending', 'verified')
    ) THEN 'identity' END
  ], NULL)
  FROM (SELECT _uid AS id) AS u
  LEFT JOIN public.profiles p ON p.id = u.id
  LEFT JOIN public.entrepreneur_microsites m ON m.user_id = u.id
$$;
REVOKE EXECUTE ON FUNCTION public.entrepreneur_profile_gaps(uuid) FROM PUBLIC, anon, authenticated;

-- 2. The signed-in user's own answer: {"complete": true|false, "missing": [...]}. Never about anyone else.
CREATE OR REPLACE FUNCTION public.my_profile_completion()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid uuid := auth.uid();
  _missing text[];
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to see your profile completion.' USING ERRCODE = '42501';
  END IF;
  _missing := public.entrepreneur_profile_gaps(_uid);
  RETURN jsonb_build_object('complete', cardinality(_missing) = 0, 'missing', to_jsonb(_missing));
END; $$;
REVOKE EXECUTE ON FUNCTION public.my_profile_completion() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_profile_completion() TO authenticated;

-- 3. Publishing needs the complete profile and identity form. Same trigger as before (ideas_identity_guard, created
--    in 20261201090000), so there is still one publishing rule, not two.
CREATE OR REPLACE FUNCTION public.ideas_identity_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _missing text[];
BEGIN
  IF NOT public.is_api_request() OR NEW.status IS DISTINCT FROM 'published' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'published' THEN
    RETURN NEW;
  END IF;
  _missing := public.entrepreneur_profile_gaps(NEW.user_id);
  IF cardinality(_missing) = 0 THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'PBID20: Complete your profile and identity form before publishing a pitch.'
    USING ERRCODE = '42501', DETAIL = 'missing: ' || array_to_string(_missing, ',');
END; $$;
REVOKE EXECUTE ON FUNCTION public.ideas_identity_guard() FROM PUBLIC, anon, authenticated;

-- 4a. A submission's legal name must be the profile name (compared without case or repeated spaces), so the name the
--     reviewer checks against the CNIC is the name the public sees and the badge stands next to.
CREATE OR REPLACE FUNCTION public.identity_verifications_name_match()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.is_api_request() AND NOT EXISTS (
    SELECT 1 FROM public.profiles p
     WHERE p.id = NEW.user_id AND identity_review.name_key(p.full_name) = identity_review.name_key(NEW.legal_name)
  ) THEN
    RAISE EXCEPTION 'PBID11: Your profile name must be your full legal name exactly as printed on your CNIC. Save it on your profile first.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END; $$;
REVOKE EXECUTE ON FUNCTION public.identity_verifications_name_match() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER identity_verifications_name_match BEFORE INSERT ON public.identity_verifications
FOR EACH ROW EXECUTE FUNCTION public.identity_verifications_name_match();

-- 4b. While a submission is pending or verified, the profile name cannot be changed through the API. Inserting a
--     profile (signup) is not affected. Dashboard SQL is not affected either.
CREATE OR REPLACE FUNCTION public.profiles_identity_name_lock()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.is_api_request()
     AND identity_review.name_key(NEW.full_name) IS DISTINCT FROM identity_review.name_key(OLD.full_name)
     AND EXISTS (SELECT 1 FROM public.identity_verifications v WHERE v.user_id = OLD.id AND v.status IN ('pending', 'verified')) THEN
    RAISE EXCEPTION 'PBID30: Your name is locked while your identity verification is pending or verified, because it must match your CNIC.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END; $$;
REVOKE EXECUTE ON FUNCTION public.profiles_identity_name_lock() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER profiles_identity_name_lock BEFORE UPDATE OF full_name ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.profiles_identity_name_lock();
