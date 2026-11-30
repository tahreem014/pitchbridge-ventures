-- Growth & Performance: how a startup is doing, and what each participant contributes to it.
--
-- What is reused, not duplicated:
--   * idea_milestones (20261129090000) stays the one list of milestones AND tasks. It gains who an item is assigned to
--     and when work on it started, so the dashboard can show pending, ongoing and completed work and each person's
--     tasks. Title, description and deadline still never change; an open item can now be (re)assigned and started.
--   * idea_contributions, the agreements (participation type, role and terms) and can_view_idea_history() (founder +
--     people with a fully signed agreement) are read as they are.
--   * Pitch interest (idea_views, favorites, proposals) and ideas.funding_raised / funding_target / stage.
-- What is new:
--   * startup_kpis + startup_kpi_values: business figures the founder enters by hand (customers, revenue, ...), each
--     with an optional goal and a dated history of values. These are the only manually entered numbers; everything
--     else on the dashboard is calculated from records that already exist.
--   * get_startup_performance(): the calculated figures a caller may see (team, funding, interest), and
--     list_my_startups(): the startups the caller founded or has a fully signed agreement on.
--
-- Who sees what. The founder sees everything and is the only one who manages KPIs and milestones. Participants with
-- a fully signed agreement see, by their participation type:
--   * co-founders: everything the founder sees (read only);
--   * equity holders and investors ("stakeholders"): KPIs shared with stakeholders or the whole team, and funding;
--   * contractors: KPIs shared with the whole team. No funding or pitch-interest figures.
-- Pitch interest (views, saves, proposals) is for the founder and co-founders only. Each KPI says who it is shared
-- with ('team', 'stakeholders' or 'founders'); revenue-type figures default to stakeholders in the app.
--
-- Error codes: PB001 not found / no access, PB010 cannot be changed, PB099 bad input (same as the history feature).

-- 0. Helpers. All answer for the caller only.
CREATE OR REPLACE FUNCTION public.is_idea_founder(_idea_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.ideas i WHERE i.id = _idea_id AND i.user_id = auth.uid())
$$;

