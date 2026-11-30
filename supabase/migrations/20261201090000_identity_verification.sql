-- Entrepreneur identity verification (CNIC) and the public "Verified" badge.
--
-- How a status is established
--   1. Submit. An entrepreneur uploads three photos (CNIC front, CNIC back, themselves holding the CNIC) to the
--      PRIVATE bucket identity-documents, inside a folder named after their user id, then calls
--      submit_identity_verification() with their legal name and CNIC number. The submission starts as 'pending'.
--   2. Review. Nothing in the app can mark anyone verified: there is no admin account and no admin page. A person the
--      platform operator authorises reviews pending submissions in the Supabase dashboard of this project (SQL editor
--      and Storage browser, which only project members can open) and records the decision with
--      identity_review.decide(). How to do that is in supabase/identity-review.md.
--      No automated CNIC check (such as NADRA Verisys) is integrated; every decision is recorded as 'manual_review'.
--   3. After a decision the full CNIC number is erased. Only the last four digits and a keyed hash (to notice the same
--      CNIC on two accounts) remain, and the reviewer deletes the photos (identity_review.photos_to_delete).
--
-- Statuses: no row = not submitted; 'pending'; 'verified'; 'rejected' (with a reason the entrepreneur sees; they may
-- submit again). A verified submission can later be withdrawn by recording 'rejected' on it.
--
-- The badge: verified_entrepreneurs() tells anyone which of the given users are verified. It only counts while the
-- public profile name is still the one the reviewer approved, so a verified account cannot rename itself into
-- someone else and keep the badge. Nothing else about the submission is public.
--
-- Publishing: a pitch can only BECOME published (insert, or a status change to 'published') when its owner's
-- submission is pending or verified. Pitches that are already published stay published and editable whatever the
-- verification status. Like the other guards, it applies to API requests only (seeds and dashboard SQL pass).
--
-- Error codes (the app maps them to messages): PBID01 to PBID10 from submitting, PBID20 from publishing.

-- 0. A key for the keyed hash of CNIC numbers. It lives in Supabase Vault (encrypted, not in database dumps), so the
--    stored hashes cannot be reversed by trying every possible CNIC number.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'identity_cnic_key') THEN
    PERFORM vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'), 'identity_cnic_key',
      'Key for the keyed hash of CNIC numbers (duplicate checks in identity verification). Never share or rotate casually.');
  END IF;
END $$;

-- Reviewer tools live in their own schema, which the API does not expose and app users cannot use.
CREATE SCHEMA IF NOT EXISTS identity_review;
REVOKE ALL ON SCHEMA identity_review FROM PUBLIC;

CREATE OR REPLACE FUNCTION identity_review.cnic_digest(_digits text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT encode(extensions.hmac(_digits, (SELECT s.decrypted_secret FROM vault.decrypted_secrets s WHERE s.name = 'identity_cnic_key'), 'sha256'), 'hex')
$$;
REVOKE EXECUTE ON FUNCTION identity_review.cnic_digest(text) FROM PUBLIC;

-- Names compare without regard to case or repeated spaces.
CREATE OR REPLACE FUNCTION identity_review.name_key(_name text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT lower(regexp_replace(btrim(COALESCE(_name, '')), '\s+', ' ', 'g'))
$$;

-- 1. Submissions. One row per submission, so earlier rejections stay on record.
CREATE TABLE public.identity_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'rejected')),
  legal_name text NOT NULL CHECK (char_length(legal_name) BETWEEN 3 AND 100),
  cnic_number text CHECK (cnic_number ~ '^[0-9]{13}$'),          -- only while pending; erased by the decision
  cnic_last4 text NOT NULL CHECK (cnic_last4 ~ '^[0-9]{4}$'),
  cnic_hash text NOT NULL CHECK (cnic_hash ~ '^[0-9a-f]{64}$'),
  front_path text NOT NULL,
  back_path text NOT NULL,
  selfie_path text NOT NULL,
  consent_text text NOT NULL,
  consented_at timestamptz NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  review_method text CHECK (review_method IN ('manual_review')),
  reviewed_by text CHECK (reviewed_by IS NULL OR char_length(reviewed_by) <= 100),
  verified_name text CHECK (verified_name IS NULL OR char_length(verified_name) <= 200),
  rejection_reason text CHECK (rejection_reason IS NULL OR char_length(rejection_reason) BETWEEN 3 AND 500),
  CONSTRAINT identity_verifications_state CHECK (
    (status = 'pending' AND cnic_number IS NOT NULL AND reviewed_at IS NULL AND review_method IS NULL
      AND verified_name IS NULL AND rejection_reason IS NULL)
    OR (status = 'verified' AND cnic_number IS NULL AND reviewed_at IS NOT NULL AND review_method IS NOT NULL
      AND verified_name IS NOT NULL AND rejection_reason IS NULL)
    OR (status = 'rejected' AND cnic_number IS NULL AND reviewed_at IS NOT NULL AND review_method IS NOT NULL
      AND rejection_reason IS NOT NULL)
  )
);
COMMENT ON TABLE public.identity_verifications IS
  'CNIC identity verification submissions. Private: owners read a few columns of their own rows; nobody else via the API.';

