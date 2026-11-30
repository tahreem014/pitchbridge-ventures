-- Participation types and role-based agreements.
--
-- A participant (an account with the investor role: there are still only two kinds of account) can now ask to
-- take part in a startup in one of four ways. These are kinds of PARTICIPATION, not account roles, and one
-- person can take part in different startups in different ways:
--   co_founder     join as a business partner: role, responsibilities, decision-making, optional equity, exit terms
--   equity_holder  hold an agreed percentage of equity, with or without paying a price for it
--   investor       put money in: an equity investment, a loan or a revenue share (what every proposal was before)
--   contractor     provide paid services: scope, deliverables, timeline, compensation and who owns the work
--
-- What is reused, not duplicated: proposals and respond_to_proposal() (send, accept, decline, counter, accept the
-- counter, withdraw), agreements with their versions, hashes and append-only timeline, and the electronic
-- signature (review, typed name, emailed code, signed PDF). The confidentiality (NDA) workflow is unchanged; the
-- agreements refer to it.
--
-- Business rules enforced here:
--   * proposals.amount and agreements.amount mean "money the participant puts into the startup". It is required
--     for an investor, optional for an equity holder (the price, if any), and always empty for a co-founder or a
--     contractor. A contractor's pay is compensation in the terms, never funding.
--   * Nothing is given automatically. Equity and ownership exist only as written in a signed agreement, and only
--     a fully signed agreement with an amount adds to the idea's funding_raised.
--   * A participation is active only when its agreement is fully signed (status 'executed').
--   * Existing proposals and agreements are investor ones and keep their meaning and wording. New agreements use
--     template v3, which has a separate document for each participation type.

-- 1. The four ways to take part.
CREATE TYPE public.participation_type AS ENUM ('co_founder', 'equity_holder', 'investor', 'contractor');

-- 2. Proposals: the type, the type's own terms, and the founder's counter-terms.
ALTER TABLE public.proposals
  ADD COLUMN participation_type public.participation_type NOT NULL DEFAULT 'investor',
  ADD COLUMN terms jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN counter_terms jsonb;

ALTER TABLE public.proposals ALTER COLUMN amount DROP NOT NULL;
ALTER TABLE public.proposals DROP CONSTRAINT proposals_amount_positive;
ALTER TABLE public.proposals
  ADD CONSTRAINT proposals_amount_positive CHECK (amount IS NULL OR amount > 0),
  ADD CONSTRAINT proposals_money_by_type CHECK (
    CASE participation_type
      WHEN 'investor' THEN amount IS NOT NULL
      WHEN 'equity_holder' THEN equity IS NOT NULL
      ELSE amount IS NULL
    END),
  ADD CONSTRAINT proposals_contractor_no_equity CHECK (participation_type <> 'contractor' OR (equity IS NULL AND counter_equity IS NULL)),
  ADD CONSTRAINT proposals_terms_object CHECK (jsonb_typeof(terms) = 'object' AND (counter_terms IS NULL OR jsonb_typeof(counter_terms) = 'object'));

-- 3. Reading one field of a terms object. Internal helpers, not callable from the API.
CREATE OR REPLACE FUNCTION public.terms_text(_terms jsonb, _key text, _label text, _max integer, _required boolean, _min integer, _missing text)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE _v text;
BEGIN
  IF _terms ? _key AND jsonb_typeof(_terms -> _key) NOT IN ('string', 'null') THEN RAISE EXCEPTION 'The % is not valid', _label; END IF;
  _v := btrim(COALESCE(_terms ->> _key, ''));
  IF char_length(_v) > _max THEN RAISE EXCEPTION 'The % can have at most % characters', _label, _max; END IF;
  IF _required AND char_length(_v) < _min THEN RAISE EXCEPTION '%', _missing; END IF;
  RETURN _v;
END; $$;

-- A number field: NULL when absent (or JSON null) and not required.
CREATE OR REPLACE FUNCTION public.terms_number(_terms jsonb, _key text, _required boolean, _low numeric, _low_inclusive boolean, _high numeric, _message text)
RETURNS numeric LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE _n numeric;
BEGIN
  IF NOT (_terms ? _key) OR jsonb_typeof(_terms -> _key) = 'null' THEN
    IF _required THEN RAISE EXCEPTION '%', _message; END IF;
    RETURN NULL;
  END IF;
  IF jsonb_typeof(_terms -> _key) <> 'number' THEN RAISE EXCEPTION '%', _message; END IF;
  _n := (_terms ->> _key)::numeric;
  IF (_low_inclusive AND _n < _low) OR (NOT _low_inclusive AND _n <= _low) OR _n > _high THEN RAISE EXCEPTION '%', _message; END IF;
  RETURN _n;
END; $$;

