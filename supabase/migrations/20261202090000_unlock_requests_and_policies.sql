-- Features 11-13: message notifications, the Unlock Idea request, and Privacy Policy / Terms of Service acceptance.
--
-- What is reused, not duplicated:
--   * notifications + notify_new_message() (one unread notification per conversation, live through realtime).
--   * pitch_access_requests, nda_templates, nda_acceptances, pitch_access_log, has_pitch_access(), get_pitch_details()
--     and the pitch-document function: access is still "approved request + accepted NDA", nothing else changes there.
--   * proposals with participation types, check_proposal_terms(), respond_to_proposal() (accept, decline, counter,
--     accept the counter, withdraw) and the agreement that follows an accepted proposal (both parties sign it).
--
-- Business rules:
--   * Still only two account types. Co-founder, equity holder, investor and contractor are participation types.
--   * An Unlock request is ONE access request linked to ONE proposal. The participant accepts the NDA (exact text,
--     time, IP) and the terms BEFORE sending. The founder answers the proposal; the access request follows it:
--       accepted (directly, or the participant accepts the founder's counter) -> access approved -> pitch unlocked
--       declined -> access rejected;  withdrawn while pending -> access withdrawn;  countered -> stays pending.
--   * Accepting only starts the agreement. No equity, ownership, payment or other obligation exists until both
--     parties sign it (unchanged agreement workflow).
--   * Policy acceptance is stored in an owner-only table, never on the public profiles table.

-- =====================================================================================================
-- Part 1. Message notifications
-- =====================================================================================================

-- 1a. The title says how many messages are waiting in the conversation ("3 new messages from Sara").
--     Otherwise the same as before: one unread notification per conversation, moved to the top on each message.
CREATE OR REPLACE FUNCTION public.notify_new_message()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _name text;
  _link text := '/app/messages?with=' || NEW.sender_id::text;
  _unread bigint;
  _title text;
BEGIN
  SELECT COALESCE(NULLIF(btrim(full_name), ''), 'Someone') INTO _name
  FROM public.profiles WHERE id = NEW.sender_id;
  _name := COALESCE(_name, 'Someone');

  SELECT count(*) INTO _unread FROM public.messages
  WHERE recipient_id = NEW.recipient_id AND sender_id = NEW.sender_id AND read_at IS NULL;
  _title := CASE WHEN _unread > 1 THEN _unread::text || ' new messages from ' || _name ELSE 'New message from ' || _name END;

  UPDATE public.notifications
     SET title = _title, body = left(NEW.content, 140), created_at = now()
   WHERE user_id = NEW.recipient_id AND type = 'message' AND link = _link AND read_at IS NULL;

  IF NOT FOUND THEN
    INSERT INTO public.notifications (user_id, title, body, link, type)
    VALUES (NEW.recipient_id, _title, left(NEW.content, 140), _link, 'message');
  END IF;
  RETURN NEW;
END; $$;
REVOKE EXECUTE ON FUNCTION public.notify_new_message() FROM PUBLIC, anon, authenticated;

-- 1b. People may only mark their own notifications read (row-level security already limits them to their own rows);
--     they can no longer rewrite the title, text or link of one.
REVOKE UPDATE ON public.notifications FROM anon, authenticated;
GRANT UPDATE (read_at) ON public.notifications TO authenticated;

-- 1c. The bell counts unread notifications and lists the newest ones.
CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON public.notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON public.notifications (user_id) WHERE read_at IS NULL;

-- =====================================================================================================
-- Part 2. Unlock Idea requests
-- =====================================================================================================

-- 2a. A participant can withdraw an unlock request while it is waiting (by withdrawing its proposal).
--     (The new value is only used inside function bodies below, so this works inside one transaction.)
ALTER TYPE public.pitch_access_status ADD VALUE IF NOT EXISTS 'withdrawn';

-- 2b. The link to the proposal, and when the participant accepted the terms shown before sending.
ALTER TABLE public.pitch_access_requests
  ADD COLUMN proposal_id uuid REFERENCES public.proposals(id) ON DELETE SET NULL,
  ADD COLUMN terms_accepted_at timestamptz;
CREATE UNIQUE INDEX pitch_access_requests_one_per_proposal ON public.pitch_access_requests (proposal_id) WHERE proposal_id IS NOT NULL;

-- 2c. The founder gets ONE notification for an unlock request (written by request_idea_unlock), not a second
--     "new proposal" one. Otherwise the same as before.
CREATE OR REPLACE FUNCTION public.notify_new_proposal()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _who text; _idea text; _what text;
BEGIN
  IF COALESCE(current_setting('pitchbridge.unlock_request', true), '') = 'on' THEN RETURN NEW; END IF;
  SELECT COALESCE(NULLIF(btrim(full_name), ''), 'A participant') INTO _who FROM public.profiles WHERE id = NEW.investor_id;
  SELECT title INTO _idea FROM public.ideas WHERE id = NEW.idea_id;
  _what := CASE NEW.participation_type
    WHEN 'investor' THEN ' offered $' || to_char(round(NEW.amount), 'FM999,999,999,990')
    WHEN 'equity_holder' THEN ' asked to become an equity holder (' || rtrim(rtrim(NEW.equity::text, '0'), '.') || '%)'
    WHEN 'co_founder' THEN ' asked to join as a co-founder' || COALESCE(' (' || NULLIF(NEW.terms ->> 'role_title', '') || ')', '')
    ELSE ' offered contractor services'
  END;
  INSERT INTO public.notifications (user_id, title, body, link, type)
  VALUES (NEW.entrepreneur_id, 'New proposal on ' || COALESCE(_idea, 'your idea'), COALESCE(_who, 'A participant') || _what, '/app/proposals', 'proposal');
  RETURN NEW;
END; $$;
REVOKE EXECUTE ON FUNCTION public.notify_new_proposal() FROM PUBLIC, anon, authenticated;

-- 2d. The participant asks to unlock an idea. Everything happens in one transaction:
--     the proposal (same table and checks as "Send proposal"), the access request, the NDA record, the log and
--     one notification to the founder. Nothing is unlocked here.
CREATE OR REPLACE FUNCTION public.request_idea_unlock(
  _idea_id uuid,
  _participation_type public.participation_type,
  _amount numeric,
  _equity numeric,
  _terms jsonb,
  _message text,
  _nda_version text,
  _accept_terms boolean
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  _idea public.ideas%ROWTYPE;
  t public.nda_templates%ROWTYPE;
  _msg text := NULLIF(btrim(COALESCE(_message, '')), '');
  _proposal uuid;
  _request uuid;
  _name text;
  _email text;
  _headers json;
  _ip text;
  _ua text;
  _as text;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT public.has_role(_uid, 'investor') THEN RAISE EXCEPTION 'Switch to Investor mode to unlock an idea'; END IF;
  IF _participation_type IS NULL THEN RAISE EXCEPTION 'Choose how you want to take part'; END IF;
  IF _msg IS NULL OR char_length(_msg) < 20 THEN
    RAISE EXCEPTION 'Tell the founder what you would contribute and what you expect (at least 20 characters)';
  END IF;
  IF char_length(_msg) > 1000 THEN RAISE EXCEPTION 'The message is too long'; END IF;
  IF _accept_terms IS NOT TRUE THEN RAISE EXCEPTION 'Review and accept the terms before you send the request'; END IF;

  -- The same money rules as a proposal, with readable messages (the table constraints would also stop it).
  IF _amount IS NOT NULL AND (_amount <= 0 OR _amount >= 1000000000000) THEN RAISE EXCEPTION 'Enter a valid amount'; END IF;
  IF _equity IS NOT NULL AND (_equity <= 0 OR _equity > 100) THEN RAISE EXCEPTION 'Equity must be between 0 and 100'; END IF;
  IF _participation_type = 'investor' AND _amount IS NULL THEN RAISE EXCEPTION 'Enter the amount you want to invest'; END IF;
  IF _participation_type = 'equity_holder' AND _equity IS NULL THEN RAISE EXCEPTION 'Enter the equity percentage'; END IF;
  IF _participation_type IN ('co_founder', 'contractor') AND _amount IS NOT NULL THEN
    RAISE EXCEPTION 'A % request has no investment amount', CASE _participation_type WHEN 'co_founder' THEN 'co-founder' ELSE 'contractor' END;
  END IF;
  IF _participation_type = 'contractor' AND _equity IS NOT NULL THEN
    RAISE EXCEPTION 'A contractor request has no equity. Describe any pay in equity in the compensation terms';
  END IF;
  IF _terms IS NOT NULL AND jsonb_typeof(_terms) <> 'object' THEN RAISE EXCEPTION 'The terms are not valid'; END IF;

  SELECT * INTO _idea FROM public.ideas WHERE id = _idea_id AND status = 'published' AND visibility = 'public';
  IF NOT FOUND THEN RAISE EXCEPTION 'Idea not found'; END IF;
  IF _idea.user_id = _uid THEN RAISE EXCEPTION 'This is your own idea'; END IF;
  IF NOT _idea.has_detailed_pitch THEN RAISE EXCEPTION 'This idea has no private details to unlock yet'; END IF;
  IF EXISTS (SELECT 1 FROM public.pitch_access_requests WHERE idea_id = _idea_id AND investor_id = _uid AND status IN ('pending', 'approved')) THEN
    RAISE EXCEPTION 'You already have an open request for this idea';
  END IF;

  SELECT * INTO t FROM public.nda_templates ORDER BY created_at DESC LIMIT 1;
  IF NOT FOUND OR _nda_version IS DISTINCT FROM t.version THEN RAISE EXCEPTION 'Please review the latest confidentiality terms'; END IF;

  -- The proposal. check_proposal_terms() keeps only the known fields for the type and checks them.
  PERFORM set_config('pitchbridge.unlock_request', 'on', true);
  INSERT INTO public.proposals (idea_id, investor_id, entrepreneur_id, participation_type, amount, equity, terms, message)
  VALUES (_idea_id, _uid, _idea.user_id, _participation_type, _amount, _equity, COALESCE(_terms, '{}'::jsonb), _msg)
  RETURNING id INTO _proposal;
  PERFORM set_config('pitchbridge.unlock_request', '', true);

  INSERT INTO public.pitch_access_requests (idea_id, investor_id, message, proposal_id, terms_accepted_at)
  VALUES (_idea_id, _uid, _msg, _proposal, now())
  RETURNING id INTO _request;

  -- The NDA record, exactly as accept_nda() writes it: who, which text, its fingerprint, when, from where.
  SELECT NULLIF(btrim(full_name), '') INTO _name FROM public.profiles WHERE id = _uid;
  SELECT email INTO _email FROM auth.users WHERE id = _uid;
  BEGIN
    _headers := NULLIF(current_setting('request.headers', true), '')::json;
    _ip := NULLIF(btrim(split_part(COALESCE(_headers ->> 'x-forwarded-for', ''), ',', 1)), '');
    _ua := NULLIF(left(COALESCE(_headers ->> 'user-agent', ''), 300), '');
  EXCEPTION WHEN OTHERS THEN
    _ip := NULL; _ua := NULL;
  END;
  INSERT INTO public.nda_acceptances (request_id, idea_id, investor_id, nda_version, nda_text, nda_hash, investor_name, investor_email, ip_address, user_agent)
  VALUES (_request, _idea_id, _uid, t.version, t.body, encode(extensions.digest(t.body, 'sha256'), 'hex'), _name, _email, _ip, _ua);

  INSERT INTO public.pitch_access_log (idea_id, actor_id, event, request_id, details, created_at)
  VALUES (_idea_id, _uid, 'access_requested', _request,
          jsonb_build_object('participation_type', _participation_type, 'proposal_id', _proposal), clock_timestamp());
  INSERT INTO public.pitch_access_log (idea_id, actor_id, event, request_id, details, created_at)
  VALUES (_idea_id, _uid, 'nda_accepted', _request, jsonb_build_object('nda_version', t.version), clock_timestamp());

  _as := CASE _participation_type
    WHEN 'co_founder' THEN 'a co-founder' WHEN 'equity_holder' THEN 'an equity holder'
    WHEN 'investor' THEN 'an investor' ELSE 'a contractor' END;
  INSERT INTO public.notifications (user_id, title, body, link, type)
  VALUES (_idea.user_id, 'Unlock request on ' || _idea.title,
          COALESCE(_name, 'A participant') || ' wants to join as ' || _as || ' and has accepted your confidentiality terms. Review the proposed terms.',
          '/app/proposals', 'access');
  RETURN _request;
END; $$;

-- 2e. The access request follows its proposal. Runs after respond_to_proposal() (or cancel_agreement()) changes the
--     status; only a request that is still waiting is changed, so access that was already granted is never taken
--     away here (the founder can still revoke it on the Pitch access page).
CREATE OR REPLACE FUNCTION public.sync_unlock_request()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.pitch_access_requests%ROWTYPE;
  _title text;
  _founder text;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NULL; END IF;
  SELECT * INTO r FROM public.pitch_access_requests WHERE proposal_id = NEW.id FOR UPDATE;
  IF NOT FOUND OR r.status <> 'pending' THEN RETURN NULL; END IF;

  IF NEW.status = 'accepted' THEN
    UPDATE public.pitch_access_requests SET status = 'approved', decided_at = now() WHERE id = r.id;
    INSERT INTO public.pitch_access_log (idea_id, actor_id, event, request_id) VALUES (r.idea_id, NEW.entrepreneur_id, 'access_approved', r.id);
    -- The participant accepting a counter-proposal already knows; otherwise tell them the idea is unlocked.
    IF auth.uid() IS DISTINCT FROM r.investor_id THEN
      SELECT title INTO _title FROM public.ideas WHERE id = r.idea_id;
      SELECT COALESCE(NULLIF(btrim(full_name), ''), 'The founder') INTO _founder FROM public.profiles WHERE id = NEW.entrepreneur_id;
      INSERT INTO public.notifications (user_id, title, body, link, type)
      VALUES (r.investor_id, 'Idea unlocked: ' || COALESCE(_title, 'an idea'),
              COALESCE(_founder, 'The founder') || ' accepted your request. You can now read the detailed pitch and its confidential materials.',
              '/app/ideas/' || r.idea_id::text, 'access');
    END IF;
  ELSIF NEW.status = 'rejected' THEN
    -- respond_to_proposal() already tells the participant it was declined.
    UPDATE public.pitch_access_requests SET status = 'rejected', decided_at = now() WHERE id = r.id;
    INSERT INTO public.pitch_access_log (idea_id, actor_id, event, request_id) VALUES (r.idea_id, NEW.entrepreneur_id, 'access_rejected', r.id);
  ELSIF NEW.status = 'withdrawn' THEN
    UPDATE public.pitch_access_requests SET status = 'withdrawn', decided_at = now() WHERE id = r.id;
    INSERT INTO public.pitch_access_log (idea_id, actor_id, event, request_id) VALUES (r.idea_id, NEW.investor_id, 'access_withdrawn', r.id);
  END IF;
  RETURN NULL;
END; $$;

CREATE TRIGGER proposals_sync_unlock AFTER UPDATE OF status ON public.proposals
FOR EACH ROW EXECUTE FUNCTION public.sync_unlock_request();

-- 2f. The founder's decision on the Pitch access page. Unchanged, except that a request which came with a proposal
--     is answered through that proposal (accept, decline or counter), so the two can never disagree.
CREATE OR REPLACE FUNCTION public.decide_pitch_access(_request_id uuid, _decision text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  r public.pitch_access_requests%ROWTYPE;
  _title text;
  _name text;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT r2.* INTO r FROM public.pitch_access_requests r2
  JOIN public.ideas i ON i.id = r2.idea_id
  WHERE r2.id = _request_id AND i.user_id = _uid
  FOR UPDATE OF r2;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;

  IF r.proposal_id IS NOT NULL AND _decision IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'This request came with a proposal. Accept, decline or counter it on the Proposals page';
  END IF;

  SELECT title INTO _title FROM public.ideas WHERE id = r.idea_id;
  SELECT COALESCE(NULLIF(btrim(full_name), ''), 'The founder') INTO _name FROM public.profiles WHERE id = _uid;

  IF _decision = 'approve' THEN
    IF r.status <> 'pending' THEN RAISE EXCEPTION 'This request has already been answered'; END IF;
    UPDATE public.pitch_access_requests SET status = 'approved', decided_at = now() WHERE id = r.id;
    INSERT INTO public.pitch_access_log (idea_id, actor_id, event, request_id) VALUES (r.idea_id, _uid, 'access_approved', r.id);
    INSERT INTO public.notifications (user_id, title, body, link, type)
    VALUES (r.investor_id, 'Pitch access approved', COALESCE(_name, 'The founder') || ' approved your request for ' || _title || '. Accept the confidentiality terms to read the pitch.', '/app/ideas/' || r.idea_id::text, 'access');
  ELSIF _decision = 'reject' THEN
    IF r.status <> 'pending' THEN RAISE EXCEPTION 'This request has already been answered'; END IF;
    UPDATE public.pitch_access_requests SET status = 'rejected', decided_at = now() WHERE id = r.id;
    INSERT INTO public.pitch_access_log (idea_id, actor_id, event, request_id) VALUES (r.idea_id, _uid, 'access_rejected', r.id);
    INSERT INTO public.notifications (user_id, title, body, link, type)
    VALUES (r.investor_id, 'Pitch access declined', COALESCE(_name, 'The founder') || ' declined your request for ' || _title, '/app/access', 'access');
  ELSIF _decision = 'revoke' THEN
    IF r.status <> 'approved' THEN RAISE EXCEPTION 'Only approved access can be revoked'; END IF;
    UPDATE public.pitch_access_requests SET status = 'revoked', decided_at = now() WHERE id = r.id;
    INSERT INTO public.pitch_access_log (idea_id, actor_id, event, request_id) VALUES (r.idea_id, _uid, 'access_revoked', r.id);
    INSERT INTO public.notifications (user_id, title, body, link, type)
    VALUES (r.investor_id, 'Pitch access withdrawn', COALESCE(_name, 'The founder') || ' withdrew your access to ' || _title, '/app/access', 'access');
  ELSE
    RAISE EXCEPTION 'Unknown decision';
  END IF;
END; $$;

-- 2g. Who may call what. The old message-only request is replaced by request_idea_unlock(), so terms and the NDA are
--     always accepted before a request reaches a founder. Requests made the old way keep working (approve, then NDA).
REVOKE EXECUTE ON FUNCTION public.request_pitch_access(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sync_unlock_request() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.decide_pitch_access(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_pitch_access(uuid, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.request_idea_unlock(uuid, public.participation_type, numeric, numeric, jsonb, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_idea_unlock(uuid, public.participation_type, numeric, numeric, jsonb, text, text, boolean) TO authenticated;

-- =====================================================================================================
-- Part 3. Privacy Policy and Terms of Service acceptance
-- =====================================================================================================

-- 3a. The versions people accept. Change these (and the text on /terms and /privacy, src/lib/legal.ts) together
--     when a document changes; everyone is then asked to accept the new version once.
CREATE OR REPLACE FUNCTION public.current_policy_version(_document text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE _document
    WHEN 'terms_of_service' THEN '2026-11-30'
    WHEN 'privacy_policy' THEN '2026-11-30'
  END
$$;

-- 3b. One row per person, document and version: when they accepted it and how. Only the person can read their own
--     rows; nobody writes them through the API (signup and accept_platform_policies() do).
CREATE TABLE public.policy_acceptances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  document text NOT NULL CONSTRAINT policy_acceptances_document CHECK (document IN ('terms_of_service', 'privacy_policy')),
  version text NOT NULL CONSTRAINT policy_acceptances_version CHECK (char_length(version) BETWEEN 1 AND 40),
  accepted_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL CONSTRAINT policy_acceptances_source CHECK (source IN ('signup', 'in_app')),
  ip_address text,
  user_agent text,
  CONSTRAINT policy_acceptances_once UNIQUE (user_id, document, version)
);
ALTER TABLE public.policy_acceptances ENABLE ROW LEVEL SECURITY;
CREATE POLICY "users read their own policy acceptances" ON public.policy_acceptances FOR SELECT TO authenticated
USING (user_id = auth.uid());
REVOKE ALL ON public.policy_acceptances FROM anon, authenticated;
GRANT SELECT ON public.policy_acceptances TO authenticated;
GRANT ALL ON public.policy_acceptances TO service_role;

-- 3c. Accepting the current versions from inside the app: after a Google signup (which cannot carry the signup
--     checkboxes) and for accounts created before these documents existed.
CREATE OR REPLACE FUNCTION public.accept_platform_policies(_terms_version text, _privacy_version text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  _headers json;
  _ip text;
  _ua text;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF _terms_version IS DISTINCT FROM public.current_policy_version('terms_of_service')
     OR _privacy_version IS DISTINCT FROM public.current_policy_version('privacy_policy') THEN
    RAISE EXCEPTION 'These documents have changed. Reload the page to read the latest versions';
  END IF;
  BEGIN
    _headers := NULLIF(current_setting('request.headers', true), '')::json;
    _ip := NULLIF(btrim(split_part(COALESCE(_headers ->> 'x-forwarded-for', ''), ',', 1)), '');
    _ua := NULLIF(left(COALESCE(_headers ->> 'user-agent', ''), 300), '');
  EXCEPTION WHEN OTHERS THEN
    _ip := NULL; _ua := NULL;
  END;
  INSERT INTO public.policy_acceptances (user_id, document, version, source, ip_address, user_agent)
  VALUES (_uid, 'terms_of_service', _terms_version, 'in_app', _ip, _ua),
         (_uid, 'privacy_policy', _privacy_version, 'in_app', _ip, _ua)
  ON CONFLICT (user_id, document, version) DO NOTHING;
END; $$;

-- 3d. Signup. Same as before, plus: the two signup checkboxes are recorded (with the server's time) when the form sent
--     the current versions, and only the two account types can be chosen (the old cast also accepted 'admin').
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _role app_role;
  _meta jsonb := COALESCE(NEW.raw_user_meta_data, '{}'::jsonb);
BEGIN
  INSERT INTO public.profiles (id, full_name, avatar_url)
  VALUES (NEW.id, COALESCE(_meta->>'full_name', NEW.email), _meta->>'avatar_url');

  _role := CASE WHEN _meta->>'role' = 'investor' THEN 'investor'::app_role ELSE 'entrepreneur'::app_role END;
  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, _role)
  ON CONFLICT DO NOTHING;

  IF _meta->>'terms_version' = public.current_policy_version('terms_of_service')
     AND _meta->>'privacy_version' = public.current_policy_version('privacy_policy') THEN
    INSERT INTO public.policy_acceptances (user_id, document, version, source)
    VALUES (NEW.id, 'terms_of_service', _meta->>'terms_version', 'signup'),
           (NEW.id, 'privacy_policy', _meta->>'privacy_version', 'signup')
    ON CONFLICT (user_id, document, version) DO NOTHING;
  END IF;
  RETURN NEW;
END; $$;

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.accept_platform_policies(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_platform_policies(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_policy_version(text) TO anon, authenticated;