-- At most one open (pending or verified) submission per account, and one CNIC can verify only one account.
CREATE UNIQUE INDEX identity_verifications_one_open ON public.identity_verifications (user_id) WHERE status IN ('pending', 'verified');
CREATE UNIQUE INDEX identity_verifications_one_account_per_cnic ON public.identity_verifications (cnic_hash) WHERE status = 'verified';
CREATE INDEX identity_verifications_user_time ON public.identity_verifications (user_id, submitted_at DESC);

ALTER TABLE public.identity_verifications ENABLE ROW LEVEL SECURITY;
-- No direct writes from the app at all (submitting goes through the function below) and no reads by others.
-- The owner may read only these columns of their own rows: never the CNIC number, its hash or the photo paths.
REVOKE ALL ON public.identity_verifications FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, user_id, status, legal_name, cnic_last4, submitted_at, reviewed_at, verified_name, rejection_reason)
  ON public.identity_verifications TO authenticated;
CREATE POLICY "owners read their own identity verification" ON public.identity_verifications
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

-- 2. The private bucket. Images only, 5 MB each. An entrepreneur can add files to their own folder; they can see them
--    only during the first hour (enough for the upload itself) and can never change or list older ones. Nobody else
--    has any access through the API; reviewers use the dashboard.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('identity-documents', 'identity-documents', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE
  SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE POLICY "entrepreneurs upload their identity photos" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'identity-documents'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  AND public.has_role((SELECT auth.uid()), 'entrepreneur')
);
CREATE POLICY "entrepreneurs see their identity photos while uploading" ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'identity-documents'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  AND created_at > now() - interval '1 hour'
);