-- 4. The terms a participant proposes (and a founder counters with), per type. Keeps only the known fields,
--    trimmed, and refuses anything incomplete. Everything is optional for an investor, so proposals made before
--    this migration (empty terms) stay valid.
CREATE OR REPLACE FUNCTION public.normalize_proposal_terms(_type public.participation_type, _terms jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE
  t jsonb := COALESCE(_terms, '{}'::jsonb);
  _out jsonb;
  _form text;
BEGIN
  IF jsonb_typeof(t) <> 'object' THEN RAISE EXCEPTION 'The proposal terms are not valid'; END IF;

  IF _type = 'investor' THEN
    _form := NULLIF(btrim(COALESCE(t ->> 'investment_form', '')), '');
    IF _form IS NOT NULL AND _form NOT IN ('equity', 'loan', 'revenue_share') THEN RAISE EXCEPTION 'Choose how you want to invest'; END IF;
    _out := jsonb_build_object(
      'investment_form', _form,
      'expected_returns', NULLIF(public.terms_text(t, 'expected_returns', 'expected return', 1000, false, 0, ''), ''),
      'conditions', NULLIF(public.terms_text(t, 'conditions', 'conditions', 2000, false, 0, ''), ''));
    IF _form = 'loan' THEN
      _out := _out || jsonb_build_object(
        'interest_rate', round(public.terms_number(t, 'interest_rate', true, 0, true, 100, 'Enter the yearly interest rate of the loan (0 for none)'), 2),
        'term_months', public.terms_number(t, 'term_months', true, 1, true, 120, 'The loan must last between 1 and 120 whole months'));
      IF (_out ->> 'term_months')::numeric <> trunc((_out ->> 'term_months')::numeric) THEN RAISE EXCEPTION 'The loan must last between 1 and 120 whole months'; END IF;
      _out := jsonb_set(_out, '{term_months}', to_jsonb(trunc((_out ->> 'term_months')::numeric)::integer));
      IF (t ->> 'repayment') IS NULL OR (t ->> 'repayment') NOT IN ('monthly', 'quarterly', 'at_maturity') THEN RAISE EXCEPTION 'Choose how the loan is repaid'; END IF;
      _out := _out || jsonb_build_object('repayment', t ->> 'repayment');
    END IF;

  ELSIF _type = 'equity_holder' THEN
    _out := jsonb_build_object(
      'ownership_rights', public.terms_text(t, 'ownership_rights', 'ownership rights', 2000, true, 10, 'Describe the ownership rights that come with the equity'),
      'conditions', NULLIF(public.terms_text(t, 'conditions', 'conditions', 2000, false, 0, ''), ''));

  ELSIF _type = 'co_founder' THEN
    _out := jsonb_build_object(
      'role_title', public.terms_text(t, 'role_title', 'role', 120, true, 2, 'Give the co-founder role a title, for example CTO'),
      'responsibilities', public.terms_text(t, 'responsibilities', 'responsibilities', 2000, true, 10, 'Describe the responsibilities you would take on'),
      'decision_rights', NULLIF(public.terms_text(t, 'decision_rights', 'decision-making rights', 2000, false, 0, ''), ''),
      'time_commitment', NULLIF(public.terms_text(t, 'time_commitment', 'time commitment', 200, false, 0, ''), ''),
      'vesting', NULLIF(public.terms_text(t, 'vesting', 'vesting terms', 1000, false, 0, ''), ''),
      'exit_conditions', NULLIF(public.terms_text(t, 'exit_conditions', 'exit conditions', 2000, false, 0, ''), ''));

  ELSE -- contractor
    IF (t ->> 'ip_ownership') IS NULL OR (t ->> 'ip_ownership') NOT IN ('startup', 'licensed', 'contractor') THEN
      RAISE EXCEPTION 'Choose who owns the work the contractor creates';
    END IF;
    _out := jsonb_build_object(
      'services', public.terms_text(t, 'services', 'services', 2000, true, 10, 'Describe the services you would provide'),
      'deliverables', public.terms_text(t, 'deliverables', 'deliverables', 2000, true, 3, 'List the deliverables'),
      'timeline', public.terms_text(t, 'timeline', 'timeline', 300, true, 3, 'Give the deadline or timeline'),
      'compensation_terms', public.terms_text(t, 'compensation_terms', 'compensation terms', 1000, true, 3, 'Describe the compensation, for example a fixed fee paid on delivery'),
      'compensation_amount', round(public.terms_number(t, 'compensation_amount', false, 0, true, 999999999999, 'Enter a valid compensation amount'), 2),
      'ip_ownership', t ->> 'ip_ownership');
  END IF;
  RETURN jsonb_strip_nulls(_out);
END; $$;

-- Every proposal (new, countered or accepted) passes through it.
CREATE OR REPLACE FUNCTION public.check_proposal_terms()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  NEW.terms := public.normalize_proposal_terms(NEW.participation_type, NEW.terms);
  IF NEW.counter_terms IS NOT NULL THEN
    NEW.counter_terms := public.normalize_proposal_terms(NEW.participation_type, NEW.counter_terms);
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER proposals_check_terms BEFORE INSERT OR UPDATE OF terms, counter_terms, participation_type ON public.proposals
FOR EACH ROW EXECUTE FUNCTION public.check_proposal_terms();

-- 5. A new proposal starts clean, from a participant, to the idea's real owner, never to themselves.
DROP POLICY IF EXISTS "investors create proposals" ON public.proposals;
CREATE POLICY "investors create proposals" ON public.proposals FOR INSERT TO authenticated
WITH CHECK (
  auth.uid() = investor_id
  AND investor_id <> entrepreneur_id
  AND public.has_role(auth.uid(), 'investor')
  AND status = 'pending'
  AND counter_amount IS NULL AND counter_equity IS NULL AND counter_message IS NULL AND counter_terms IS NULL AND responded_at IS NULL
  AND EXISTS (SELECT 1 FROM public.ideas i WHERE i.id = idea_id AND i.user_id = entrepreneur_id)
);

-- 6. The founder is told what kind of request arrived.
CREATE OR REPLACE FUNCTION public.notify_new_proposal()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _who text; _idea text; _what text;
BEGIN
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

-- 7. Agreements: the participation type, and an amount only where money goes into the startup.
ALTER TABLE public.agreements ADD COLUMN participation_type public.participation_type NOT NULL DEFAULT 'investor';
ALTER TABLE public.agreements ALTER COLUMN amount DROP NOT NULL;
ALTER TABLE public.agreements DROP CONSTRAINT agreements_amount_positive;
ALTER TABLE public.agreements DROP CONSTRAINT agreements_type;
ALTER TABLE public.agreements
  ADD CONSTRAINT agreements_amount_positive CHECK (amount IS NULL OR amount > 0),
  -- An investment agreement is an equity investment, a loan or another arrangement, and always has an amount.
  -- Every other agreement is named after its participation type.
  ADD CONSTRAINT agreements_type CHECK (
    (participation_type = 'investor' AND agreement_type IN ('equity', 'loan', 'other') AND amount IS NOT NULL)
    OR (participation_type <> 'investor' AND agreement_type = participation_type::text)),
  ADD CONSTRAINT agreements_money_by_type CHECK (participation_type IN ('investor', 'equity_holder') OR amount IS NULL);
CREATE INDEX idx_agreements_participation ON public.agreements (participation_type);

-- The participation type of an agreement can never change, like its parties and amount.
CREATE OR REPLACE FUNCTION public.guard_agreement_changes()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE _volatile constant text[] := ARRAY['updated_at', 'final_pdf_path', 'final_pdf_sha256', 'final_pdf_at'];
BEGIN
  IF pg_trigger_depth() > 1 THEN RETURN NEW; END IF;
  IF NEW.id <> OLD.id OR NEW.proposal_id <> OLD.proposal_id OR NEW.idea_id <> OLD.idea_id
     OR NEW.investor_id <> OLD.investor_id OR NEW.entrepreneur_id <> OLD.entrepreneur_id
     OR NEW.amount IS DISTINCT FROM OLD.amount OR NEW.participation_type IS DISTINCT FROM OLD.participation_type THEN
    RAISE EXCEPTION 'The parties, the project, the participation type and the amount of an agreement cannot be changed' USING ERRCODE = 'PB010';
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

-- 8. Checking agreement terms, now for six document types. The investment checks (and their messages) are the
--    same as before. `_complete` is false for saving a draft and true for signing. Without an amount there is
--    no payment schedule.
CREATE OR REPLACE FUNCTION public.validate_agreement_terms(_type text, _amount numeric, _terms jsonb, _complete boolean)
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  _text text; _num numeric; _item jsonb; _total numeric := 0; _count integer; _date date; _role text;
BEGIN
  IF _type IS NULL OR _type NOT IN ('equity', 'loan', 'other', 'co_founder', 'equity_holder', 'contractor') THEN RAISE EXCEPTION 'Choose the type of agreement'; END IF;
  IF _terms IS NULL OR jsonb_typeof(_terms) <> 'object' THEN RAISE EXCEPTION 'The terms are not valid'; END IF;
  _role := CASE _type WHEN 'co_founder' THEN 'co-founder' WHEN 'equity_holder' THEN 'equity holder' WHEN 'contractor' THEN 'contractor' ELSE 'investor' END;

  _text := btrim(COALESCE(_terms ->> 'governing_law', ''));
  IF char_length(_text) > 120 THEN RAISE EXCEPTION 'The governing law can have at most 120 characters'; END IF;
  IF _complete AND char_length(_text) < 3 THEN RAISE EXCEPTION 'Say which law governs the agreement'; END IF;

  _text := btrim(COALESCE(_terms ->> 'founder_responsibilities', ''));
  IF char_length(_text) > 2000 THEN RAISE EXCEPTION 'The founder''s responsibilities are too long'; END IF;
  IF _complete AND char_length(_text) < 10 THEN RAISE EXCEPTION 'Describe the founder''s responsibilities'; END IF;

  _text := btrim(COALESCE(_terms ->> 'investor_responsibilities', ''));
  IF char_length(_text) > 2000 THEN RAISE EXCEPTION 'The %''s responsibilities are too long', _role; END IF;
  IF _complete AND char_length(_text) < 10 THEN RAISE EXCEPTION 'Describe the %''s responsibilities', _role; END IF;

  _text := btrim(COALESCE(_terms ->> 'additional_terms', ''));
  IF char_length(_text) > 3000 THEN RAISE EXCEPTION 'The additional terms are too long'; END IF;
  PERFORM public.terms_text(_terms, 'ip_terms', 'intellectual property terms', 2000, false, 0, '');
  PERFORM public.terms_text(_terms, 'termination_terms', 'duration and termination terms', 2000, false, 0, '');

  IF _type = 'equity' THEN
    IF jsonb_typeof(_terms -> 'equity_percent') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Enter the equity percentage'; END IF;
    _num := (_terms ->> 'equity_percent')::numeric;
    IF _num <= 0 OR _num > 100 THEN RAISE EXCEPTION 'Equity must be more than 0 and at most 100 percent'; END IF;
  ELSIF _type = 'loan' THEN
    IF jsonb_typeof(_terms -> 'interest_rate') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Enter the yearly interest rate (0 for none)'; END IF;
    _num := (_terms ->> 'interest_rate')::numeric;
    IF _num < 0 OR _num > 100 THEN RAISE EXCEPTION 'The interest rate must be between 0 and 100 percent'; END IF;
    IF jsonb_typeof(_terms -> 'term_months') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Enter the length of the loan in months'; END IF;
    _num := (_terms ->> 'term_months')::numeric;
    IF _num <> trunc(_num) OR _num < 1 OR _num > 120 THEN RAISE EXCEPTION 'The loan must last between 1 and 120 whole months'; END IF;
    IF (_terms ->> 'repayment') IS NULL OR (_terms ->> 'repayment') NOT IN ('monthly', 'quarterly', 'at_maturity') THEN
      RAISE EXCEPTION 'Choose how the loan is repaid';
    END IF;
  ELSIF _type = 'other' THEN
    _text := btrim(COALESCE(_terms ->> 'arrangement_title', ''));
    IF char_length(_text) > 80 THEN RAISE EXCEPTION 'The arrangement title can have at most 80 characters'; END IF;
    IF _complete AND char_length(_text) < 3 THEN RAISE EXCEPTION 'Give the arrangement a title'; END IF;
    _text := btrim(COALESCE(_terms ->> 'arrangement_description', ''));
    IF char_length(_text) > 3000 THEN RAISE EXCEPTION 'The arrangement description is too long'; END IF;
    IF _complete AND char_length(_text) < 10 THEN RAISE EXCEPTION 'Describe the arrangement'; END IF;
  ELSIF _type = 'co_founder' THEN
    PERFORM public.terms_text(_terms, 'role_title', 'co-founder role', 120, _complete, 2, 'Give the co-founder role a title');
    PERFORM public.terms_text(_terms, 'decision_rights', 'decision-making rights', 2000, _complete, 10, 'Describe the co-founder''s decision-making rights');
    PERFORM public.terms_text(_terms, 'time_commitment', 'time commitment', 200, false, 0, '');
    PERFORM public.terms_text(_terms, 'vesting', 'vesting terms', 1000, false, 0, '');
    PERFORM public.terms_text(_terms, 'exit_conditions', 'exit conditions', 2000, _complete, 10, 'Describe the exit conditions');
    PERFORM public.terms_number(_terms, 'equity_percent', false, 0, false, 100, 'Equity must be more than 0 and at most 100 percent');
  ELSIF _type = 'equity_holder' THEN
    PERFORM public.terms_number(_terms, 'equity_percent', true, 0, false, 100, 'Enter an equity percentage above 0 and at most 100');
    PERFORM public.terms_text(_terms, 'ownership_rights', 'ownership rights', 2000, _complete, 10, 'Describe the equity holder''s ownership rights');
    PERFORM public.terms_text(_terms, 'equity_conditions', 'conditions', 2000, false, 0, '');
  ELSE -- contractor
    PERFORM public.terms_text(_terms, 'services', 'services', 2000, _complete, 10, 'Describe the services');
    PERFORM public.terms_text(_terms, 'deliverables', 'deliverables', 2000, _complete, 3, 'List the deliverables');
    PERFORM public.terms_text(_terms, 'timeline', 'timeline', 300, _complete, 3, 'Give the deadline or timeline');
    PERFORM public.terms_text(_terms, 'compensation_terms', 'compensation terms', 1000, _complete, 3, 'Describe the compensation');
    PERFORM public.terms_number(_terms, 'compensation_amount', false, 0, true, 999999999999, 'Enter a valid compensation amount');
    IF (_terms ->> 'ip_ownership') IS NULL OR (_terms ->> 'ip_ownership') NOT IN ('startup', 'licensed', 'contractor') THEN
      RAISE EXCEPTION 'Choose who owns the work the contractor creates';
    END IF;
  END IF;

  IF _type IN ('equity', 'loan', 'other') THEN
    PERFORM public.terms_text(_terms, 'expected_returns', 'expected return', 1000, false, 0, '');
    PERFORM public.terms_text(_terms, 'investment_conditions', 'investment conditions', 2000, false, 0, '');
  END IF;

  IF _amount IS NULL THEN
    IF _terms ? 'schedule' AND jsonb_typeof(_terms -> 'schedule') NOT IN ('array', 'null') THEN RAISE EXCEPTION 'The payment schedule is not valid'; END IF;
    IF jsonb_typeof(_terms -> 'schedule') = 'array' AND jsonb_array_length(_terms -> 'schedule') > 0 THEN
      RAISE EXCEPTION 'This agreement has no payment into the project, so it has no payment schedule';
    END IF;
    RETURN;
  END IF;

  IF jsonb_typeof(_terms -> 'schedule') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Add at least one payment to the schedule'; END IF;
  _count := jsonb_array_length(_terms -> 'schedule');
  IF _count < 1 OR _count > 12 THEN RAISE EXCEPTION 'The payment schedule needs between 1 and 12 payments'; END IF;
  FOR _item IN SELECT value FROM jsonb_array_elements(_terms -> 'schedule') LOOP
    IF jsonb_typeof(_item) <> 'object' THEN RAISE EXCEPTION 'The payment schedule is not valid'; END IF;
    IF jsonb_typeof(_item -> 'amount') IS DISTINCT FROM 'number' OR (_item ->> 'amount')::numeric <= 0 THEN
      RAISE EXCEPTION 'Every payment needs an amount above zero';
    END IF;
    IF jsonb_typeof(_item -> 'due_date') IS DISTINCT FROM 'string' OR (_item ->> 'due_date') !~ '^\d{4}-\d{2}-\d{2}$' THEN
      RAISE EXCEPTION 'Every payment needs a due date';
    END IF;
    BEGIN
      _date := (_item ->> 'due_date')::date;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'One of the due dates is not a real date';
    END;
    IF char_length(COALESCE(_item ->> 'note', '')) > 120 THEN RAISE EXCEPTION 'A payment note can have at most 120 characters'; END IF;
    _total := _total + (_item ->> 'amount')::numeric;
  END LOOP;
  IF abs(_total - _amount) > 0.005 THEN
    RAISE EXCEPTION 'The payments add up to % but the agreed amount is %', to_char(_total, 'FM999,999,999,990.00'), to_char(_amount, 'FM999,999,999,990.00');
  END IF;
END; $$;

-- Keeps only the fields each document uses, trimmed and with numbers in one form, so equal terms are equal.
-- Required fields are always present (empty while a draft is incomplete); optional ones are left out when empty.
CREATE OR REPLACE FUNCTION public.normalize_agreement_terms(_type text, _terms jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE _out jsonb;
  -- trimmed text, or NULL when empty (stripped below)
  _opt jsonb;
BEGIN
  _out := jsonb_build_object(
    'governing_law', btrim(COALESCE(_terms ->> 'governing_law', '')),
    'founder_responsibilities', btrim(COALESCE(_terms ->> 'founder_responsibilities', '')),
    'investor_responsibilities', btrim(COALESCE(_terms ->> 'investor_responsibilities', '')),
    'additional_terms', btrim(COALESCE(_terms ->> 'additional_terms', '')),
    'schedule', COALESCE((
      SELECT jsonb_agg(
        CASE WHEN NULLIF(btrim(COALESCE(s.value ->> 'note', '')), '') IS NULL
          THEN jsonb_build_object('due_date', s.value ->> 'due_date', 'amount', round((s.value ->> 'amount')::numeric, 2))
          ELSE jsonb_build_object('due_date', s.value ->> 'due_date', 'amount', round((s.value ->> 'amount')::numeric, 2), 'note', btrim(s.value ->> 'note'))
        END ORDER BY s.ordinality)
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_terms -> 'schedule') = 'array' THEN _terms -> 'schedule' ELSE '[]'::jsonb END) WITH ORDINALITY AS s(value, ordinality)
    ), '[]'::jsonb)
  );
  _opt := jsonb_build_object(
    'ip_terms', NULLIF(btrim(COALESCE(_terms ->> 'ip_terms', '')), ''),
    'termination_terms', NULLIF(btrim(COALESCE(_terms ->> 'termination_terms', '')), ''));

  IF _type = 'equity' THEN
    _out := _out || jsonb_build_object('equity_percent', round((_terms ->> 'equity_percent')::numeric, 2));
  ELSIF _type = 'loan' THEN
    _out := _out || jsonb_build_object(
      'interest_rate', round((_terms ->> 'interest_rate')::numeric, 2),
      'term_months', trunc((_terms ->> 'term_months')::numeric)::integer,
      'repayment', _terms ->> 'repayment');
  ELSIF _type = 'other' THEN
    _out := _out || jsonb_build_object(
      'arrangement_title', btrim(COALESCE(_terms ->> 'arrangement_title', '')),
      'arrangement_description', btrim(COALESCE(_terms ->> 'arrangement_description', '')));
  ELSIF _type = 'co_founder' THEN
    _out := _out || jsonb_build_object(
      'role_title', btrim(COALESCE(_terms ->> 'role_title', '')),
      'decision_rights', btrim(COALESCE(_terms ->> 'decision_rights', '')),
      'exit_conditions', btrim(COALESCE(_terms ->> 'exit_conditions', '')));
    _opt := _opt || jsonb_build_object(
      'time_commitment', NULLIF(btrim(COALESCE(_terms ->> 'time_commitment', '')), ''),
      'vesting', NULLIF(btrim(COALESCE(_terms ->> 'vesting', '')), ''),
      'equity_percent', CASE WHEN jsonb_typeof(_terms -> 'equity_percent') = 'number' THEN round((_terms ->> 'equity_percent')::numeric, 2) END);
  ELSIF _type = 'equity_holder' THEN
    _out := _out || jsonb_build_object(
      'equity_percent', round((_terms ->> 'equity_percent')::numeric, 2),
      'ownership_rights', btrim(COALESCE(_terms ->> 'ownership_rights', '')));
    _opt := _opt || jsonb_build_object('equity_conditions', NULLIF(btrim(COALESCE(_terms ->> 'equity_conditions', '')), ''));
  ELSE -- contractor
    _out := _out || jsonb_build_object(
      'services', btrim(COALESCE(_terms ->> 'services', '')),
      'deliverables', btrim(COALESCE(_terms ->> 'deliverables', '')),
      'timeline', btrim(COALESCE(_terms ->> 'timeline', '')),
      'compensation_terms', btrim(COALESCE(_terms ->> 'compensation_terms', '')),
      'ip_ownership', _terms ->> 'ip_ownership');
    _opt := _opt || jsonb_build_object(
      'compensation_amount', CASE WHEN jsonb_typeof(_terms -> 'compensation_amount') = 'number' THEN round((_terms ->> 'compensation_amount')::numeric, 2) END);
  END IF;

  IF _type IN ('equity', 'loan', 'other') THEN
    _opt := _opt || jsonb_build_object(
      'expected_returns', NULLIF(btrim(COALESCE(_terms ->> 'expected_returns', '')), ''),
      'investment_conditions', NULLIF(btrim(COALESCE(_terms ->> 'investment_conditions', '')), ''));
  END IF;
  RETURN _out || jsonb_strip_nulls(_opt);
