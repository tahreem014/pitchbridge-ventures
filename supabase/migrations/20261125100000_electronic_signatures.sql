-- Electronic signatures for investment agreements.
--
-- Until now a party "confirmed" an agreement with one click. From now on each party SIGNS it electronically:
--   1. they read the whole agreement (recorded, and required by the database),
--   2. they type their full legal name and tick that they agree to sign electronically,
--   3. they enter a one-time code emailed to the address registered on their account,
--   4. the database records the signature. When both parties have signed the same version, the agreement is
--      fully signed, the money counts as raised, and the server stores a signed PDF that can no longer change.
--
-- What is reused: `agreements`, `agreement_confirmations` (it becomes the signature record), `agreement_events`
-- (the timeline; it also records the "reviewed" step), `notifications`, and the existing save/cancel functions.
-- The only new table is `agreement_email_challenges`, which holds the state of the emailed codes. It never
-- holds a code (only a keyed hash), and no signed-in user can read it.
--
-- A typed name plus an emailed code is an electronic signature with a consent record. It is not a
-- certificate-based digital signature, and the documents say so. This is not legal advice.
--
-- Error codes (SQLSTATE) used by the functions, so the app can tell cases apart:
--   PB001 not found / not a party     PB002 not open for signing     PB003 the terms changed
--   PB004 not reviewed yet            PB005 too many codes           PB006 expired
--   PB007 email not verified          PB008 no email on the account  PB009 bad name or no consent
--   PB010 finalised, cannot change    PB011 old template             PB012 already signed this version
--   PB013 old confirm path is closed  PB099 bad input

-- 1. Agreements: two new endings, a signing deadline, and the stored signed PDF.
ALTER TABLE public.agreements DROP CONSTRAINT agreements_status;
ALTER TABLE public.agreements ADD CONSTRAINT agreements_status CHECK (status IN ('draft', 'executed', 'cancelled', 'rejected', 'expired'));

ALTER TABLE public.agreements
  ADD COLUMN expires_at timestamptz,
  ADD COLUMN rejected_at timestamptz,
  ADD COLUMN rejected_by uuid,
  ADD COLUMN rejection_reason text,
  ADD COLUMN expired_at timestamptz,
  ADD COLUMN final_pdf_path text,
  ADD COLUMN final_pdf_sha256 text,
  ADD COLUMN final_pdf_at timestamptz;

-- Agreements still waiting for signatures get a fresh 14 days; new ones get it by default.
UPDATE public.agreements SET expires_at = now() + interval '14 days' WHERE status = 'draft';
ALTER TABLE public.agreements ALTER COLUMN expires_at SET DEFAULT (now() + interval '14 days');

ALTER TABLE public.agreements
  ADD CONSTRAINT agreements_rejected_consistent CHECK ((status = 'rejected') = (rejected_at IS NOT NULL)),
  ADD CONSTRAINT agreements_expired_consistent CHECK ((status = 'expired') = (expired_at IS NOT NULL)),
  ADD CONSTRAINT agreements_reason_length CHECK (rejection_reason IS NULL OR char_length(rejection_reason) <= 500),
  ADD CONSTRAINT agreements_final_pdf_consistent CHECK (
    (final_pdf_path IS NULL) = (final_pdf_sha256 IS NULL)
    AND (final_pdf_path IS NULL) = (final_pdf_at IS NULL)
    AND (final_pdf_path IS NULL OR (status = 'executed' AND final_pdf_sha256 ~ '^[0-9a-f]{64}$' AND final_pdf_path LIKE id::text || '/%'))
  );

-- 2. The signature record. Rows written by the old one-click confirmation stay as they are ('confirm').
ALTER TABLE public.agreement_confirmations
  ADD COLUMN signature_method text NOT NULL DEFAULT 'confirm',
  ADD COLUMN signature_name text,
  ADD COLUMN consent_given boolean NOT NULL DEFAULT false,
  ADD COLUMN consent_text text,
  ADD COLUMN reviewed_at timestamptz,
  ADD COLUMN email_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN email_verified_at timestamptz,
  ADD COLUMN challenge_id uuid;

-- 3. The state of the emailed codes. Only the server functions touch this table.
CREATE TABLE public.agreement_email_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id uuid NOT NULL REFERENCES public.agreements(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  version integer NOT NULL,
  email text NOT NULL,
  code_hash text NOT NULL,                       -- keyed hash made by the server function; the code itself is never stored
  attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  verified_at timestamptz,
  consumed_at timestamptz,
  voided_at timestamptz,
  CONSTRAINT agreement_email_challenges_hash CHECK (code_hash ~ '^[0-9a-f]{64}$')
);
CREATE INDEX idx_agreement_email_challenges ON public.agreement_email_challenges (agreement_id, user_id, version, created_at DESC);
ALTER TABLE public.agreement_email_challenges ENABLE ROW LEVEL SECURITY;      -- no policies: no one can read or write it through the API
REVOKE ALL ON public.agreement_email_challenges FROM anon, authenticated;

