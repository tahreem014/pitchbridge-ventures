-- Safepay sandbox payments for agreement payment schedules.
-- NOT APPLIED to any database yet. Review it, test it on a development database, then apply it on purpose.
--
-- What this adds
--   * public.payments        one row per payment attempt for one item of an executed agreement's payment schedule.
--   * public.payment_events  one row per Safepay webhook event, so the same event is never processed twice.
--   * Functions that only the Edge Functions (service role) can call. The browser can read its own payments and
--     nothing else: it cannot insert, update or delete a payment, and it never sends an amount.
-- What this does NOT touch: agreements, proposals, ideas.funding_raised and every existing function stay as they are.
-- No card number, CVV or expiry is ever stored. Card entry happens on Safepay's own secure page.
--
-- Who pays: the participant of the agreement (agreements.investor_id) pays the project's founder (entrepreneur_id).
-- What is owed: terms.schedule[i].amount of an EXECUTED agreement whose amount is not null. Agreements without an
-- agreed payment (co-founder, contractor, unpaid equity) have no schedule and can never get a payment.

-- 1. Payments ----------------------------------------------------------------------------------------------------
CREATE TABLE public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id uuid NOT NULL REFERENCES public.agreements(id) ON DELETE RESTRICT,
  schedule_index integer NOT NULL CHECK (schedule_index >= 0),
  payer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  payee_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL CHECK (currency IN ('PKR', 'USD')),
  purpose text NOT NULL,
  reference text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'successful', 'failed', 'cancelled')),
  provider text NOT NULL DEFAULT 'safepay' CHECK (provider = 'safepay'),
  provider_tracker text UNIQUE,
  failure_reason text,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payments_two_people CHECK (payer_id <> payee_id),
  CONSTRAINT payments_paid_consistent CHECK ((status = 'successful') = (paid_at IS NOT NULL))
);
-- At most one pending attempt and at most one successful payment per schedule item. A failed or cancelled attempt
-- does not block a new one.
CREATE UNIQUE INDEX payments_one_successful ON public.payments (agreement_id, schedule_index) WHERE status = 'successful';
CREATE UNIQUE INDEX payments_one_pending ON public.payments (agreement_id, schedule_index) WHERE status = 'pending';
CREATE INDEX idx_payments_payer ON public.payments (payer_id, created_at DESC);
CREATE INDEX idx_payments_payee ON public.payments (payee_id, created_at DESC);
CREATE INDEX idx_payments_agreement ON public.payments (agreement_id, schedule_index, created_at DESC);
CREATE TRIGGER payments_updated BEFORE UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "parties read their payments" ON public.payments FOR SELECT
  USING (auth.uid() = payer_id OR auth.uid() = payee_id);
-- No INSERT / UPDATE / DELETE policy and no grant: only the functions below, run by the Edge Functions, write.
REVOKE ALL ON public.payments FROM anon, authenticated;
GRANT SELECT ON public.payments TO authenticated;

-- 2. Webhook events (never readable from the browser) -------------------------------------------------------------
CREATE TABLE public.payment_events (
  event_token text PRIMARY KEY,
  event_type text NOT NULL,
  tracker text,
  outcome text,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);
ALTER TABLE public.payment_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payment_events FROM anon, authenticated;

-- 3. Functions (service role only) --------------------------------------------------------------------------------

-- Starts a payment for one schedule item, or returns the open attempt that already exists. The amount comes from
-- the executed agreement in the database; the caller only names the agreement and the item.
CREATE OR REPLACE FUNCTION public.begin_payment(_payer uuid, _agreement uuid, _index integer, _currency text)
RETURNS public.payments LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  a public.agreements%ROWTYPE;
  item jsonb;
  open_row public.payments%ROWTYPE;
  _title text;
  _id uuid := gen_random_uuid();
  result public.payments%ROWTYPE;
