-- Idea ownership and contribution protection in agreements (template v4).
--
-- Every new agreement (and every draft whose terms are saved again) gets a section that records who originally
-- created the idea, who owns the original idea and the existing intellectual property, who owns new work, the rights
-- of the participant for their participation type, what each party contributes, and how ownership can change.
--
-- What is reused, not duplicated:
--   * idea_origin_records (idea ownership and contribution history): the creator, the original title, the submission
--     time and the fingerprint are COPIED into the agreement's terms from there, by the database, never from what a
--     person sends. Nothing new is stored about who created the idea, and the origin record itself is not touched.
--   * agreements.terms, versions, hashes and electronic signatures: the new terms live in the same terms object, so
--     the signature covers them, and changing any of them makes a new version that both parties sign again.
--   * the participation types and their documents (template v3 wording stays word for word for v3 agreements).
--
-- Business rules enforced here:
--   * The original creator is shown as recorded; nobody can edit it through an agreement.
--   * Nothing is transferred or licensed by default: existing_ip starts as 'retained'.
--   * No equity is assigned: equity_percent still comes only from the accepted proposal or what the parties type.
--   * A v4 agreement cannot be signed until its ownership terms are complete.
--   * Agreements on older templates keep their wording. A draft moves to v4 the next time its terms are saved.
--
-- New terms (all inside agreements.terms):
--   idea_origin             set by the database: creator_id, creator_name, idea_title, submitted_at, pitch_version,
--                           content_hash, source
--   creator_role            the original creator's role in the startup (default 'Founder')
--   existing_ip             'retained' | 'licensed' | 'transferred'
--   existing_ip_details     the licence or transfer terms (kept only when licensed or transferred)
--   ip_ownership            who owns new work, now for every participation type ('startup' | 'licensed' | 'contractor',
--                           where 'contractor' means the participant keeps it)
--   expected_contributions  what the participant is expected to contribute
--   ownership_change_terms  optional extra conditions for changing ownership or usage rights
-- contribution_terms (how future contributions are handled) and ip_terms are reused as they are.
--
-- This is a template for a student project. It has not been reviewed by a lawyer.