ALTER TABLE public.agreement_confirmations
  ADD CONSTRAINT agreement_confirmations_challenge FOREIGN KEY (challenge_id) REFERENCES public.agreement_email_challenges(id),
  ADD CONSTRAINT agreement_confirmations_method CHECK (signature_method IN ('confirm', 'typed_name_otp')),
  ADD CONSTRAINT agreement_signatures_complete CHECK (
    signature_method = 'confirm'
    OR (signature_name IS NOT NULL AND char_length(signature_name) BETWEEN 3 AND 120
        AND consent_given AND consent_text IS NOT NULL AND reviewed_at IS NOT NULL
        AND email IS NOT NULL AND email_verified AND email_verified_at IS NOT NULL AND challenge_id IS NOT NULL)
  );

-- 4. Agreements already written on the old template and still waiting move to the new one as a NEW version, so
--    nobody signs wording they did not see. Their earlier one-click confirmations belong to the old version and
--    no longer count. Signed and cancelled agreements are left exactly as they were.
WITH moved AS (
  UPDATE public.agreements a
     SET template_version = 'agreement-template-v2',
         version = a.version + 1,
         terms_hash = public.agreement_hash('agreement-template-v2', a.proposal_id, a.idea_id, a.investor_id, a.entrepreneur_id, a.agreement_type, a.amount, a.terms, a.version + 1),
         expires_at = now() + interval '14 days'
   WHERE a.status = 'draft' AND a.template_version = 'agreement-template-v1'
  RETURNING a.id, a.version, a.investor_id, a.entrepreneur_id, a.idea_id
), logged AS (
  INSERT INTO public.agreement_events (agreement_id, actor_id, event, version, details)
  SELECT m.id, NULL, 'template_upgraded', m.version, jsonb_build_object('changed', '[]'::jsonb) FROM moved m
)
INSERT INTO public.notifications (user_id, title, body, link, type)
SELECT party.user_id, 'Agreement ready for electronic signing',
       'The agreement for ' || COALESCE(i.title, 'your deal') || ' now uses electronic signatures. Review version ' || m.version || ' and sign it.',
       '/app/agreements/' || m.id, 'agreement'
FROM moved m
LEFT JOIN public.ideas i ON i.id = m.idea_id
CROSS JOIN LATERAL (VALUES (m.investor_id), (m.entrepreneur_id)) AS party(user_id);

-- 5. Nothing silently changes once it is final.
--    * An agreement's parties, project and amount never change.
--    * Once an agreement is no longer a draft (signed, cancelled, rejected, expired) nothing about it changes,
--      except that the stored signed PDF is attached once.
--    * Signatures and the timeline are append-only.
--    Updates made by a database foreign-key action (for example deleting a user sets a link to NULL) run inside
--    another trigger, and are let through so accounts can still be removed.
CREATE OR REPLACE FUNCTION public.guard_agreement_changes()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE _volatile constant text[] := ARRAY['updated_at', 'final_pdf_path', 'final_pdf_sha256', 'final_pdf_at'];
BEGIN
  IF pg_trigger_depth() > 1 THEN RETURN NEW; END IF;
  IF NEW.id <> OLD.id OR NEW.proposal_id <> OLD.proposal_id OR NEW.idea_id <> OLD.idea_id
     OR NEW.investor_id <> OLD.investor_id OR NEW.entrepreneur_id <> OLD.entrepreneur_id OR NEW.amount <> OLD.amount THEN
    RAISE EXCEPTION 'The parties, the project and the amount of an agreement cannot be changed' USING ERRCODE = 'PB010';
  END IF;
  IF OLD.status <> 'draft' THEN
    IF (to_jsonb(NEW) - _volatile) IS DISTINCT FROM (to_jsonb(OLD) - _volatile) THEN
      RAISE EXCEPTION 'A finalised agreement cannot be changed. Make a new agreement instead' USING ERRCODE = 'PB010';
    END IF;
    IF OLD.final_pdf_path IS NOT NULL AND (NEW.final_pdf_path IS DISTINCT FROM OLD.final_pdf_path
       OR NEW.final_pdf_sha256 IS DISTINCT FROM OLD.final_pdf_sha256 OR NEW.final_pdf_at IS DISTINCT FROM OLD.final_pdf_at) THEN
      RAISE EXCEPTION 'The signed PDF is already stored and cannot be replaced' USING ERRCODE = 'PB010';
    END IF;
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER agreements_guard BEFORE UPDATE ON public.agreements FOR EACH ROW EXECUTE FUNCTION public.guard_agreement_changes();

CREATE OR REPLACE FUNCTION public.guard_append_only()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Signatures and the timeline of an agreement cannot be changed' USING ERRCODE = 'PB010';
END; $$;
CREATE TRIGGER agreement_confirmations_append_only BEFORE UPDATE ON public.agreement_confirmations FOR EACH ROW EXECUTE FUNCTION public.guard_append_only();
CREATE TRIGGER agreement_events_append_only BEFORE UPDATE ON public.agreement_events FOR EACH ROW EXECUTE FUNCTION public.guard_append_only();

-- 6. The signed PDFs: a private bucket. The two parties of an agreement can read the files in its folder; there is
--    no insert, update or delete policy, so only the server function (service role) can write, and it never overwrites.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('signed-agreements', 'signed-agreements', false, 5242880, ARRAY['application/pdf'])
ON CONFLICT (id) DO UPDATE
  SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE POLICY "parties read their signed agreements" ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'signed-agreements' AND EXISTS (
  SELECT 1 FROM public.agreements a
  WHERE a.id::text = (storage.foldername(name))[1] AND (a.investor_id = auth.uid() OR a.entrepreneur_id = auth.uid())));