-- The caller's access to a startup: 'founder', 'co_founder', 'stakeholder' (equity holder or investor), 'team'
-- (contractor), or NULL (no access). Someone with several agreements gets the highest level.
CREATE OR REPLACE FUNCTION public.startup_access_level(_idea_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN NULL
    WHEN EXISTS (SELECT 1 FROM public.ideas i WHERE i.id = _idea_id AND i.user_id = auth.uid()) THEN 'founder'
    ELSE (
      SELECT CASE
        WHEN bool_or(a.participation_type = 'co_founder') THEN 'co_founder'
        WHEN bool_or(a.participation_type IN ('equity_holder', 'investor')) THEN 'stakeholder'
        WHEN count(*) > 0 THEN 'team'
      END
      FROM public.agreements a
      WHERE a.idea_id = _idea_id AND a.investor_id = auth.uid() AND a.status = 'executed')
  END
$$;

-- Whether the caller may see a KPI shared with the given audience.
CREATE OR REPLACE FUNCTION public.can_view_startup_kpi(_idea_id uuid, _audience text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(CASE public.startup_access_level(_idea_id)
    WHEN 'founder' THEN true
    WHEN 'co_founder' THEN true
    WHEN 'stakeholder' THEN _audience IN ('team', 'stakeholders')
    WHEN 'team' THEN _audience = 'team'
  END, false)
$$;

-- Internal: whether a given person may be given work on an idea (its founder, or someone with a signed agreement).
CREATE OR REPLACE FUNCTION public.is_startup_member(_idea_id uuid, _user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _user IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.ideas i WHERE i.id = _idea_id AND i.user_id = _user)
    OR EXISTS (SELECT 1 FROM public.agreements a WHERE a.idea_id = _idea_id AND a.investor_id = _user AND a.status = 'executed'))
$$;

-- 1. KPIs and goals, entered by the founder.
CREATE TABLE public.startup_kpis (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idea_id uuid NOT NULL REFERENCES public.ideas(id) ON DELETE CASCADE,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'other',
  unit text NOT NULL DEFAULT 'count',
  audience text NOT NULL DEFAULT 'team',
  description text,
  target_value numeric(14,2),             -- the goal, if there is one
  target_date date,                       -- when the goal should be reached
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT startup_kpis_name CHECK (char_length(btrim(name)) BETWEEN 2 AND 80),
  CONSTRAINT startup_kpis_category CHECK (category IN ('customers', 'revenue', 'product', 'market', 'acquisition', 'other')),
  CONSTRAINT startup_kpis_unit CHECK (unit IN ('count', 'currency', 'percent')),
  CONSTRAINT startup_kpis_audience CHECK (audience IN ('team', 'stakeholders', 'founders')),
  CONSTRAINT startup_kpis_description CHECK (description IS NULL OR char_length(description) <= 500),
  CONSTRAINT startup_kpis_target CHECK (target_value IS NULL OR (target_value > 0 AND (unit <> 'percent' OR target_value <= 100))),
  CONSTRAINT startup_kpis_target_date CHECK (target_date IS NULL OR (target_value IS NOT NULL AND target_date >= DATE '2000-01-01'))
);
CREATE UNIQUE INDEX startup_kpis_name_unique ON public.startup_kpis (idea_id, lower(btrim(name)));

-- The dated values of a KPI: one per KPI and date. Editing a value keeps the date it describes and moves updated_at.
CREATE TABLE public.startup_kpi_values (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kpi_id uuid NOT NULL REFERENCES public.startup_kpis(id) ON DELETE CASCADE,
  idea_id uuid NOT NULL REFERENCES public.ideas(id) ON DELETE CASCADE,  -- copied from the KPI by the trigger
  recorded_for date NOT NULL,             -- the date the figure describes
  value numeric(14,2) NOT NULL,
  note text,
  recorded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,          -- who last saved it
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT startup_kpi_values_one_per_date UNIQUE (kpi_id, recorded_for),
  CONSTRAINT startup_kpi_values_note CHECK (note IS NULL OR char_length(note) <= 300),
  CONSTRAINT startup_kpi_values_date CHECK (recorded_for >= DATE '2000-01-01')
);
CREATE INDEX idx_startup_kpi_values_kpi ON public.startup_kpi_values (kpi_id, recorded_for);
CREATE INDEX idx_startup_kpi_values_idea ON public.startup_kpi_values (idea_id);

-- Tidies a KPI and keeps what must not move: its startup, and its unit once it has values.
CREATE OR REPLACE FUNCTION public.prepare_startup_kpi()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- The account that created it was removed: nothing else changes.
  IF TG_OP = 'UPDATE' AND NEW.created_by IS NULL AND (to_jsonb(NEW) - 'created_by') = (to_jsonb(OLD) - 'created_by') THEN RETURN NEW; END IF;
  NEW.name := regexp_replace(btrim(NEW.name), '\s+', ' ', 'g');
  NEW.description := NULLIF(btrim(COALESCE(NEW.description, '')), '');
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
    NEW.created_by := COALESCE(auth.uid(), NEW.created_by);
    IF (SELECT count(*) FROM public.startup_kpis WHERE idea_id = NEW.idea_id) >= 30 THEN
      RAISE EXCEPTION 'A startup can have at most 30 KPIs' USING ERRCODE = 'PB099';
    END IF;
  ELSE
    IF NEW.idea_id <> OLD.idea_id THEN
      RAISE EXCEPTION 'A KPI cannot be moved to another startup' USING ERRCODE = 'PB010';
    END IF;
    NEW.created_at := OLD.created_at;
    NEW.created_by := OLD.created_by;
    IF NEW.unit <> OLD.unit AND EXISTS (SELECT 1 FROM public.startup_kpi_values v WHERE v.kpi_id = OLD.id) THEN
      RAISE EXCEPTION 'The unit of a KPI cannot change once it has values' USING ERRCODE = 'PB010';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END; $$;
CREATE TRIGGER startup_kpis_prepare BEFORE INSERT OR UPDATE ON public.startup_kpis
FOR EACH ROW EXECUTE FUNCTION public.prepare_startup_kpi();

-- Ties a value to its KPI's startup and checks it against the KPI's unit.
CREATE OR REPLACE FUNCTION public.prepare_startup_kpi_value()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE k public.startup_kpis%ROWTYPE;
BEGIN
  -- The account that saved it was removed: nothing else changes.
  IF TG_OP = 'UPDATE' AND NEW.recorded_by IS NULL AND (to_jsonb(NEW) - 'recorded_by') = (to_jsonb(OLD) - 'recorded_by') THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.kpi_id <> OLD.kpi_id THEN
    RAISE EXCEPTION 'A value cannot be moved to another KPI' USING ERRCODE = 'PB010';
  END IF;
  SELECT * INTO k FROM public.startup_kpis WHERE id = NEW.kpi_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'KPI not found' USING ERRCODE = 'PB001'; END IF;
  NEW.idea_id := k.idea_id;
  IF (TG_OP = 'INSERT' OR NEW.recorded_for <> OLD.recorded_for) AND NEW.recorded_for > current_date + 1 THEN
    RAISE EXCEPTION 'A figure cannot be recorded for a future date' USING ERRCODE = 'PB099';
  END IF;
  IF k.unit = 'count' AND NEW.value < 0 THEN RAISE EXCEPTION 'A count cannot be negative' USING ERRCODE = 'PB099'; END IF;
  IF k.unit = 'percent' AND (NEW.value < 0 OR NEW.value > 100) THEN RAISE EXCEPTION 'A percentage must be between 0 and 100' USING ERRCODE = 'PB099'; END IF;
  NEW.note := NULLIF(btrim(COALESCE(NEW.note, '')), '');
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
    IF (SELECT count(*) FROM public.startup_kpi_values WHERE kpi_id = NEW.kpi_id) >= 500 THEN
      RAISE EXCEPTION 'A KPI can have at most 500 values' USING ERRCODE = 'PB099';
    END IF;
  ELSIF NEW.created_at <> OLD.created_at THEN
    NEW.created_at := OLD.created_at;
  END IF;
  NEW.recorded_by := COALESCE(auth.uid(), NEW.recorded_by);
  NEW.updated_at := now();
  RETURN NEW;
END; $$;
CREATE TRIGGER startup_kpi_values_prepare BEFORE INSERT OR UPDATE ON public.startup_kpi_values
FOR EACH ROW EXECUTE FUNCTION public.prepare_startup_kpi_value();

ALTER TABLE public.startup_kpis ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.startup_kpi_values ENABLE ROW LEVEL SECURITY;
CREATE POLICY "founder and the team read the KPIs shared with them" ON public.startup_kpis FOR SELECT TO authenticated
USING (public.can_view_startup_kpi(idea_id, audience));
CREATE POLICY "founders add KPIs" ON public.startup_kpis FOR INSERT TO authenticated
WITH CHECK (public.is_idea_founder(idea_id));
CREATE POLICY "founders change KPIs" ON public.startup_kpis FOR UPDATE TO authenticated
USING (public.is_idea_founder(idea_id)) WITH CHECK (public.is_idea_founder(idea_id));
CREATE POLICY "founders remove KPIs" ON public.startup_kpis FOR DELETE TO authenticated
USING (public.is_idea_founder(idea_id));

CREATE POLICY "founder and the team read the values of KPIs shared with them" ON public.startup_kpi_values FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.startup_kpis k WHERE k.id = kpi_id AND public.can_view_startup_kpi(k.idea_id, k.audience)));
CREATE POLICY "founders add KPI values" ON public.startup_kpi_values FOR INSERT TO authenticated
WITH CHECK (public.is_idea_founder(idea_id));
CREATE POLICY "founders change KPI values" ON public.startup_kpi_values FOR UPDATE TO authenticated
USING (public.is_idea_founder(idea_id)) WITH CHECK (public.is_idea_founder(idea_id));
CREATE POLICY "founders remove KPI values" ON public.startup_kpi_values FOR DELETE TO authenticated
USING (public.is_idea_founder(idea_id));