-- 3. Submitting. Checks everything on the server; the photos must really be in the entrepreneur's own folder.
CREATE OR REPLACE FUNCTION public.submit_identity_verification(
  _legal_name text, _cnic text, _front_path text, _back_path text, _selfie_path text, _consent boolean
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  _name text := regexp_replace(btrim(COALESCE(_legal_name, '')), '\s+', ' ', 'g');
  _digits text := regexp_replace(COALESCE(_cnic, ''), '[\s-]', '', 'g');
  _paths text[] := ARRAY[_front_path, _back_path, _selfie_path];
  _path text;
  _meta jsonb;
  _type text;
  _row public.identity_verifications;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'PBID01: Sign in to verify your identity.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_role(_uid, 'entrepreneur') THEN
    RAISE EXCEPTION 'PBID02: Only entrepreneur accounts verify their identity.' USING ERRCODE = '42501';
  END IF;

  -- One check at a time per account, so a double click cannot create two submissions.
  PERFORM pg_advisory_xact_lock(hashtextextended('identity-verification:' || _uid::text, 0));
  IF EXISTS (SELECT 1 FROM public.identity_verifications WHERE user_id = _uid AND status = 'verified') THEN
    RAISE EXCEPTION 'PBID04: Your identity is already verified.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.identity_verifications WHERE user_id = _uid AND status = 'pending') THEN
    RAISE EXCEPTION 'PBID03: Your identity verification is already waiting for review.';
  END IF;
  IF (SELECT count(*) FROM public.identity_verifications WHERE user_id = _uid AND submitted_at > now() - interval '24 hours') >= 3 THEN
    RAISE EXCEPTION 'PBID05: You can submit at most three times a day. Please try again tomorrow.';
  END IF;

  IF char_length(_name) < 3 OR char_length(_name) > 100 OR _name ~ '[0-9]' OR _name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'PBID06: Enter your full legal name exactly as it is printed on your CNIC.';
  END IF;
  IF _digits !~ '^[0-9]{13}$' THEN
    RAISE EXCEPTION 'PBID07: Enter your 13-digit CNIC number, for example 35202-1234567-1.';
  END IF;
  IF _consent IS NOT TRUE THEN
    RAISE EXCEPTION 'PBID08: Confirm that the CNIC is yours and that you agree to the review.';
  END IF;

  IF _front_path IS NULL OR _back_path IS NULL OR _selfie_path IS NULL
     OR _front_path = _back_path OR _front_path = _selfie_path OR _back_path = _selfie_path THEN
    RAISE EXCEPTION 'PBID09: Add all three photos: the front of your CNIC, the back, and you holding it.';
  END IF;
  FOREACH _path IN ARRAY _paths LOOP
    IF (storage.foldername(_path))[1] IS DISTINCT FROM _uid::text THEN
      RAISE EXCEPTION 'PBID09: Add all three photos: the front of your CNIC, the back, and you holding it.';
    END IF;
    _meta := NULL;
    SELECT o.metadata INTO _meta FROM storage.objects o
     WHERE o.bucket_id = 'identity-documents' AND o.name = _path
     ORDER BY o.created_at DESC LIMIT 1;
    _type := lower(btrim(split_part(COALESCE(_meta ->> 'mimetype', ''), ';', 1)));
    IF _meta IS NULL OR (_meta ->> 'size') IS NULL OR (_meta ->> 'size')::bigint <= 0 OR (_meta ->> 'size')::bigint > 5242880
       OR _type NOT IN ('image/jpeg', 'image/png', 'image/webp') THEN
      RAISE EXCEPTION 'PBID10: One of the photos did not upload correctly. Please choose it again.';
    END IF;
  END LOOP;

  INSERT INTO public.identity_verifications
    (user_id, legal_name, cnic_number, cnic_last4, cnic_hash, front_path, back_path, selfie_path, consent_text, consented_at)
  VALUES
    (_uid, _name, _digits, right(_digits, 4), identity_review.cnic_digest(_digits), _front_path, _back_path, _selfie_path,
     'I confirm that this CNIC is mine and that the details I entered match it. I agree that PitchBridge may review these photos to verify my identity, and I understand that they are deleted after the review.',
     now())
  RETURNING * INTO _row;

  RETURN jsonb_build_object('id', _row.id, 'status', _row.status, 'submitted_at', _row.submitted_at);
END; $$;
REVOKE EXECUTE ON FUNCTION public.submit_identity_verification(text, text, text, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_identity_verification(text, text, text, text, text, boolean) TO authenticated;

-- 4. The badge. Anyone (signed in or not) may ask which of the given users are verified; nothing else is returned.
CREATE OR REPLACE FUNCTION public.verified_entrepreneurs(_user_ids uuid[])
RETURNS TABLE (user_id uuid, verified_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT v.user_id, v.reviewed_at
    FROM public.identity_verifications v
    JOIN public.profiles p ON p.id = v.user_id
   WHERE v.status = 'verified'
     AND v.user_id = ANY (COALESCE(_user_ids[1:200], '{}'))
     AND identity_review.name_key(p.full_name) = identity_review.name_key(v.verified_name)
$$;
REVOKE EXECUTE ON FUNCTION public.verified_entrepreneurs(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verified_entrepreneurs(uuid[]) TO anon, authenticated;

-- 5. Publishing needs a submitted (pending) or verified identity. Already published pitches are never affected.
CREATE OR REPLACE FUNCTION public.ideas_identity_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_api_request() OR NEW.status IS DISTINCT FROM 'published' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'published' THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM public.identity_verifications v WHERE v.user_id = NEW.user_id AND v.status IN ('pending', 'verified')) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'PBID20: Verify your identity before publishing a pitch.' USING ERRCODE = '42501';
END; $$;
REVOKE EXECUTE ON FUNCTION public.ideas_identity_guard() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER ideas_identity_guard BEFORE INSERT OR UPDATE OF status ON public.ideas
FOR EACH ROW EXECUTE FUNCTION public.ideas_identity_guard();

-- 6. Reviewer tools (dashboard SQL editor only). See supabase/identity-review.md.

-- Pending submissions, oldest first, with what the reviewer needs to compare against the photos.
CREATE OR REPLACE VIEW identity_review.queue AS
SELECT v.id AS submission_id,
       v.submitted_at,
       v.user_id,
       u.email,
       p.full_name AS public_name,
       v.legal_name,
       substr(v.cnic_number, 1, 5) || '-' || substr(v.cnic_number, 6, 7) || '-' || substr(v.cnic_number, 13, 1) AS cnic_number,
       v.front_path,
       v.back_path,
       v.selfie_path,
       (SELECT count(*) FROM public.identity_verifications d
         WHERE d.cnic_hash = v.cnic_hash AND d.user_id <> v.user_id AND d.status = 'verified') AS same_cnic_verified_on_other_accounts,
       (SELECT count(DISTINCT d.user_id) FROM public.identity_verifications d
         WHERE d.cnic_hash = v.cnic_hash AND d.user_id <> v.user_id) AS same_cnic_submitted_by_other_accounts,
       (SELECT count(*) FROM public.identity_verifications r
         WHERE r.user_id = v.user_id AND r.status = 'rejected') AS earlier_rejections
  FROM public.identity_verifications v
  JOIN auth.users u ON u.id = v.user_id
  LEFT JOIN public.profiles p ON p.id = v.user_id
 WHERE v.status = 'pending'
 ORDER BY v.submitted_at;

-- Photos that should no longer be kept: those of decided submissions, and uploads older than a day that never
-- became part of a submission. Never a photo a pending submission still needs. Delete them in the dashboard's
-- Storage browser (SQL cannot delete stored files).
CREATE OR REPLACE VIEW identity_review.photos_to_delete AS
SELECT o.name AS path,
       o.created_at AS uploaded_at,
       (SELECT max(v.reviewed_at) FROM public.identity_verifications v
         WHERE o.name IN (v.front_path, v.back_path, v.selfie_path)) AS decided_at
  FROM storage.objects o
 WHERE o.bucket_id = 'identity-documents'
   AND NOT EXISTS (SELECT 1 FROM public.identity_verifications v
                    WHERE v.status = 'pending' AND o.name IN (v.front_path, v.back_path, v.selfie_path))
   AND (EXISTS (SELECT 1 FROM public.identity_verifications v
                 WHERE v.status IN ('verified', 'rejected') AND o.name IN (v.front_path, v.back_path, v.selfie_path))
        OR o.created_at < now() - interval '1 day')
 ORDER BY o.created_at;

-- Records a decision. _decision is 'verified' or 'rejected'; a rejection needs a reason, which the entrepreneur sees.
-- Rejecting a verified submission withdraws the badge. The full CNIC number is erased either way.
CREATE OR REPLACE FUNCTION identity_review.decide(
  _submission_id uuid, _decision text, _reason text DEFAULT NULL, _reviewed_by text DEFAULT NULL
)
RETURNS text LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  _v public.identity_verifications;
  _public_name text;
  _why text := NULLIF(regexp_replace(btrim(COALESCE(_reason, '')), '\s+', ' ', 'g'), '');
  _who text := NULLIF(left(btrim(COALESCE(_reviewed_by, '')), 100), '');
BEGIN
  IF public.is_api_request() THEN
    RAISE EXCEPTION 'Identity decisions can only be recorded from the Supabase dashboard.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO _v FROM public.identity_verifications WHERE id = _submission_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'There is no submission with id %.', _submission_id;
  END IF;

  IF _decision = 'verified' THEN
    IF _v.status <> 'pending' THEN
      RAISE EXCEPTION 'Only a pending submission can be verified; this one is %.', _v.status;
    END IF;
    IF EXISTS (SELECT 1 FROM public.identity_verifications d
                WHERE d.cnic_hash = _v.cnic_hash AND d.status = 'verified' AND d.user_id <> _v.user_id) THEN
      RAISE EXCEPTION 'This CNIC already verifies another account. Reject this submission instead.';
    END IF;
    SELECT NULLIF(btrim(p.full_name), '') INTO _public_name FROM public.profiles p WHERE p.id = _v.user_id;
    IF _public_name IS NULL THEN
      RAISE EXCEPTION 'The entrepreneur has no public profile name yet, so the badge would have nothing to stand next to. Reject with a reason asking them to add it.';
    END IF;
    UPDATE public.identity_verifications
       SET status = 'verified', reviewed_at = now(), review_method = 'manual_review', reviewed_by = _who,
           verified_name = _public_name, cnic_number = NULL
     WHERE id = _v.id;
    INSERT INTO public.notifications (user_id, title, body, link, type)
    VALUES (_v.user_id, 'Your identity is verified',
            'The Verified badge now shows next to your name on your pitches and your public microsite.',
            '/app/verification', 'identity_verification');
    RETURN format('Verified %s (shown as "%s"). Now delete the photos listed in identity_review.photos_to_delete.', _v.legal_name, _public_name);

  ELSIF _decision = 'rejected' THEN
    IF _v.status = 'rejected' THEN
      RAISE EXCEPTION 'This submission is already rejected.';
    END IF;
    IF _why IS NULL OR char_length(_why) < 3 THEN
      RAISE EXCEPTION 'Give a reason of at least 3 characters. The entrepreneur sees it, so do not include the CNIC number.';
    END IF;
    UPDATE public.identity_verifications
       SET status = 'rejected', reviewed_at = now(), review_method = 'manual_review', reviewed_by = _who,
           rejection_reason = left(_why, 500), cnic_number = NULL
     WHERE id = _v.id;
    INSERT INTO public.notifications (user_id, title, body, link, type)
    VALUES (_v.user_id,
            CASE WHEN _v.status = 'verified' THEN 'Your Verified badge was withdrawn' ELSE 'Your identity verification was not approved' END,
            left(_why, 500), '/app/verification', 'identity_verification');
    RETURN format('Rejected the submission of %s. Now delete the photos listed in identity_review.photos_to_delete.', _v.legal_name);

  ELSE
    RAISE EXCEPTION 'The decision must be ''verified'' or ''rejected''.';
  END IF;
END; $$;
REVOKE EXECUTE ON FUNCTION identity_review.decide(uuid, text, text, text) FROM PUBLIC;