-- 7. The checks every signing step shares. Not callable from the API.
CREATE OR REPLACE FUNCTION public.assert_can_sign(a public.agreements, _user uuid, _version integer)
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF a.status <> 'draft' THEN RAISE EXCEPTION 'This agreement is not open for signing' USING ERRCODE = 'PB002'; END IF;
  IF a.expires_at IS NOT NULL AND a.expires_at <= now() THEN RAISE EXCEPTION 'This agreement has expired' USING ERRCODE = 'PB006'; END IF;
  IF a.template_version = 'agreement-template-v1' THEN
    RAISE EXCEPTION 'This agreement uses the older template. Save its terms once to move it to electronic signing' USING ERRCODE = 'PB011';
  END IF;
  IF _version IS DISTINCT FROM a.version THEN RAISE EXCEPTION 'The terms changed. Please review the latest version before signing' USING ERRCODE = 'PB003'; END IF;
  PERFORM public.validate_agreement_terms(a.agreement_type, a.amount, a.terms, true);
  IF EXISTS (SELECT 1 FROM public.agreement_confirmations c WHERE c.agreement_id = a.id AND c.version = a.version AND c.user_id = _user) THEN
    RAISE EXCEPTION 'You have already signed this version' USING ERRCODE = 'PB012';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.agreement_events e WHERE e.agreement_id = a.id AND e.actor_id = _user AND e.event = 'reviewed' AND e.version = a.version) THEN
    RAISE EXCEPTION 'Read the whole agreement before signing it' USING ERRCODE = 'PB004';
  END IF;
END; $$;

-- 8. Step 1: the person has read this version. The page records it once they reach the end of the agreement.
CREATE OR REPLACE FUNCTION public.record_agreement_review(_agreement_id uuid, _version integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  a public.agreements%ROWTYPE;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO a FROM public.agreements WHERE id = _agreement_id AND (investor_id = _uid OR entrepreneur_id = _uid) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Agreement not found' USING ERRCODE = 'PB001'; END IF;
  IF a.status <> 'draft' THEN RAISE EXCEPTION 'This agreement is not open for signing' USING ERRCODE = 'PB002'; END IF;
  IF _version IS DISTINCT FROM a.version THEN RAISE EXCEPTION 'The terms changed. Please review the latest version before signing' USING ERRCODE = 'PB003'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.agreement_events e WHERE e.agreement_id = a.id AND e.actor_id = _uid AND e.event = 'reviewed' AND e.version = a.version) THEN
    INSERT INTO public.agreement_events (agreement_id, actor_id, event, version) VALUES (a.id, _uid, 'reviewed', a.version);
  END IF;
END; $$;