REVOKE ALL ON public.startup_kpis, public.startup_kpi_values FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.startup_kpis, public.startup_kpi_values TO authenticated;

-- 2. Milestones and tasks: who an item is assigned to, and when work on it started (an open, started item is
--    "ongoing"). Title, description and deadline stay fixed, and closed items stay frozen, as before.
ALTER TABLE public.idea_milestones
  ADD COLUMN assignee_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN assigned_at timestamptz,
  ADD COLUMN started_at timestamptz,
  ADD COLUMN started_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD CONSTRAINT idea_milestones_started CHECK (started_by IS NULL OR started_at IS NOT NULL);
CREATE INDEX idx_idea_milestones_assignee ON public.idea_milestones (assignee_id) WHERE assignee_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.guard_idea_milestone()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  _close constant text[] := ARRAY['status', 'closed_by', 'closed_at', 'closing_note'];
  _links constant text[] := ARRAY['created_by', 'closed_by', 'assignee_id', 'started_by'];
  _work constant text[] := ARRAY['assignee_id', 'assigned_at', 'started_at', 'started_by'];
BEGIN
  IF NOT public.is_api_request() THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'A milestone cannot be deleted. Cancel it instead' USING ERRCODE = 'PB010';
  END IF;
  IF pg_trigger_depth() > 1 AND (to_jsonb(NEW) - _links) = (to_jsonb(OLD) - _links) THEN RETURN NEW; END IF;  -- an account was removed
  IF OLD.status = 'planned' AND NEW.status IN ('completed', 'cancelled') AND (to_jsonb(NEW) - _close) = (to_jsonb(OLD) - _close) THEN
    RETURN NEW;
  END IF;
  -- While it is open: assigning it to someone, or starting it (once).
  IF OLD.status = 'planned' AND NEW.status = 'planned' AND (to_jsonb(NEW) - _work) = (to_jsonb(OLD) - _work)
     AND (OLD.started_at IS NULL OR (NEW.started_at = OLD.started_at AND NEW.started_by IS NOT DISTINCT FROM OLD.started_by)) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'A closed milestone cannot be changed, and an open one can only be assigned, started, completed or cancelled' USING ERRCODE = 'PB010';