END; $$;

-- 9. The draft agreement for an accepted proposal, on the document for its participation type. It starts from
--    what was proposed (or countered) and agreed; the governing law is left empty on purpose, so nobody can sign
--    without filling it in. Called only by respond_to_proposal().
CREATE OR REPLACE FUNCTION public.create_agreement_for_proposal(_proposal_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p public.proposals%ROWTYPE;
  t jsonb;
  _type text;
  _form text;
  _terms jsonb;
  _id uuid;
  _template constant text := 'agreement-template-v3';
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

  PERFORM public.validate_agreement_terms(_type, p.amount, _terms, false);
  _terms := public.normalize_agreement_terms(_type, _terms);

  _id := gen_random_uuid();
  INSERT INTO public.agreements (id, proposal_id, idea_id, investor_id, entrepreneur_id, agreement_type, participation_type, amount, terms, version, terms_hash, template_version)
  VALUES (_id, p.id, p.idea_id, p.investor_id, p.entrepreneur_id, _type, p.participation_type, p.amount, _terms, 1,
          public.agreement_hash(_template, p.id, p.idea_id, p.investor_id, p.entrepreneur_id, _type, p.amount, _terms, 1), _template);
  INSERT INTO public.agreement_events (agreement_id, actor_id, event, version, details)
  VALUES (_id, auth.uid(), 'created', 1, jsonb_build_object('amount', p.amount, 'type', _type, 'participation', p.participation_type));
  RETURN _id;
END; $$;

-- 10. Editing a draft. An investment agreement can switch between equity, loan and other; every other agreement
--     keeps its type. A real change is a new version on the current (v3) wording with a fresh 14 days to sign, and
--     signatures on the old version stop counting. A v1 agreement saved without changes still moves to electronic
--     signing, as before.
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
  _template constant text := 'agreement-template-v3';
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
  _clean := public.normalize_agreement_terms(_type, _terms);
  _upgrading := a.template_version = 'agreement-template-v1';
  IF _type = a.agreement_type AND _clean = a.terms AND NOT _upgrading THEN RETURN a.version; END IF;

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

-- 11. Signing (same as before). When both parties have signed, the participation becomes active; only an agreement
--     with an amount adds that money to the idea's funding_raised.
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
  _done text;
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
    IF a.amount IS NOT NULL THEN
      UPDATE public.ideas SET funding_raised = funding_raised + a.amount WHERE id = a.idea_id;
    END IF;
    INSERT INTO public.agreement_events (agreement_id, actor_id, event, version, details)
    VALUES (a.id, _uid, 'executed', a.version, jsonb_build_object('amount', a.amount, 'method', 'typed_name_otp'));
    _done := CASE WHEN a.amount IS NOT NULL
      THEN ' $' || to_char(round(a.amount), 'FM999,999,999,990') || ' now counts as raised.'
      ELSE ' The participation is now active.' END;
    INSERT INTO public.notifications (user_id, title, body, link, type)
    VALUES
      (a.investor_id, 'Agreement fully signed', 'Both of you signed the agreement for ' || _idea || '.' || _done || ' The signed PDF is on the agreement page.', '/app/agreements/' || a.id, 'agreement'),
      (a.entrepreneur_id, 'Agreement fully signed', 'Both of you signed the agreement for ' || _idea || '.' || _done || ' The signed PDF is on the agreement page.', '/app/agreements/' || a.id, 'agreement');
    RETURN 'executed';
  END IF;

  _other := CASE WHEN a.investor_id = _uid THEN a.entrepreneur_id ELSE a.investor_id END;
  INSERT INTO public.notifications (user_id, title, body, link, type)
  VALUES (_other, 'Agreement signed by ' || COALESCE(_profile_name, 'the other party'),
          COALESCE(_profile_name, 'The other party') || ' signed the agreement for ' || _idea || '. Your signature is needed.',
          '/app/agreements/' || a.id, 'agreement');
  RETURN 'draft';
END; $$;

-- 12. Rejecting and expiring say what is lost: the money for an agreement with an amount, otherwise the participation.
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
          COALESCE(_actor, 'The other party') || ' rejected the agreement for ' || COALESCE(_idea, 'your deal') || COALESCE(': "' || _why || '"', '') ||
          CASE WHEN a.amount IS NOT NULL THEN '. The money does not count.' ELSE '. The participation does not start.' END,
          '/app/agreements/' || a.id, 'agreement');