BEGIN
  IF _currency NOT IN ('PKR', 'USD') THEN RAISE EXCEPTION 'Unsupported currency'; END IF;
  SELECT * INTO a FROM public.agreements WHERE id = _agreement FOR SHARE;
  IF NOT FOUND OR a.investor_id <> _payer THEN RAISE EXCEPTION 'Only the paying party of this agreement can pay'; END IF;
  IF a.status <> 'executed' THEN RAISE EXCEPTION 'Payments open only after both parties have signed the agreement'; END IF;
  IF a.amount IS NULL THEN RAISE EXCEPTION 'This agreement has no agreed payment'; END IF;
  item := a.terms -> 'schedule' -> _index;
  IF item IS NULL OR jsonb_typeof(item -> 'amount') <> 'number' THEN RAISE EXCEPTION 'This payment is not in the agreement schedule'; END IF;

  -- Serialise attempts for this schedule item.
  PERFORM pg_advisory_xact_lock(hashtextextended(_agreement::text || ':' || _index, 0));
  IF EXISTS (SELECT 1 FROM public.payments WHERE agreement_id = _agreement AND schedule_index = _index AND status = 'successful') THEN
    RAISE EXCEPTION 'This payment has already been made';
  END IF;
  SELECT * INTO open_row FROM public.payments WHERE agreement_id = _agreement AND schedule_index = _index AND status = 'pending';
  IF FOUND THEN
    IF open_row.created_at > now() - interval '30 minutes' AND open_row.currency = _currency THEN RETURN open_row; END IF;
    UPDATE public.payments SET status = 'cancelled', failure_reason = 'Expired before it was completed' WHERE id = open_row.id;
  END IF;

  SELECT coalesce(i.title, 'PitchBridge idea') INTO _title FROM public.ideas i WHERE i.id = a.idea_id;
  INSERT INTO public.payments (id, agreement_id, schedule_index, payer_id, payee_id, amount, currency, purpose, reference)
  VALUES (_id, a.id, _index, a.investor_id, a.entrepreneur_id, round((item ->> 'amount')::numeric, 2), _currency,
          left(concat('Payment ', _index + 1, ' of ', jsonb_array_length(a.terms -> 'schedule'), ' for ', _title, coalesce(' - ' || nullif(item ->> 'note', ''), '')), 200),
          'PB-' || upper(substr(replace(_id::text, '-', ''), 1, 10)))
  RETURNING * INTO result;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.set_payment_tracker(_payment uuid, _tracker text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.payments SET provider_tracker = _tracker WHERE id = _payment AND status = 'pending' AND provider_tracker IS NULL;
$$;

-- Applies a result that the Edge Function has already confirmed with Safepay's server API.
--   'successful' may follow pending, failed or cancelled (a payment can complete after the user came back with "cancel").
--   'failed' and 'cancelled' apply only to a pending payment, so a payment that succeeded is never downgraded.
-- Returns what happened: 'applied', 'duplicate', 'ignored' or 'unknown'.
CREATE OR REPLACE FUNCTION public.apply_payment_result(_tracker text, _outcome text, _reason text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p public.payments%ROWTYPE;
  _idea text;
BEGIN
  IF _outcome NOT IN ('successful', 'failed', 'cancelled') THEN RAISE EXCEPTION 'Unknown outcome'; END IF;
  SELECT * INTO p FROM public.payments WHERE provider_tracker = _tracker FOR UPDATE;
  IF NOT FOUND THEN RETURN 'unknown'; END IF;
  IF p.status = 'successful' THEN RETURN CASE WHEN _outcome = 'successful' THEN 'duplicate' ELSE 'ignored' END; END IF;
  IF _outcome = 'successful' THEN
    UPDATE public.payments SET status = 'successful', paid_at = now(), failure_reason = NULL WHERE id = p.id;
    SELECT i.title INTO _idea FROM public.agreements a JOIN public.ideas i ON i.id = a.idea_id WHERE a.id = p.agreement_id;
    INSERT INTO public.notifications (user_id, title, body, link, type)
    VALUES
      (p.payer_id, 'Payment successful', concat('Your payment ', p.reference, ' for ', coalesce(_idea, 'the agreement'), ' went through.'), '/app/payments/' || p.id, 'payment'),
      (p.payee_id, 'Payment received', concat('A payment ', p.reference, ' for ', coalesce(_idea, 'the agreement'), ' was received.'), '/app/payments/' || p.id, 'payment');
    RETURN 'applied';
  END IF;
  IF p.status <> 'pending' THEN RETURN 'ignored'; END IF;
  UPDATE public.payments SET status = _outcome, failure_reason = left(_reason, 300) WHERE id = p.id;
  RETURN 'applied';
END $$;

-- The payer chose "Cancel" on the payment page. Only a pending payment of their own can be cancelled this way.
CREATE OR REPLACE FUNCTION public.cancel_payment(_payment uuid)
RETURNS public.payments LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE result public.payments%ROWTYPE;
BEGIN
  UPDATE public.payments SET status = 'cancelled', failure_reason = 'Cancelled by the payer'
   WHERE id = _payment AND payer_id = auth.uid() AND status = 'pending'
   RETURNING * INTO result;
  IF NOT FOUND THEN
    SELECT * INTO result FROM public.payments WHERE id = _payment AND (payer_id = auth.uid() OR payee_id = auth.uid());
    IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found'; END IF;
  END IF;
  RETURN result;
END $$;

-- Webhook de-duplication. Returns true when this event still has to be processed (new, or an earlier try did not finish).
CREATE OR REPLACE FUNCTION public.claim_payment_event(_token text, _type text, _tracker text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE done timestamptz;
BEGIN
  INSERT INTO public.payment_events (event_token, event_type, tracker) VALUES (_token, _type, _tracker) ON CONFLICT (event_token) DO NOTHING;
  SELECT processed_at INTO done FROM public.payment_events WHERE event_token = _token;
  RETURN done IS NULL;
END $$;

CREATE OR REPLACE FUNCTION public.finish_payment_event(_token text, _outcome text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.payment_events SET outcome = _outcome, processed_at = now() WHERE event_token = _token;
$$;

REVOKE EXECUTE ON FUNCTION public.begin_payment(uuid, uuid, integer, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_payment_tracker(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.apply_payment_result(text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.claim_payment_event(text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.finish_payment_event(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.begin_payment(uuid, uuid, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_payment_tracker(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.apply_payment_result(text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_payment_event(text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.finish_payment_event(text, text) TO service_role;
REVOKE EXECUTE ON FUNCTION public.cancel_payment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_payment(uuid) TO authenticated;

-- 4. Live updates on the payment page.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'payments') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.payments;
  END IF;
END $$;