END; $$;

-- Tells someone they were given a milestone or task (not when they gave it to themself).
CREATE OR REPLACE FUNCTION public.notify_milestone_assignee(_idea_id uuid, _kind text, _title text, _assignee uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF _assignee IS NULL OR _assignee = auth.uid() THEN RETURN; END IF;
  INSERT INTO public.notifications (user_id, title, body, link, type)
  SELECT _assignee, (CASE _kind WHEN 'task' THEN 'New task' ELSE 'New milestone' END) || ' on ' || i.title,
         'You were assigned "' || _title || '".', '/app/growth?startup=' || i.id::text || '&tab=mine', 'contribution'
    FROM public.ideas i WHERE i.id = _idea_id;
END; $$;

-- Adding a milestone or task, now optionally assigned to someone on the team. The old five-argument version is
-- replaced; calls that leave out _assignee_id behave exactly as before.
DROP FUNCTION public.add_idea_milestone(uuid, text, text, text, date);
CREATE OR REPLACE FUNCTION public.add_idea_milestone(_idea_id uuid, _kind text, _title text, _description text DEFAULT NULL, _due_date date DEFAULT NULL, _assignee_id uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  _t text := regexp_replace(btrim(COALESCE(_title, '')), '\s+', ' ', 'g');
  _d text := NULLIF(btrim(COALESCE(_description, '')), '');
  _id uuid;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.ideas WHERE id = _idea_id AND user_id = _uid) THEN
    RAISE EXCEPTION 'Only the founder can add milestones to this idea' USING ERRCODE = 'PB001';
  END IF;
  IF _kind IS NULL OR _kind NOT IN ('milestone', 'task') THEN RAISE EXCEPTION 'Choose a milestone or a task' USING ERRCODE = 'PB099'; END IF;
  IF char_length(_t) < 3 OR char_length(_t) > 120 THEN RAISE EXCEPTION 'Give it a title of 3 to 120 characters' USING ERRCODE = 'PB099'; END IF;
  IF _d IS NOT NULL AND char_length(_d) > 2000 THEN RAISE EXCEPTION 'The description can have at most 2000 characters' USING ERRCODE = 'PB099'; END IF;
  IF _due_date IS NOT NULL AND (_due_date < DATE '2000-01-01' OR _due_date > current_date + 3650) THEN
    RAISE EXCEPTION 'Choose a realistic due date' USING ERRCODE = 'PB099';
  END IF;
  IF _assignee_id IS NOT NULL AND NOT public.is_startup_member(_idea_id, _assignee_id) THEN
    RAISE EXCEPTION 'Work can only be assigned to the founder or someone with a signed agreement on this idea' USING ERRCODE = 'PB099';
  END IF;
  IF (SELECT count(*) FROM public.idea_milestones WHERE idea_id = _idea_id) >= 200 THEN
    RAISE EXCEPTION 'This idea already has 200 milestones and tasks' USING ERRCODE = 'PB099';
  END IF;
  INSERT INTO public.idea_milestones (idea_id, kind, title, description, due_date, created_by, assignee_id, assigned_at)
  VALUES (_idea_id, _kind, _t, _d, _due_date, _uid, _assignee_id, CASE WHEN _assignee_id IS NOT NULL THEN now() END) RETURNING id INTO _id;
  PERFORM public.notify_milestone_assignee(_idea_id, _kind, _t, _assignee_id);
  RETURN _id;
END; $$;

-- The founder assigns an open item to someone on the team, or to nobody (NULL).
CREATE OR REPLACE FUNCTION public.assign_idea_milestone(_milestone_id uuid, _assignee_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  m public.idea_milestones%ROWTYPE;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT m2.* INTO m FROM public.idea_milestones m2 JOIN public.ideas i ON i.id = m2.idea_id
   WHERE m2.id = _milestone_id AND i.user_id = _uid FOR UPDATE OF m2;
  IF NOT FOUND THEN RAISE EXCEPTION 'Milestone not found' USING ERRCODE = 'PB001'; END IF;
  IF m.status <> 'planned' THEN RAISE EXCEPTION 'This milestone is already closed' USING ERRCODE = 'PB010'; END IF;
  IF _assignee_id IS NOT NULL AND NOT public.is_startup_member(m.idea_id, _assignee_id) THEN
    RAISE EXCEPTION 'Work can only be assigned to the founder or someone with a signed agreement on this idea' USING ERRCODE = 'PB099';
  END IF;
  IF m.assignee_id IS NOT DISTINCT FROM _assignee_id THEN RETURN; END IF;
  UPDATE public.idea_milestones SET assignee_id = _assignee_id, assigned_at = CASE WHEN _assignee_id IS NOT NULL THEN now() END WHERE id = m.id;
  PERFORM public.notify_milestone_assignee(m.idea_id, m.kind, m.title, _assignee_id);
END; $$;

-- The founder, or the person it is assigned to, records that work on an open item has started.
CREATE OR REPLACE FUNCTION public.start_idea_milestone(_milestone_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  m public.idea_milestones%ROWTYPE;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT m2.* INTO m FROM public.idea_milestones m2 JOIN public.ideas i ON i.id = m2.idea_id
   WHERE m2.id = _milestone_id AND (i.user_id = _uid OR (m2.assignee_id = _uid AND public.is_startup_member(m2.idea_id, _uid)))
   FOR UPDATE OF m2;
  IF NOT FOUND THEN RAISE EXCEPTION 'Milestone not found' USING ERRCODE = 'PB001'; END IF;
  IF m.status <> 'planned' THEN RAISE EXCEPTION 'This milestone is already closed' USING ERRCODE = 'PB010'; END IF;
  IF m.started_at IS NOT NULL THEN RETURN; END IF;
  UPDATE public.idea_milestones SET started_at = now(), started_by = _uid WHERE id = m.id;
END; $$;

-- 3. The startups the caller can open on the dashboard: ideas they founded, and ideas they have a fully signed
--    agreement on (with their participation types there). Archived and rejected ideas are left out.
CREATE OR REPLACE FUNCTION public.list_my_startups()
RETURNS TABLE (idea_id uuid, title text, status text, company_name text, is_founder boolean, roles text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT i.id, i.title, i.status::text,
         (SELECT NULLIF(btrim(p.company_name), '') FROM public.idea_presenters p WHERE p.idea_id = i.id AND i.presenter_type = 'company'),
         i.user_id = auth.uid(),
         COALESCE((SELECT array_agg(DISTINCT a.participation_type::text) FROM public.agreements a
                    WHERE a.idea_id = i.id AND a.investor_id = auth.uid() AND a.status = 'executed'), ARRAY[]::text[])
    FROM public.ideas i
   WHERE auth.uid() IS NOT NULL
     AND i.status NOT IN ('archived', 'rejected')
     AND (i.user_id = auth.uid()
          OR EXISTS (SELECT 1 FROM public.agreements a WHERE a.idea_id = i.id AND a.investor_id = auth.uid() AND a.status = 'executed'))
   ORDER BY (i.user_id = auth.uid()) DESC, i.title
$$;

-- 4. The calculated figures of one startup, as the caller may see them. Months are calendar months in UTC, the
--    newest last; months with nothing in them are left out (the app fills them with zeros).
CREATE OR REPLACE FUNCTION public.get_startup_performance(_idea_id uuid, _months integer DEFAULT 12)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  _level text;
  i public.ideas%ROWTYPE;
  _since timestamp;                       -- the first moment of the first month shown, in UTC
  _types jsonb;
  _team jsonb;
  _funding jsonb := NULL;
  _interest jsonb := NULL;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  _level := public.startup_access_level(_idea_id);
  IF _level IS NULL THEN
    RAISE EXCEPTION 'Only the founder and people with a signed agreement on this startup can see its performance' USING ERRCODE = 'PB001';
  END IF;
  SELECT * INTO i FROM public.ideas WHERE id = _idea_id;
  _months := LEAST(GREATEST(COALESCE(_months, 12), 1), 36);
  _since := date_trunc('month', now() AT TIME ZONE 'utc') - make_interval(months => _months - 1);

  SELECT COALESCE(jsonb_agg(DISTINCT a.participation_type), '[]'::jsonb) INTO _types
    FROM public.agreements a WHERE a.idea_id = _idea_id AND a.investor_id = _uid AND a.status = 'executed';

  -- The team: how many people take part, by type, and when they joined (their agreement was fully signed).
  SELECT jsonb_build_object(
      'members', (SELECT count(DISTINCT a.investor_id) FROM public.agreements a WHERE a.idea_id = _idea_id AND a.status = 'executed'),
      'by_type', COALESCE((SELECT jsonb_object_agg(t.type, t.n) FROM (
          SELECT a.participation_type::text AS type, count(DISTINCT a.investor_id) AS n
            FROM public.agreements a WHERE a.idea_id = _idea_id AND a.status = 'executed' GROUP BY 1) t), '{}'::jsonb),
      'joined_by_month', COALESCE((SELECT jsonb_agg(jsonb_build_object('month', t.month, 'count', t.n) ORDER BY t.month) FROM (
          SELECT to_char(date_trunc('month', a.executed_at AT TIME ZONE 'utc'), 'YYYY-MM') AS month, count(*) AS n
            FROM public.agreements a
           WHERE a.idea_id = _idea_id AND a.status = 'executed' AND (a.executed_at AT TIME ZONE 'utc') >= _since GROUP BY 1) t), '[]'::jsonb))
    INTO _team;

  -- Money: for the founder, co-founders, equity holders and investors.
  IF _level IN ('founder', 'co_founder', 'stakeholder') THEN
    SELECT jsonb_build_object(
        'funding_target', i.funding_target,
        'funding_raised', i.funding_raised,
        'committed_total', COALESCE((SELECT sum(a.amount) FROM public.agreements a WHERE a.idea_id = _idea_id AND a.status = 'executed' AND a.amount IS NOT NULL), 0),
        'committed_count', (SELECT count(*) FROM public.agreements a WHERE a.idea_id = _idea_id AND a.status = 'executed' AND a.amount IS NOT NULL),
        'committed_by_month', COALESCE((SELECT jsonb_agg(jsonb_build_object('month', t.month, 'amount', t.amount, 'count', t.n) ORDER BY t.month) FROM (
            SELECT to_char(date_trunc('month', a.executed_at AT TIME ZONE 'utc'), 'YYYY-MM') AS month, sum(a.amount) AS amount, count(*) AS n
              FROM public.agreements a
             WHERE a.idea_id = _idea_id AND a.status = 'executed' AND a.amount IS NOT NULL AND (a.executed_at AT TIME ZONE 'utc') >= _since
             GROUP BY 1) t), '[]'::jsonb))
      INTO _funding;
  END IF;

  -- Interest in the pitch: for the founder and co-founders.
  IF _level IN ('founder', 'co_founder') THEN
    SELECT jsonb_build_object(
        'views', i.views_count,
        'saves', (SELECT count(*) FROM public.favorites f WHERE f.idea_id = _idea_id),
        'proposals', (SELECT count(*) FROM public.proposals p WHERE p.idea_id = _idea_id),
        'views_by_month', COALESCE((SELECT jsonb_agg(jsonb_build_object('month', t.month, 'count', t.n) ORDER BY t.month) FROM (
            SELECT to_char(date_trunc('month', v.viewed_on::timestamp), 'YYYY-MM') AS month, count(*) AS n
              FROM public.idea_views v WHERE v.idea_id = _idea_id AND v.viewed_on >= _since::date GROUP BY 1) t), '[]'::jsonb),
        'proposals_by_month', COALESCE((SELECT jsonb_agg(jsonb_build_object('month', t.month, 'count', t.n) ORDER BY t.month) FROM (
            SELECT to_char(date_trunc('month', p.created_at AT TIME ZONE 'utc'), 'YYYY-MM') AS month, count(*) AS n
              FROM public.proposals p WHERE p.idea_id = _idea_id AND (p.created_at AT TIME ZONE 'utc') >= _since GROUP BY 1) t), '[]'::jsonb))
      INTO _interest;
  END IF;

  RETURN jsonb_build_object(
    'idea', jsonb_build_object('id', i.id, 'title', i.title, 'status', i.status, 'stage', i.stage, 'created_at', i.created_at),
    'viewer', jsonb_build_object('level', _level, 'is_founder', _level = 'founder', 'participation_types', _types),
    'months', _months,
    'generated_at', now(),
    'team', _team,
    'funding', _funding,
    'interest', _interest);
END; $$;

-- 5. Who may call what. Helpers and triggers are internal, except the two the read policies use (they only ever
--    answer for the caller).
REVOKE EXECUTE ON FUNCTION public.is_startup_member(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.notify_milestone_assignee(uuid, text, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.prepare_startup_kpi() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.prepare_startup_kpi_value() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_idea_milestone() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.startup_access_level(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_idea_founder(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.can_view_startup_kpi(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.add_idea_milestone(uuid, text, text, text, date, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.assign_idea_milestone(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.start_idea_milestone(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.list_my_startups() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_startup_performance(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.startup_access_level(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_idea_founder(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_startup_kpi(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.add_idea_milestone(uuid, text, text, text, date, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.assign_idea_milestone(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.start_idea_milestone(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_my_startups() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_startup_performance(uuid, integer) TO authenticated;