END; $$;

CREATE OR REPLACE FUNCTION public.expire_overdue_agreements()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  a public.agreements%ROWTYPE;
  _idea text;
  _lost text;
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
    _lost := CASE WHEN a.amount IS NOT NULL THEN ' The money does not count.' ELSE ' The participation does not start.' END;
    INSERT INTO public.notifications (user_id, title, body, link, type)
    VALUES
      (a.investor_id, 'Agreement expired', 'The agreement for ' || COALESCE(_idea, 'your deal') || ' was not signed by both of you in time, so it expired.' || _lost, '/app/agreements/' || a.id, 'agreement'),
      (a.entrepreneur_id, 'Agreement expired', 'The agreement for ' || COALESCE(_idea, 'your deal') || ' was not signed by both of you in time, so it expired.' || _lost, '/app/agreements/' || a.id, 'agreement');
    _count := _count + 1;
  END LOOP;
  RETURN _count;
END; $$;

-- 13. The one way to change a proposal, now for every participation type. It gains `_terms`, so the old
--     five-argument version is dropped (two versions would make calls ambiguous); calls with five arguments still
--     work. The checks per action are as before. A counter-proposal stores the full counter terms; accepting it
--     makes them the agreed terms. For an investor, an empty counter amount or equity keeps the original (as
--     before); for the other types the counter is taken exactly as sent.
DROP FUNCTION public.respond_to_proposal(uuid, text, numeric, numeric, text);
CREATE FUNCTION public.respond_to_proposal(
  _proposal_id uuid,
  _action text,
  _amount numeric DEFAULT NULL,
  _equity numeric DEFAULT NULL,
  _message text DEFAULT NULL,
  _terms jsonb DEFAULT NULL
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
    IF _amount IS NOT NULL AND (_amount <= 0 OR _amount >= 1000000000000) THEN RAISE EXCEPTION 'Enter a valid amount'; END IF;
    IF _equity IS NOT NULL AND (_equity <= 0 OR _equity > 100) THEN RAISE EXCEPTION 'Equity must be between 0 and 100'; END IF;
    IF _message IS NOT NULL AND char_length(_message) > 1000 THEN RAISE EXCEPTION 'The note is too long'; END IF;
    IF _terms IS NOT NULL AND jsonb_typeof(_terms) <> 'object' THEN RAISE EXCEPTION 'The terms are not valid'; END IF;
    IF p.participation_type = 'investor' AND _amount IS NULL THEN RAISE EXCEPTION 'Enter a valid amount'; END IF;
    IF p.participation_type = 'equity_holder' AND _equity IS NULL THEN RAISE EXCEPTION 'Enter the equity percentage'; END IF;
    IF p.participation_type IN ('co_founder', 'contractor') AND _amount IS NOT NULL THEN
      RAISE EXCEPTION 'A % proposal has no investment amount', CASE p.participation_type WHEN 'co_founder' THEN 'co-founder' ELSE 'contractor' END;
    END IF;
    IF p.participation_type = 'contractor' AND _equity IS NOT NULL THEN
      RAISE EXCEPTION 'A contractor proposal has no equity. Describe any pay in equity in the compensation terms';
    END IF;
    UPDATE public.proposals
       SET status = 'countered', counter_amount = _amount, counter_equity = _equity,
           counter_terms = COALESCE(p.terms, '{}'::jsonb) || COALESCE(_terms, '{}'::jsonb),
           counter_message = NULLIF(btrim(COALESCE(_message, '')), ''), responded_at = now()
     WHERE id = p.id;
    INSERT INTO public.notifications (user_id, title, body, link, type)
    VALUES (p.investor_id, 'Counter-offer on ' || _idea,
            CASE WHEN p.participation_type = 'investor'
              THEN _actor || ' countered with $' || to_char(round(_amount), 'FM999,999,999,990')
              ELSE _actor || ' sent a counter-proposal with different terms' END,
            '/app/proposals', 'proposal');

  ELSIF _action = 'accept_counter' THEN
    IF p.participation_type = 'investor' THEN
      _final := COALESCE(p.counter_amount, p.amount);
      UPDATE public.proposals
         SET status = 'accepted', amount = _final, equity = COALESCE(p.counter_equity, p.equity),
             terms = COALESCE(p.counter_terms, p.terms), responded_at = now()
       WHERE id = p.id;
    ELSE
      UPDATE public.proposals
         SET status = 'accepted', amount = p.counter_amount, equity = p.counter_equity,
             terms = COALESCE(p.counter_terms, p.terms), responded_at = now()
       WHERE id = p.id;
    END IF;
    _agreement := public.create_agreement_for_proposal(p.id);
    INSERT INTO public.notifications (user_id, title, body, link, type)
    VALUES (p.entrepreneur_id, 'Counter-offer accepted', _actor || ' accepted your counter-offer on ' || _idea || '. The agreement is ready for review: read it and sign.', '/app/agreements/' || _agreement, 'agreement');

  ELSIF _action = 'withdraw' THEN
    UPDATE public.proposals SET status = 'withdrawn', responded_at = now() WHERE id = p.id;
    INSERT INTO public.notifications (user_id, title, body, link, type)
    VALUES (p.entrepreneur_id, 'Proposal withdrawn', _actor || ' withdrew their proposal for ' || _idea, '/app/proposals', 'proposal');
  END IF;
END; $$;

-- 14. Who may call what: the helpers and the trigger are internal; the actions stay for signed-in users.
REVOKE EXECUTE ON FUNCTION public.terms_text(jsonb, text, text, integer, boolean, integer, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.terms_number(jsonb, text, boolean, numeric, boolean, numeric, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.normalize_proposal_terms(public.participation_type, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.check_proposal_terms() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.notify_new_proposal() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_agreement_changes() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.validate_agreement_terms(text, numeric, jsonb, boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.normalize_agreement_terms(text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.create_agreement_for_proposal(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.save_agreement_terms(uuid, text, jsonb) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.sign_agreement(uuid, integer, text, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.reject_agreement(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.expire_overdue_agreements() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.respond_to_proposal(uuid, text, numeric, numeric, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_agreement_terms(uuid, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sign_agreement(uuid, integer, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reject_agreement(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.expire_overdue_agreements() TO authenticated;
GRANT EXECUTE ON FUNCTION public.respond_to_proposal(uuid, text, numeric, numeric, text, jsonb) TO authenticated;