-- 9. Step 3a (server function only): start an emailed code. Every rule about who may ask for one, and how often, is here.
--    The server function made the code and passes only its keyed hash. It gets back the registered email to send it to.
CREATE OR REPLACE FUNCTION public.begin_signing_challenge(_user uuid, _agreement uuid, _version integer, _code_hash text)
RETURNS TABLE (challenge_id uuid, email text, idea_title text, signer_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  a public.agreements%ROWTYPE;
  _email text;
  _id uuid;
BEGIN
  IF _user IS NULL OR _code_hash IS NULL OR _code_hash !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invalid request' USING ERRCODE = 'PB099'; END IF;
  SELECT * INTO a FROM public.agreements WHERE id = _agreement AND (investor_id = _user OR entrepreneur_id = _user) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Agreement not found' USING ERRCODE = 'PB001'; END IF;
  PERFORM public.assert_can_sign(a, _user, _version);

  IF EXISTS (SELECT 1 FROM public.agreement_email_challenges c WHERE c.agreement_id = a.id AND c.user_id = _user AND c.created_at > now() - interval '60 seconds' AND c.voided_at IS NULL) THEN
    RAISE EXCEPTION 'Please wait a minute before asking for another code' USING ERRCODE = 'PB005';
  END IF;
  IF (SELECT count(*) FROM public.agreement_email_challenges c WHERE c.agreement_id = a.id AND c.user_id = _user AND c.created_at > now() - interval '1 hour' AND c.voided_at IS NULL) >= 5 THEN
    RAISE EXCEPTION 'Too many codes were requested. Try again in an hour' USING ERRCODE = 'PB005';
  END IF;

  SELECT u.email::text INTO _email FROM auth.users u WHERE u.id = _user;
  IF _email IS NULL OR btrim(_email) = '' THEN RAISE EXCEPTION 'Your account has no email address' USING ERRCODE = 'PB008'; END IF;

  -- A new code replaces any earlier one that was not used.
  UPDATE public.agreement_email_challenges c SET voided_at = now()
   WHERE c.agreement_id = a.id AND c.user_id = _user AND c.consumed_at IS NULL AND c.voided_at IS NULL;

  INSERT INTO public.agreement_email_challenges (agreement_id, user_id, version, email, code_hash, expires_at)
  VALUES (a.id, _user, a.version, _email, _code_hash, now() + interval '10 minutes')
  RETURNING id INTO _id;

  RETURN QUERY SELECT _id, _email, (SELECT i.title FROM public.ideas i WHERE i.id = a.idea_id), (SELECT NULLIF(btrim(p.full_name), '') FROM public.profiles p WHERE p.id = _user);
END; $$;

-- If the email could not be sent, the code is void and does not count against the person's limit.
CREATE OR REPLACE FUNCTION public.void_signing_challenge(_challenge uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.agreement_email_challenges SET voided_at = now() WHERE id = _challenge AND consumed_at IS NULL AND verified_at IS NULL;
$$;

-- 10. Step 3b (server function only): check the code the person typed. Returns what happened; five wrong tries lock the code.
CREATE OR REPLACE FUNCTION public.check_signing_challenge(_user uuid, _agreement uuid, _version integer, _code_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.agreement_email_challenges%ROWTYPE;
BEGIN
  IF _user IS NULL OR _code_hash IS NULL OR _code_hash !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invalid request' USING ERRCODE = 'PB099'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.agreements a WHERE a.id = _agreement AND a.status = 'draft' AND a.version = _version AND (a.investor_id = _user OR a.entrepreneur_id = _user)) THEN
    RETURN jsonb_build_object('result', 'none');
  END IF;
  SELECT * INTO c FROM public.agreement_email_challenges x
   WHERE x.agreement_id = _agreement AND x.user_id = _user AND x.version = _version
     AND x.verified_at IS NULL AND x.consumed_at IS NULL AND x.voided_at IS NULL
   ORDER BY x.created_at DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'none'); END IF;
  IF c.expires_at <= now() THEN RETURN jsonb_build_object('result', 'expired'); END IF;
  IF c.attempts >= 5 THEN RETURN jsonb_build_object('result', 'locked'); END IF;

  UPDATE public.agreement_email_challenges SET attempts = attempts + 1 WHERE id = c.id;
  IF c.code_hash = _code_hash THEN
    UPDATE public.agreement_email_challenges SET verified_at = now() WHERE id = c.id;
    RETURN jsonb_build_object('result', 'verified');
  END IF;
  RETURN jsonb_build_object('result', CASE WHEN c.attempts + 1 >= 5 THEN 'locked' ELSE 'wrong' END, 'attempts_left', greatest(0, 5 - (c.attempts + 1)));
END; $$;

-- 11. Step 4: sign. Everything is checked again here, whatever the page did: the review, the version, the name,
--     the consent, and a code verified in the last 10 minutes for THIS agreement and version. The code is used up.
CREATE OR REPLACE FUNCTION public.sign_agreement(_agreement_id uuid, _version integer, _legal_name text, _consent boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  a public.agreements%ROWTYPE;
  _party text;
  _name text;
  _profile_name text;
  _email text;
  _headers json;
  _ip text;
  _ua text;
  _idea text;
  _other uuid;
  _reviewed timestamptz;
  _statement text;
  _challenge public.agreement_email_challenges%ROWTYPE;
  _inv public.agreement_confirmations%ROWTYPE;
  _ent public.agreement_confirmations%ROWTYPE;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO a FROM public.agreements WHERE id = _agreement_id AND (investor_id = _uid OR entrepreneur_id = _uid) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Agreement not found' USING ERRCODE = 'PB001'; END IF;
  PERFORM public.assert_can_sign(a, _uid, _version);

  -- The name: first and last name, Latin letters only (the signed PDF is drawn with a font that has no other scripts).
  _name := regexp_replace(btrim(COALESCE(_legal_name, '')), '\s+', ' ', 'g');
  IF char_length(_name) < 3 OR char_length(_name) > 120 OR _name !~ '\s'
     OR _name !~ '^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ .''’-]*$' THEN
    RAISE EXCEPTION 'Type your full legal name: first and last name, using letters only' USING ERRCODE = 'PB009';
  END IF;
  IF _consent IS DISTINCT FROM true THEN RAISE EXCEPTION 'Tick the box to say you agree to sign electronically' USING ERRCODE = 'PB009'; END IF;

  -- The emailed code: verified for this version, recently, to the address the account has right now, and not used yet.
  SELECT u.email::text INTO _email FROM auth.users u WHERE u.id = _uid;
  SELECT * INTO _challenge FROM public.agreement_email_challenges c
   WHERE c.agreement_id = a.id AND c.user_id = _uid AND c.version = a.version
     AND c.verified_at IS NOT NULL AND c.consumed_at IS NULL AND c.voided_at IS NULL
     AND c.verified_at > now() - interval '10 minutes'
   ORDER BY c.verified_at DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND OR _challenge.email IS DISTINCT FROM _email THEN
    RAISE EXCEPTION 'Confirm your email with the code we send you before signing' USING ERRCODE = 'PB007';
  END IF;

  SELECT min(e.created_at) INTO _reviewed FROM public.agreement_events e WHERE e.agreement_id = a.id AND e.actor_id = _uid AND e.event = 'reviewed' AND e.version = a.version;
  SELECT NULLIF(btrim(p.full_name), '') INTO _profile_name FROM public.profiles p WHERE p.id = _uid;
  SELECT title INTO _idea FROM public.ideas WHERE id = a.idea_id;
  _party := CASE WHEN a.investor_id = _uid THEN 'investor' ELSE 'entrepreneur' END;
  -- The same sentence the page shows next to the tick box.
  _statement := 'I have read version ' || a.version || ' of the agreement for "' || COALESCE(_idea, 'this project') ||
    '" in full and I agree to sign it electronically. I understand that typing my full legal name and confirming my email with a one-time code has the same effect as signing on paper.';

  BEGIN
    _headers := NULLIF(current_setting('request.headers', true), '')::json;
    _ip := NULLIF(btrim(split_part(COALESCE(_headers ->> 'x-forwarded-for', ''), ',', 1)), '');
    _ua := NULLIF(left(COALESCE(_headers ->> 'user-agent', ''), 300), '');
  EXCEPTION WHEN OTHERS THEN
    _ip := NULL; _ua := NULL;
  END;

  INSERT INTO public.agreement_confirmations
    (agreement_id, user_id, party, version, terms_hash, name, email, ip_address, user_agent,
     signature_method, signature_name, consent_given, consent_text, reviewed_at, email_verified, email_verified_at, challenge_id)
  VALUES
    (a.id, _uid, _party, a.version, a.terms_hash, _profile_name, _email, _ip, _ua,
     'typed_name_otp', _name, true, _statement, _reviewed, true, _challenge.verified_at, _challenge.id);
  UPDATE public.agreement_email_challenges SET consumed_at = now() WHERE id = _challenge.id;
  INSERT INTO public.agreement_events (agreement_id, actor_id, event, version, details)
  VALUES (a.id, _uid, 'signed', a.version, jsonb_build_object('party', _party, 'method', 'typed_name_otp'));

  _idea := COALESCE(_idea, 'your deal');
  SELECT * INTO _inv FROM public.agreement_confirmations WHERE agreement_id = a.id AND version = a.version AND party = 'investor';
  SELECT * INTO _ent FROM public.agreement_confirmations WHERE agreement_id = a.id AND version = a.version AND party = 'entrepreneur';

  IF _inv.id IS NOT NULL AND _ent.id IS NOT NULL THEN
    UPDATE public.agreements
       SET status = 'executed', executed_at = now(),
           parties = jsonb_build_object(
             'investor', jsonb_build_object('id', a.investor_id, 'name', _inv.name, 'email', _inv.email),
             'entrepreneur', jsonb_build_object('id', a.entrepreneur_id, 'name', _ent.name, 'email', _ent.email))
     WHERE id = a.id;
    UPDATE public.ideas SET funding_raised = funding_raised + a.amount WHERE id = a.idea_id;
    INSERT INTO public.agreement_events (agreement_id, actor_id, event, version, details)
    VALUES (a.id, _uid, 'executed', a.version, jsonb_build_object('amount', a.amount, 'method', 'typed_name_otp'));
    INSERT INTO public.notifications (user_id, title, body, link, type)
    VALUES
      (a.investor_id, 'Agreement fully signed', 'Both of you signed the agreement for ' || _idea || '. $' || to_char(round(a.amount), 'FM999,999,999,990') || ' now counts as raised. The signed PDF is on the agreement page.', '/app/agreements/' || a.id, 'agreement'),
      (a.entrepreneur_id, 'Agreement fully signed', 'Both of you signed the agreement for ' || _idea || '. $' || to_char(round(a.amount), 'FM999,999,999,990') || ' now counts as raised. The signed PDF is on the agreement page.', '/app/agreements/' || a.id, 'agreement');
    RETURN 'executed';
  END IF;

  _other := CASE WHEN a.investor_id = _uid THEN a.entrepreneur_id ELSE a.investor_id END;
  INSERT INTO public.notifications (user_id, title, body, link, type)
  VALUES (_other, 'Agreement signed by ' || COALESCE(_profile_name, 'the other party'),
          COALESCE(_profile_name, 'The other party') || ' signed the agreement for ' || _idea || '. Your signature is needed.',
          '/app/agreements/' || a.id, 'agreement');
  RETURN 'draft';
END; $$;

-- 12. Either party can reject an agreement that is waiting for signatures, with a reason the other party sees.
CREATE OR REPLACE FUNCTION public.reject_agreement(_agreement_id uuid, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  a public.agreements%ROWTYPE;
  _why text := NULLIF(btrim(COALESCE(_reason, '')), '');
  _actor text;
  _idea text;
  _other uuid;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO a FROM public.agreements WHERE id = _agreement_id AND (investor_id = _uid OR entrepreneur_id = _uid) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Agreement not found' USING ERRCODE = 'PB001'; END IF;
  IF a.status <> 'draft' THEN RAISE EXCEPTION 'Only an agreement that is waiting for signatures can be rejected' USING ERRCODE = 'PB002'; END IF;
  IF _why IS NOT NULL AND char_length(_why) > 500 THEN RAISE EXCEPTION 'The reason can have at most 500 characters' USING ERRCODE = 'PB099'; END IF;

  UPDATE public.agreements SET status = 'rejected', rejected_at = now(), rejected_by = _uid, rejection_reason = _why WHERE id = a.id;
  UPDATE public.proposals SET status = 'withdrawn', responded_at = now() WHERE id = a.proposal_id;
  INSERT INTO public.agreement_events (agreement_id, actor_id, event, version, details)
  VALUES (a.id, _uid, 'rejected', a.version, jsonb_build_object('reason', _why));

  _other := CASE WHEN a.investor_id = _uid THEN a.entrepreneur_id ELSE a.investor_id END;
  SELECT COALESCE(NULLIF(btrim(full_name), ''), 'The other party') INTO _actor FROM public.profiles WHERE id = _uid;
  SELECT title INTO _idea FROM public.ideas WHERE id = a.idea_id;
  INSERT INTO public.notifications (user_id, title, body, link, type)
  VALUES (_other, 'Agreement rejected',
          COALESCE(_actor, 'The other party') || ' rejected the agreement for ' || COALESCE(_idea, 'your deal') || COALESCE(': "' || _why || '"', '') || '. The money does not count.',
          '/app/agreements/' || a.id, 'agreement');
END; $$;

-- 13. Agreements nobody signed in time. There is no scheduler, so any signed-in person opening the agreement
--     pages closes the overdue ones (at most 100 at a time), and both parties are told.
CREATE OR REPLACE FUNCTION public.expire_overdue_agreements()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  a public.agreements%ROWTYPE;
  _idea text;
  _count integer := 0;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  FOR a IN
    SELECT * FROM public.agreements WHERE status = 'draft' AND expires_at IS NOT NULL AND expires_at <= now()
    ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.agreements SET status = 'expired', expired_at = now() WHERE id = a.id;
    UPDATE public.proposals SET status = 'withdrawn', responded_at = now() WHERE id = a.proposal_id AND status = 'accepted';
    INSERT INTO public.agreement_events (agreement_id, actor_id, event, version) VALUES (a.id, NULL, 'expired', a.version);
    SELECT title INTO _idea FROM public.ideas WHERE id = a.idea_id;
    INSERT INTO public.notifications (user_id, title, body, link, type)
    VALUES
      (a.investor_id, 'Agreement expired', 'The agreement for ' || COALESCE(_idea, 'your deal') || ' was not signed by both of you in time, so it expired. The money does not count.', '/app/agreements/' || a.id, 'agreement'),
      (a.entrepreneur_id, 'Agreement expired', 'The agreement for ' || COALESCE(_idea, 'your deal') || ' was not signed by both of you in time, so it expired. The money does not count.', '/app/agreements/' || a.id, 'agreement');
    _count := _count + 1;
  END LOOP;
  RETURN _count;
END; $$;

-- 14. The server function stores the signed PDF and records it here, once.
CREATE OR REPLACE FUNCTION public.record_final_pdf(_agreement uuid, _path text, _sha256 text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.agreements%ROWTYPE;
BEGIN
  SELECT * INTO a FROM public.agreements WHERE id = _agreement FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Agreement not found' USING ERRCODE = 'PB001'; END IF;
  IF a.status <> 'executed' THEN RAISE EXCEPTION 'Only a fully signed agreement has a signed PDF' USING ERRCODE = 'PB002'; END IF;
  IF a.final_pdf_path IS NOT NULL THEN RAISE EXCEPTION 'The signed PDF is already stored' USING ERRCODE = 'PB010'; END IF;
  UPDATE public.agreements SET final_pdf_path = _path, final_pdf_sha256 = _sha256, final_pdf_at = now() WHERE id = a.id;
  INSERT INTO public.agreement_events (agreement_id, actor_id, event, version, details)
  VALUES (a.id, NULL, 'pdf_stored', a.version, jsonb_build_object('sha256', _sha256));
END; $$;

-- 15. Changing the terms (while nobody has finished signing) makes a new version on the current template and a
--     fresh 14 days to sign. Signatures on the old version stop counting. (Same as before, plus those two things.)
CREATE OR REPLACE FUNCTION public.save_agreement_terms(_agreement_id uuid, _type text, _terms jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  a public.agreements%ROWTYPE;
  _clean jsonb;
  _changed text[];
  _other uuid;
  _actor text;
  _idea text;
  _upgrading boolean;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO a FROM public.agreements WHERE id = _agreement_id AND (investor_id = _uid OR entrepreneur_id = _uid) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Agreement not found'; END IF;
  IF a.status <> 'draft' THEN RAISE EXCEPTION 'This agreement can no longer be changed'; END IF;
  IF a.expires_at IS NOT NULL AND a.expires_at <= now() THEN RAISE EXCEPTION 'This agreement has expired' USING ERRCODE = 'PB006'; END IF;

  PERFORM public.validate_agreement_terms(_type, a.amount, _terms, false);
  _clean := public.normalize_agreement_terms(_type, _terms);
  _upgrading := a.template_version <> 'agreement-template-v2';
  IF _type = a.agreement_type AND _clean = a.terms AND NOT _upgrading THEN RETURN a.version; END IF;

  SELECT array_agg(k ORDER BY k) INTO _changed FROM (
    SELECT x.key AS k FROM (SELECT jsonb_object_keys(_clean) AS key UNION SELECT jsonb_object_keys(a.terms)) x
    WHERE (_clean -> x.key) IS DISTINCT FROM (a.terms -> x.key)
    UNION ALL SELECT 'agreement_type' WHERE _type <> a.agreement_type
  ) t;

  UPDATE public.agreements
     SET agreement_type = _type, terms = _clean, version = a.version + 1, template_version = 'agreement-template-v2',
         terms_hash = public.agreement_hash('agreement-template-v2', a.proposal_id, a.idea_id, a.investor_id, a.entrepreneur_id, _type, a.amount, _clean, a.version + 1),
         expires_at = now() + interval '14 days'
   WHERE id = a.id;
  INSERT INTO public.agreement_events (agreement_id, actor_id, event, version, details)
  VALUES (a.id, _uid, CASE WHEN _upgrading THEN 'template_upgraded' ELSE 'terms_updated' END, a.version + 1,
          jsonb_build_object('changed', to_jsonb(COALESCE(_changed, ARRAY[]::text[]))));

  _other := CASE WHEN a.investor_id = _uid THEN a.entrepreneur_id ELSE a.investor_id END;
  SELECT COALESCE(NULLIF(btrim(full_name), ''), 'The other party') INTO _actor FROM public.profiles WHERE id = _uid;
  SELECT title INTO _idea FROM public.ideas WHERE id = a.idea_id;
  INSERT INTO public.notifications (user_id, title, body, link, type)
  VALUES (_other, 'Agreement terms changed', COALESCE(_actor, 'The other party') || ' changed the agreement for ' || COALESCE(_idea, 'your deal') || '. Review version ' || (a.version + 1) || ' before signing.',
          '/app/agreements/' || a.id, 'agreement');
  RETURN a.version + 1;
END; $$;

-- 16. New agreements start on the electronic-signature template. (Same as before, plus the template.)
CREATE OR REPLACE FUNCTION public.create_agreement_for_proposal(_proposal_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p public.proposals%ROWTYPE;
  _type text;
  _terms jsonb;
  _id uuid;
BEGIN
  SELECT * INTO p FROM public.proposals WHERE id = _proposal_id;
  IF NOT FOUND OR p.status <> 'accepted' THEN RAISE EXCEPTION 'Only an accepted proposal can have an agreement'; END IF;

  SELECT id INTO _id FROM public.agreements WHERE proposal_id = p.id;
  IF FOUND THEN RETURN _id; END IF;

  _type := CASE WHEN p.equity IS NOT NULL THEN 'equity' ELSE 'other' END;
  _terms := jsonb_build_object(
    'governing_law', '',
    'founder_responsibilities', 'Use the funds only for the purposes described in the pitch, keep the investor informed with regular progress updates, and keep accurate financial records.',
    'investor_responsibilities', 'Provide the funds on the agreed schedule and keep all confidential information shared under the confidentiality terms private.',
    'additional_terms', '',
    'schedule', jsonb_build_array(jsonb_build_object('due_date', to_char(current_date + 14, 'YYYY-MM-DD'), 'amount', p.amount, 'note', 'Full amount'))
  ) || CASE WHEN _type = 'equity'
      THEN jsonb_build_object('equity_percent', p.equity)
      ELSE jsonb_build_object('arrangement_title', 'Investment arrangement', 'arrangement_description', '') END;
  PERFORM public.validate_agreement_terms(_type, p.amount, _terms, false);
  _terms := public.normalize_agreement_terms(_type, _terms);

  _id := gen_random_uuid();
  INSERT INTO public.agreements (id, proposal_id, idea_id, investor_id, entrepreneur_id, agreement_type, amount, terms, version, terms_hash, template_version)
  VALUES (_id, p.id, p.idea_id, p.investor_id, p.entrepreneur_id, _type, p.amount, _terms, 1,
          public.agreement_hash('agreement-template-v2', p.id, p.idea_id, p.investor_id, p.entrepreneur_id, _type, p.amount, _terms, 1),
          'agreement-template-v2');
  INSERT INTO public.agreement_events (agreement_id, actor_id, event, version, details)
  VALUES (_id, auth.uid(), 'created', 1, jsonb_build_object('amount', p.amount, 'type', _type));
  RETURN _id;
END; $$;

-- 17. The old one-click confirmation is closed. (Kept as a function that explains why, so an old page gets a clear answer.)
CREATE OR REPLACE FUNCTION public.confirm_agreement(_agreement_id uuid, _version integer)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RAISE EXCEPTION 'Agreements are now signed electronically. Open the agreement and press Sign' USING ERRCODE = 'PB013';
END; $$;

-- 18. "Ready for review" notifications say "sign" now. (Same as before, with two words changed.)
CREATE OR REPLACE FUNCTION public.respond_to_proposal(
  _proposal_id uuid,
  _action text,
  _amount numeric DEFAULT NULL,
  _equity numeric DEFAULT NULL,
  _message text DEFAULT NULL
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  p public.proposals%ROWTYPE;
  _idea text;
  _actor text;
  _final numeric;
  _agreement uuid;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT * INTO p FROM public.proposals
  WHERE id = _proposal_id AND (investor_id = _uid OR entrepreneur_id = _uid)
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Proposal not found'; END IF;

  SELECT title INTO _idea FROM public.ideas WHERE id = p.idea_id;
  SELECT COALESCE(NULLIF(btrim(full_name), ''), 'Someone') INTO _actor FROM public.profiles WHERE id = _uid;
  _idea := COALESCE(_idea, 'an idea');
  _actor := COALESCE(_actor, 'Someone');

  IF _action IN ('accept', 'decline', 'counter') THEN
    IF p.entrepreneur_id <> _uid THEN RAISE EXCEPTION 'Only the founder can do that'; END IF;
    IF p.status <> 'pending' THEN RAISE EXCEPTION 'This proposal can no longer be changed'; END IF;
  ELSIF _action = 'accept_counter' THEN
    IF p.investor_id <> _uid THEN RAISE EXCEPTION 'Only the investor can do that'; END IF;
    IF p.status <> 'countered' THEN RAISE EXCEPTION 'There is no counter-offer to accept'; END IF;
  ELSIF _action = 'withdraw' THEN
    IF p.investor_id <> _uid THEN RAISE EXCEPTION 'Only the investor can do that'; END IF;
    IF p.status NOT IN ('pending', 'countered') THEN RAISE EXCEPTION 'This proposal can no longer be changed'; END IF;
  ELSE
    RAISE EXCEPTION 'Unknown action';
  END IF;

  IF _action = 'accept' THEN
    UPDATE public.proposals SET status = 'accepted', responded_at = now() WHERE id = p.id;
    _agreement := public.create_agreement_for_proposal(p.id);
    INSERT INTO public.notifications (user_id, title, body, link, type)
    VALUES (p.investor_id, 'Proposal accepted', _actor || ' accepted your proposal for ' || _idea || '. The agreement is ready for review: read it and sign.', '/app/agreements/' || _agreement, 'agreement');

  ELSIF _action = 'decline' THEN
    UPDATE public.proposals SET status = 'rejected', responded_at = now() WHERE id = p.id;
    INSERT INTO public.notifications (user_id, title, body, link, type)
    VALUES (p.investor_id, 'Proposal declined', _actor || ' declined your proposal for ' || _idea, '/app/proposals', 'proposal');

  ELSIF _action = 'counter' THEN
    IF _amount IS NULL OR _amount <= 0 OR _amount >= 1000000000000 THEN RAISE EXCEPTION 'Enter a valid amount'; END IF;
    IF _equity IS NOT NULL AND (_equity <= 0 OR _equity > 100) THEN RAISE EXCEPTION 'Equity must be between 0 and 100'; END IF;
    IF _message IS NOT NULL AND char_length(_message) > 1000 THEN RAISE EXCEPTION 'The note is too long'; END IF;
    UPDATE public.proposals
       SET status = 'countered', counter_amount = _amount, counter_equity = _equity,
           counter_message = NULLIF(btrim(COALESCE(_message, '')), ''), responded_at = now()
     WHERE id = p.id;
    INSERT INTO public.notifications (user_id, title, body, link, type)
    VALUES (p.investor_id, 'Counter-offer on ' || _idea,
            _actor || ' countered with $' || to_char(round(_amount), 'FM999,999,999,990'), '/app/proposals', 'proposal');

  ELSIF _action = 'accept_counter' THEN
    _final := COALESCE(p.counter_amount, p.amount);
    UPDATE public.proposals
       SET status = 'accepted', amount = _final, equity = COALESCE(p.counter_equity, p.equity), responded_at = now()
     WHERE id = p.id;
    _agreement := public.create_agreement_for_proposal(p.id);
    INSERT INTO public.notifications (user_id, title, body, link, type)
    VALUES (p.entrepreneur_id, 'Counter-offer accepted', _actor || ' accepted your counter-offer on ' || _idea || '. The agreement is ready for review: read it and sign.', '/app/agreements/' || _agreement, 'agreement');

  ELSIF _action = 'withdraw' THEN
    UPDATE public.proposals SET status = 'withdrawn', responded_at = now() WHERE id = p.id;
    INSERT INTO public.notifications (user_id, title, body, link, type)
    VALUES (p.entrepreneur_id, 'Proposal withdrawn', _actor || ' withdrew their proposal for ' || _idea, '/app/proposals', 'proposal');
  END IF;
END; $$;

-- 19. Who may call what. The code functions and the PDF recorder are for the server function only (service role),
--     so a signed-in person can never ask for, read or verify a code outside it. The helper is internal.
REVOKE EXECUTE ON FUNCTION public.assert_can_sign(public.agreements, uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.begin_signing_challenge(uuid, uuid, integer, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.void_signing_challenge(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.check_signing_challenge(uuid, uuid, integer, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.record_final_pdf(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.confirm_agreement(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.begin_signing_challenge(uuid, uuid, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.void_signing_challenge(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.check_signing_challenge(uuid, uuid, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_final_pdf(uuid, text, text) TO service_role;

REVOKE EXECUTE ON FUNCTION public.record_agreement_review(uuid, integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.sign_agreement(uuid, integer, text, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.reject_agreement(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.expire_overdue_agreements() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_agreement_review(uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sign_agreement(uuid, integer, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reject_agreement(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.expire_overdue_agreements() TO authenticated;

-- 20. The guards are internal trigger functions.
REVOKE EXECUTE ON FUNCTION public.guard_agreement_changes() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_append_only() FROM PUBLIC, anon, authenticated;