-- 1. The original creator record, as it goes into an agreement. Only the public title is read from the origin
--    snapshot (the snapshot can hold confidential pitch text). Times are written in UTC so the terms, and therefore
--    the fingerprint, never depend on the session's time zone. If an idea had no origin record (every idea has one),
--    the idea itself is used and marked as such.
CREATE OR REPLACE FUNCTION public.agreement_idea_origin(_idea_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT COALESCE(
    (SELECT jsonb_strip_nulls(jsonb_build_object(
        'creator_id', o.creator_id,
        'creator_name', COALESCE(o.creator_name, (SELECT NULLIF(btrim(p.full_name), '') FROM public.profiles p WHERE p.id = o.creator_id)),
        'idea_title', COALESCE(NULLIF(btrim(o.snapshot #>> '{public,title}'), ''), i.title),
        'submitted_at', to_char(o.submitted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'pitch_version', o.pitch_version,
        'content_hash', o.content_hash,
        'source', o.source))
       FROM public.idea_origin_records o JOIN public.ideas i ON i.id = o.idea_id
      WHERE o.idea_id = _idea_id),
    (SELECT jsonb_strip_nulls(jsonb_build_object(
        'creator_id', i.user_id,
        'creator_name', (SELECT NULLIF(btrim(p.full_name), '') FROM public.profiles p WHERE p.id = i.user_id),
        'idea_title', i.title,
        'submitted_at', to_char(i.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'source', 'idea'))
       FROM public.ideas i WHERE i.id = _idea_id))
$$;

-- 2. Checking the ownership terms. `_complete` is false for saving a draft and true for signing. The website makes
--    the same checks, with the same messages.
CREATE OR REPLACE FUNCTION public.validate_ownership_terms(_type text, _terms jsonb, _complete boolean)
RETURNS void LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE
  _role text;
  _mode text;
BEGIN
  IF _terms IS NULL OR jsonb_typeof(_terms) <> 'object' THEN RAISE EXCEPTION 'The terms are not valid'; END IF;
  _role := CASE _type WHEN 'co_founder' THEN 'co-founder' WHEN 'equity_holder' THEN 'equity holder' WHEN 'contractor' THEN 'contractor' ELSE 'investor' END;

  PERFORM public.terms_text(_terms, 'creator_role', 'original creator''s role', 120, _complete, 2, 'Say what the original creator''s role in the startup is');

  IF _terms ? 'existing_ip' AND jsonb_typeof(_terms -> 'existing_ip') <> 'string' THEN
    RAISE EXCEPTION 'Choose what happens to the original idea and the existing intellectual property';
  END IF;
  _mode := _terms ->> 'existing_ip';
  IF _mode IS NULL OR _mode NOT IN ('retained', 'licensed', 'transferred') THEN
    RAISE EXCEPTION 'Choose what happens to the original idea and the existing intellectual property';
  END IF;
  PERFORM public.terms_text(_terms, 'existing_ip_details',
    CASE _mode WHEN 'licensed' THEN 'licence terms' ELSE 'transfer details' END, 2000,
    _complete AND _mode <> 'retained', 10,
    CASE _mode WHEN 'licensed' THEN 'Describe the licence to the existing intellectual property'
               ELSE 'Describe which existing intellectual property is transferred, and to whom' END);

  IF (_terms ->> 'ip_ownership') IS NULL OR (_terms ->> 'ip_ownership') NOT IN ('startup', 'licensed', 'contractor') THEN
    RAISE EXCEPTION 'Choose who owns the work the % creates', _role;
  END IF;

  PERFORM public.terms_text(_terms, 'expected_contributions', 'expected contributions', 2000, _complete, 10,
    'Describe the ' || _role || '''s expected contributions');
  PERFORM public.terms_text(_terms, 'ownership_change_terms', 'conditions for ownership changes', 2000, false, 0, '');
END; $$;

-- 3. The ownership terms as stored: trimmed, and the licence or transfer details only when they apply. Added on top of
--    normalize_agreement_terms(), which keeps every other term (and still drops unknown keys, such as an idea_origin
--    sent by a person).
CREATE OR REPLACE FUNCTION public.normalize_ownership_terms(_type text, _terms jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE _mode text := _terms ->> 'existing_ip';
BEGIN
  RETURN jsonb_build_object(
      'creator_role', btrim(COALESCE(_terms ->> 'creator_role', '')),
      'existing_ip', _mode,
      'ip_ownership', _terms ->> 'ip_ownership',
      'expected_contributions', btrim(COALESCE(_terms ->> 'expected_contributions', '')))
    || jsonb_strip_nulls(jsonb_build_object(
      'existing_ip_details', CASE WHEN _mode IN ('licensed', 'transferred') THEN NULLIF(btrim(COALESCE(_terms ->> 'existing_ip_details', '')), '') END,
      'ownership_change_terms', NULLIF(btrim(COALESCE(_terms ->> 'ownership_change_terms', '')), '')));
END; $$;

-- 4. The draft agreement for an accepted proposal, now on template v4. Everything is as in template v3, plus the
--    ownership terms: the creator record from the idea's history, 'Founder' as the creator's role, nothing transferred
--    or licensed, new work owned by the startup (a contractor keeps what was proposed), and a plain description of
--    what the participant is expected to contribute. Both parties can change all of it before signing.
CREATE OR REPLACE FUNCTION public.create_agreement_for_proposal(_proposal_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p public.proposals%ROWTYPE;
  t jsonb;
  _type text;
  _form text;
  _terms jsonb;
  _id uuid;
  _template constant text := 'agreement-template-v4';
BEGIN
  SELECT * INTO p FROM public.proposals WHERE id = _proposal_id;
  IF NOT FOUND OR p.status <> 'accepted' THEN RAISE EXCEPTION 'Only an accepted proposal can have an agreement'; END IF;

  SELECT id INTO _id FROM public.agreements WHERE proposal_id = p.id;
  IF FOUND THEN RETURN _id; END IF;

  t := COALESCE(p.terms, '{}'::jsonb);
  _terms := jsonb_build_object(
    'governing_law', '',
    'additional_terms', '',
    'schedule', CASE WHEN p.amount IS NULL THEN '[]'::jsonb
      ELSE jsonb_build_array(jsonb_build_object('due_date', to_char(current_date + 14, 'YYYY-MM-DD'), 'amount', p.amount, 'note', 'Full amount')) END);

  IF p.participation_type = 'investor' THEN
    _form := t ->> 'investment_form';
    _type := CASE WHEN p.equity IS NOT NULL THEN 'equity' WHEN _form = 'loan' THEN 'loan' ELSE 'other' END;
    _terms := _terms || jsonb_build_object(
      'founder_responsibilities', 'Use the funds only for the purposes described in the pitch, keep the investor informed with regular progress updates, and keep accurate financial records.',
      'investor_responsibilities', 'Provide the funds on the agreed schedule and keep all confidential information shared under the confidentiality terms private.',
      'investment_conditions', COALESCE(t ->> 'conditions', ''));
    IF _type = 'equity' THEN
      _terms := _terms || jsonb_build_object('equity_percent', p.equity, 'expected_returns', COALESCE(t ->> 'expected_returns', ''));
    ELSIF _type = 'loan' THEN
      _terms := _terms || jsonb_build_object('interest_rate', t -> 'interest_rate', 'term_months', t -> 'term_months', 'repayment', t -> 'repayment',
                                             'expected_returns', COALESCE(t ->> 'expected_returns', ''));
    ELSE
      _terms := _terms || jsonb_build_object(
        'arrangement_title', CASE WHEN _form = 'revenue_share' THEN 'Revenue share' ELSE 'Investment arrangement' END,
        'arrangement_description', COALESCE(t ->> 'expected_returns', ''));
    END IF;

  ELSIF p.participation_type = 'equity_holder' THEN
    _type := 'equity_holder';
    _terms := _terms || jsonb_build_object(
      'equity_percent', p.equity,
      'ownership_rights', COALESCE(t ->> 'ownership_rights', ''),
      'equity_conditions', COALESCE(t ->> 'conditions', ''),
      'founder_responsibilities', 'Issue or transfer the agreed equity to the Equity Holder once this agreement is signed, record it in the Project''s ownership records, and keep the Equity Holder informed about matters that affect their holding.',
      'investor_responsibilities', CASE WHEN p.amount IS NULL
        THEN 'Respect the conditions attached to the equity and keep all confidential information shared under the confidentiality terms private.'
        ELSE 'Pay the agreed price on the agreed schedule, respect the conditions attached to the equity, and keep all confidential information shared under the confidentiality terms private.' END);

  ELSIF p.participation_type = 'co_founder' THEN
    _type := 'co_founder';
    _terms := _terms || jsonb_build_object(
      'role_title', COALESCE(t ->> 'role_title', ''),
      'investor_responsibilities', COALESCE(t ->> 'responsibilities', ''),
      'founder_responsibilities', 'Share the information about the Project that the Co-founder needs, involve the Co-founder in decisions as set out in this agreement, and keep accurate records.',
      'decision_rights', COALESCE(t ->> 'decision_rights', ''),
      'exit_conditions', COALESCE(t ->> 'exit_conditions', ''),
      'time_commitment', COALESCE(t ->> 'time_commitment', ''),
      'vesting', COALESCE(t ->> 'vesting', ''))
      || jsonb_strip_nulls(jsonb_build_object('equity_percent', p.equity));

  ELSE
    _type := 'contractor';
    _terms := _terms || jsonb_build_object(
      'services', COALESCE(t ->> 'services', ''),
      'deliverables', COALESCE(t ->> 'deliverables', ''),
      'timeline', COALESCE(t ->> 'timeline', ''),
      'compensation_terms', COALESCE(t ->> 'compensation_terms', ''),
      'ip_ownership', COALESCE(t ->> 'ip_ownership', 'startup'),
      'founder_responsibilities', 'Give the Contractor the information and access needed to deliver the services, review the deliverables promptly, and pay the agreed compensation on time.',
      'investor_responsibilities', 'Deliver the services and deliverables described in this agreement to a professional standard and on time, and keep the Project''s confidential information private.')
      || jsonb_strip_nulls(jsonb_build_object('compensation_amount', t -> 'compensation_amount'));
  END IF;

  -- The ownership section. The same default wording is in the website (agreementCore.ts).
  _terms := _terms || jsonb_build_object(
    'creator_role', 'Founder',
    'existing_ip', 'retained',
    'ip_ownership', COALESCE(_terms ->> 'ip_ownership', 'startup'),
    'expected_contributions', CASE p.participation_type
      WHEN 'investor' THEN 'Provide the funds set out in this agreement on the agreed schedule. Any advice, introductions or other help the Investor offers is voluntary unless this agreement says otherwise.'
      WHEN 'equity_holder' THEN CASE WHEN p.amount IS NULL
        THEN 'No work or money is expected in return for the equity, unless the conditions in this agreement say otherwise.'
        ELSE 'Pay the agreed price for the equity on the agreed schedule. No work is expected unless the conditions in this agreement say otherwise.' END
      WHEN 'co_founder' THEN 'Work on the Project in the role and with the time commitment set out in this agreement, and carry out the responsibilities listed in it.'
      ELSE 'Deliver the services and deliverables set out in this agreement, to the agreed timeline.' END);

  PERFORM public.validate_agreement_terms(_type, p.amount, _terms, false);
  PERFORM public.validate_ownership_terms(_type, _terms, false);
  _terms := public.normalize_agreement_terms(_type, _terms) || public.normalize_ownership_terms(_type, _terms)
            || jsonb_strip_nulls(jsonb_build_object('idea_origin', public.agreement_idea_origin(p.idea_id)));

  _id := gen_random_uuid();
  INSERT INTO public.agreements (id, proposal_id, idea_id, investor_id, entrepreneur_id, agreement_type, participation_type, amount, terms, version, terms_hash, template_version)
  VALUES (_id, p.id, p.idea_id, p.investor_id, p.entrepreneur_id, _type, p.participation_type, p.amount, _terms, 1,
          public.agreement_hash(_template, p.id, p.idea_id, p.investor_id, p.entrepreneur_id, _type, p.amount, _terms, 1), _template);
  INSERT INTO public.agreement_events (agreement_id, actor_id, event, version, details)
  VALUES (_id, auth.uid(), 'created', 1, jsonb_build_object('amount', p.amount, 'type', _type, 'participation', p.participation_type));
  RETURN _id;
END; $$;

-- 5. Editing a draft: as before, plus the ownership terms. The creator record is always taken again from the idea's
--    history (whatever was sent is ignored), so nobody can change it through an agreement. Any real change, including
--    to the ownership terms, is a new version on template v4 with a fresh 14 days to sign, and signatures on the old
--    version stop counting. Saving a draft written on an older template adds the ownership section, which is a change.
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
  _template constant text := 'agreement-template-v4';
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO a FROM public.agreements WHERE id = _agreement_id AND (investor_id = _uid OR entrepreneur_id = _uid) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Agreement not found'; END IF;
  IF a.status <> 'draft' THEN RAISE EXCEPTION 'This agreement can no longer be changed'; END IF;
  IF a.expires_at IS NOT NULL AND a.expires_at <= now() THEN RAISE EXCEPTION 'This agreement has expired' USING ERRCODE = 'PB006'; END IF;
  IF a.participation_type = 'investor' THEN
    IF _type IS NULL OR _type NOT IN ('equity', 'loan', 'other') THEN RAISE EXCEPTION 'An investment agreement is an equity investment, a loan or another arrangement'; END IF;
  ELSIF _type IS DISTINCT FROM a.participation_type::text THEN
    RAISE EXCEPTION 'The type of this agreement cannot change. Make a new proposal for a different kind of participation';
  END IF;

  PERFORM public.validate_agreement_terms(_type, a.amount, _terms, false);
  PERFORM public.validate_ownership_terms(_type, _terms, false);
  _clean := public.normalize_agreement_terms(_type, _terms) || public.normalize_ownership_terms(_type, _terms)
            || jsonb_strip_nulls(jsonb_build_object('idea_origin', public.agreement_idea_origin(a.idea_id)));
  _upgrading := a.template_version = 'agreement-template-v1';
  IF _type = a.agreement_type AND _clean = a.terms AND a.template_version = _template THEN RETURN a.version; END IF;

  SELECT array_agg(k ORDER BY k) INTO _changed FROM (
    SELECT x.key AS k FROM (SELECT jsonb_object_keys(_clean) AS key UNION SELECT jsonb_object_keys(a.terms)) x
    WHERE (_clean -> x.key) IS DISTINCT FROM (a.terms -> x.key)
    UNION ALL SELECT 'agreement_type' WHERE _type <> a.agreement_type
  ) t;

  UPDATE public.agreements
     SET agreement_type = _type, terms = _clean, version = a.version + 1, template_version = _template,
         terms_hash = public.agreement_hash(_template, a.proposal_id, a.idea_id, a.investor_id, a.entrepreneur_id, _type, a.amount, _clean, a.version + 1),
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

-- 6. The checks every signing step shares: as before, plus complete ownership terms on a v4 agreement. Drafts on
--    older templates are unchanged (they can still be signed with the wording they have).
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
  IF a.template_version = 'agreement-template-v4' THEN
    PERFORM public.validate_ownership_terms(a.agreement_type, a.terms, true);
  END IF;
  IF EXISTS (SELECT 1 FROM public.agreement_confirmations c WHERE c.agreement_id = a.id AND c.version = a.version AND c.user_id = _user) THEN
    RAISE EXCEPTION 'You have already signed this version' USING ERRCODE = 'PB012';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.agreement_events e WHERE e.agreement_id = a.id AND e.actor_id = _user AND e.event = 'reviewed' AND e.version = a.version) THEN
    RAISE EXCEPTION 'Read the whole agreement before signing it' USING ERRCODE = 'PB004';
  END IF;
END; $$;

-- 7. Who may call what: the new helpers are internal. The changed functions keep their grants (CREATE OR REPLACE
--    does not change them); they are repeated here so this file says the whole story.
REVOKE EXECUTE ON FUNCTION public.agreement_idea_origin(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.validate_ownership_terms(text, jsonb, boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.normalize_ownership_terms(text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.create_agreement_for_proposal(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.assert_can_sign(public.agreements, uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.save_agreement_terms(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_agreement_terms(uuid, text, jsonb) TO authenticated;
