-- Idea ownership and contribution history.
--
-- A transparent record of each idea: who created it, how it changed, what each participant contributed and what
-- they agreed. Being the original creator and owning equity are different things, and this migration keeps them apart:
--   * the original creator is recorded once, when the idea is submitted, and that record can never change;
--   * equity, ownership and intellectual property come ONLY from fully signed agreements (unchanged);
--   * contributions are evidence of who did what. Recording or acknowledging one gives no ownership, equity or rights,
--     and nothing in this migration changes an agreement, an idea's owner or its funding.
--
-- What is reused, not duplicated:
--   * pitch_versions: the hashed, append-only history of every real change (public fields, detailed pitch, document
--     fingerprints). It gains an optional change note and an "important change in direction" flag, set once.
--   * agreements (all four participation types): the agreed role, responsibilities, equity and IP terms. They gain one
--     optional term, contribution_terms, shown in the document only when filled in.
--   * notifications, has_pitch_access() (the NDA rule for confidential pitch text).
-- What is new: idea_origin_records, idea_milestones (milestones and tasks) and idea_contributions.
--
-- Who sees the history: the idea's founder, and anyone whose agreement on the idea is fully signed (an active
-- participant). The original creator always sees their own origin record. Confidential pitch text and document names
-- inside the history are shown only to people who may read the detailed pitch today (the founder, or an investor whose
-- access was approved and who accepted the NDA).
--
-- Record integrity: signed-in users can only read these tables; every write goes through the functions below. Guard
-- triggers stop anyone acting through the app (even these functions) from editing or deleting history. Database
-- administrators running SQL directly (seeds, repairs) are not blocked, as with every other table.
--
-- Error codes: PB001 not found / no access, PB010 history cannot be changed, PB014 the idea cannot be deleted,
-- PB099 bad input. This is a record-keeping feature for a student project, not legal advice.

-- 0. Helpers.
-- True when the current statement comes from the app's API as a visitor or a signed-in user (not a database admin).
CREATE OR REPLACE FUNCTION public.is_api_request()
RETURNS boolean LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') IN ('anon', 'authenticated')
$$;

-- Who may see an idea's history: its founder, or someone whose agreement on it is fully signed. Always answers for the
-- caller, so it cannot be used to find out who takes part in other people's ideas.
CREATE OR REPLACE FUNCTION public.can_view_idea_history(_idea_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.ideas i WHERE i.id = _idea_id AND i.user_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.agreements a WHERE a.idea_id = _idea_id AND a.investor_id = auth.uid() AND a.status = 'executed'))
$$;

-- A pitch snapshot as a given viewer may see it: in full, or only the public part plus whether there was more.
CREATE OR REPLACE FUNCTION public.history_snapshot(_snap jsonb, _full boolean)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE WHEN _full THEN _snap ELSE jsonb_build_object(
    'public', _snap -> 'public',
    'has_details', jsonb_typeof(_snap -> 'details') = 'object',
    'document_count', CASE WHEN jsonb_typeof(_snap -> 'documents') = 'array' THEN jsonb_array_length(_snap -> 'documents') ELSE 0 END,
    'restricted', true) END
$$;

-- 1. The original creator record: one per idea, made automatically from the idea's first version. Whatever the creator
--    saves during the first 60 minutes (for example the detailed pitch, saved straight after the idea) completes it;
--    after that it is frozen for good.
CREATE TABLE public.idea_origin_records (
  idea_id uuid PRIMARY KEY REFERENCES public.ideas(id) ON DELETE CASCADE,
  creator_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  creator_name text,                      -- the creator's name when the idea was submitted
  snapshot jsonb NOT NULL,                -- same shape as pitch_versions.snapshot
  content_hash text NOT NULL,
  pitch_version integer NOT NULL,         -- the version of the pitch this record matches
  submitted_at timestamptz NOT NULL,      -- when the idea was first submitted
  recorded_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL DEFAULT 'submission',
  CONSTRAINT idea_origin_source CHECK (source IN ('submission', 'backfill')),
  CONSTRAINT idea_origin_hash CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT idea_origin_version CHECK (pitch_version >= 1)
);
ALTER TABLE public.idea_origin_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY "creator, founder and participants read the origin record" ON public.idea_origin_records FOR SELECT TO authenticated
USING (creator_id = auth.uid() OR public.can_view_idea_history(idea_id));

CREATE OR REPLACE FUNCTION public.guard_idea_origin()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NOT public.is_api_request() THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() > 1 THEN RETURN OLD; END IF;   -- the idea itself is being deleted
    RAISE EXCEPTION 'The record of who created an idea cannot be deleted' USING ERRCODE = 'PB010';
  END IF;
  -- During the first 60 minutes the snapshot follows what the creator saves; nothing else about the record moves.
  IF pg_trigger_depth() > 1 AND OLD.source = 'submission' AND now() < OLD.submitted_at + interval '60 minutes'
     AND NEW.pitch_version > OLD.pitch_version
     AND (to_jsonb(NEW) - ARRAY['snapshot', 'content_hash', 'pitch_version', 'recorded_at'])
       = (to_jsonb(OLD) - ARRAY['snapshot', 'content_hash', 'pitch_version', 'recorded_at']) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'The record of who created an idea cannot be changed' USING ERRCODE = 'PB010';
END; $$;
CREATE TRIGGER idea_origin_guard BEFORE UPDATE OR DELETE ON public.idea_origin_records
FOR EACH ROW EXECUTE FUNCTION public.guard_idea_origin();

-- Every idea needs at least one version to start from (all ideas have one already; this is only a safety net).
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT i.id, i.created_at FROM public.ideas i WHERE NOT EXISTS (SELECT 1 FROM public.pitch_versions v WHERE v.idea_id = i.id) LOOP
    PERFORM public.record_pitch_version(r.id, r.created_at);
  END LOOP;
END $$;

-- Ideas that already exist get an origin record from their earliest saved version, marked as recorded later.
INSERT INTO public.idea_origin_records (idea_id, creator_id, creator_name, snapshot, content_hash, pitch_version, submitted_at, recorded_at, source)
SELECT i.id, i.user_id, NULLIF(btrim(p.full_name), ''), v.snapshot, v.content_hash, v.version, i.created_at, now(), 'backfill'
FROM public.ideas i
LEFT JOIN public.profiles p ON p.id = i.user_id
JOIN LATERAL (SELECT pv.* FROM public.pitch_versions pv WHERE pv.idea_id = i.id ORDER BY pv.version LIMIT 1) v ON true
ON CONFLICT (idea_id) DO NOTHING;

-- A new version starts the origin record (version 1 of a new idea) or, within the first hour, completes it.
CREATE OR REPLACE FUNCTION public.trg_idea_origin()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o public.idea_origin_records%ROWTYPE;
BEGIN
  SELECT * INTO o FROM public.idea_origin_records WHERE idea_id = NEW.idea_id FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.idea_origin_records (idea_id, creator_id, creator_name, snapshot, content_hash, pitch_version, submitted_at, source)
    SELECT i.id, i.user_id, (SELECT NULLIF(btrim(p.full_name), '') FROM public.profiles p WHERE p.id = i.user_id),
           NEW.snapshot, NEW.content_hash, NEW.version, i.created_at, CASE WHEN NEW.version = 1 THEN 'submission' ELSE 'backfill' END
    FROM public.ideas i WHERE i.id = NEW.idea_id;
  ELSIF o.source = 'submission' AND now() < o.submitted_at + interval '60 minutes'
        AND NEW.version > o.pitch_version AND (NEW.created_by IS NULL OR NEW.created_by = o.creator_id) THEN
    UPDATE public.idea_origin_records
       SET snapshot = NEW.snapshot, content_hash = NEW.content_hash, pitch_version = NEW.version, recorded_at = now()
     WHERE idea_id = o.idea_id;
  END IF;
  RETURN NULL;
END; $$;
CREATE TRIGGER pitch_versions_origin AFTER INSERT ON public.pitch_versions
FOR EACH ROW EXECUTE FUNCTION public.trg_idea_origin();

-- 2. Version history: an optional note and an "important change in direction" flag, which the founder sets once on a
--    version they have just saved. Nothing else about a version can change, and versions cannot be deleted.
ALTER TABLE public.pitch_versions
  ADD COLUMN change_note text,
  ADD COLUMN is_major boolean NOT NULL DEFAULT false,
  ADD COLUMN noted_at timestamptz,
  ADD CONSTRAINT pitch_versions_note_length CHECK (change_note IS NULL OR char_length(change_note) BETWEEN 3 AND 500),
  ADD CONSTRAINT pitch_versions_noted CHECK ((change_note IS NULL) = (noted_at IS NULL)),
  ADD CONSTRAINT pitch_versions_major_has_note CHECK (NOT is_major OR change_note IS NOT NULL);

CREATE OR REPLACE FUNCTION public.guard_pitch_versions()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE _note constant text[] := ARRAY['change_note', 'is_major', 'noted_at'];
BEGIN
  IF NOT public.is_api_request() THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() > 1 THEN RETURN OLD; END IF;   -- the idea itself is being deleted
    RAISE EXCEPTION 'Versions of a pitch cannot be deleted' USING ERRCODE = 'PB010';
  END IF;
  IF OLD.noted_at IS NULL AND NEW.noted_at IS NOT NULL AND (to_jsonb(NEW) - _note) = (to_jsonb(OLD) - _note) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'A saved version of a pitch cannot be changed' USING ERRCODE = 'PB010';
END; $$;
CREATE TRIGGER pitch_versions_guard BEFORE UPDATE OR DELETE ON public.pitch_versions
FOR EACH ROW EXECUTE FUNCTION public.guard_pitch_versions();

-- 3. Milestones and tasks. The founder adds them and closes them (completed or cancelled); closing records who and
--    when. They are never edited or deleted.
CREATE TABLE public.idea_milestones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idea_id uuid NOT NULL REFERENCES public.ideas(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'milestone',
  title text NOT NULL,
  description text,
  due_date date,
  status text NOT NULL DEFAULT 'planned',
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  closed_at timestamptz,
  closing_note text,
  CONSTRAINT idea_milestones_kind CHECK (kind IN ('milestone', 'task')),
  CONSTRAINT idea_milestones_status CHECK (status IN ('planned', 'completed', 'cancelled')),
  CONSTRAINT idea_milestones_title CHECK (char_length(btrim(title)) BETWEEN 3 AND 120),
  CONSTRAINT idea_milestones_description CHECK (description IS NULL OR char_length(description) <= 2000),
  CONSTRAINT idea_milestones_note CHECK (closing_note IS NULL OR char_length(closing_note) <= 1000),
  CONSTRAINT idea_milestones_closed CHECK ((status = 'planned') = (closed_at IS NULL))
);
CREATE INDEX idx_idea_milestones_idea ON public.idea_milestones (idea_id, created_at);
ALTER TABLE public.idea_milestones ENABLE ROW LEVEL SECURITY;
CREATE POLICY "founder and participants read milestones" ON public.idea_milestones FOR SELECT TO authenticated
USING (public.can_view_idea_history(idea_id));

CREATE OR REPLACE FUNCTION public.guard_idea_milestone()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  _close constant text[] := ARRAY['status', 'closed_by', 'closed_at', 'closing_note'];
  _links constant text[] := ARRAY['created_by', 'closed_by'];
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
  RAISE EXCEPTION 'A closed milestone cannot be changed, and an open one can only be completed or cancelled' USING ERRCODE = 'PB010';
END; $$;
CREATE TRIGGER idea_milestones_guard BEFORE UPDATE OR DELETE ON public.idea_milestones
FOR EACH ROW EXECUTE FUNCTION public.guard_idea_milestone();

-- 4. Contributions. A participant's contribution waits for the founder to acknowledge or decline it; the founder's own
--    are recorded directly. The content never changes; a pending one can be withdrawn by its contributor (the row stays).
--    Acknowledging a contribution confirms the work was done. It gives no ownership, equity or other rights.
CREATE TYPE public.contribution_category AS ENUM (
  'business_strategy', 'product_development', 'technical', 'marketing', 'research_planning', 'task_milestone', 'other');

CREATE TABLE public.idea_contributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idea_id uuid NOT NULL REFERENCES public.ideas(id) ON DELETE CASCADE,
  contributor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  contributor_name text,                  -- the name when it was recorded
  contributor_role text NOT NULL,         -- 'founder', or the participation type of their signed agreement
  agreement_id uuid REFERENCES public.agreements(id) ON DELETE SET NULL,
  category public.contribution_category NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  contributed_on date NOT NULL DEFAULT current_date,
  pitch_version integer,
  milestone_id uuid REFERENCES public.idea_milestones(id),
  status text NOT NULL,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_note text,
  withdrawn_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT idea_contributions_role CHECK (contributor_role IN ('founder', 'co_founder', 'equity_holder', 'investor', 'contractor')),
  CONSTRAINT idea_contributions_status CHECK (status IN ('pending', 'acknowledged', 'declined', 'withdrawn', 'recorded')),
  CONSTRAINT idea_contributions_title CHECK (char_length(btrim(title)) BETWEEN 3 AND 120),
  CONSTRAINT idea_contributions_description CHECK (char_length(btrim(description)) BETWEEN 10 AND 4000),
  CONSTRAINT idea_contributions_review_note CHECK (review_note IS NULL OR char_length(review_note) <= 1000),
  CONSTRAINT idea_contributions_reviewed CHECK ((status IN ('acknowledged', 'declined')) = (reviewed_at IS NOT NULL)),
  CONSTRAINT idea_contributions_withdrawn CHECK ((status = 'withdrawn') = (withdrawn_at IS NOT NULL)),
  CONSTRAINT idea_contributions_version FOREIGN KEY (idea_id, pitch_version) REFERENCES public.pitch_versions (idea_id, version)
);
CREATE INDEX idx_idea_contributions_idea ON public.idea_contributions (idea_id, created_at DESC);
CREATE INDEX idx_idea_contributions_contributor ON public.idea_contributions (contributor_id, created_at DESC);
ALTER TABLE public.idea_contributions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "founder and participants read contributions" ON public.idea_contributions FOR SELECT TO authenticated
USING (public.can_view_idea_history(idea_id));

CREATE OR REPLACE FUNCTION public.guard_idea_contribution()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  _review constant text[] := ARRAY['status', 'reviewed_by', 'reviewed_at', 'review_note', 'withdrawn_at'];
  _links constant text[] := ARRAY['contributor_id', 'agreement_id', 'reviewed_by'];
BEGIN
  IF NOT public.is_api_request() THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'A recorded contribution cannot be deleted. Its contributor can withdraw it while it waits for review' USING ERRCODE = 'PB010';
  END IF;
  IF pg_trigger_depth() > 1 AND (to_jsonb(NEW) - _links) = (to_jsonb(OLD) - _links) THEN RETURN NEW; END IF;  -- an account or agreement was removed
  IF OLD.status = 'pending' AND NEW.status IN ('acknowledged', 'declined', 'withdrawn') AND (to_jsonb(NEW) - _review) = (to_jsonb(OLD) - _review) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'A recorded contribution cannot be changed' USING ERRCODE = 'PB010';
END; $$;
CREATE TRIGGER idea_contributions_guard BEFORE UPDATE OR DELETE ON public.idea_contributions
FOR EACH ROW EXECUTE FUNCTION public.guard_idea_contribution();

-- 5. Read-only through the API. The origin snapshot can hold confidential pitch text, so it is read only through
--    get_idea_history(), which applies the NDA rule; the other origin columns can be read directly.
REVOKE ALL ON public.idea_origin_records, public.idea_milestones, public.idea_contributions FROM anon, authenticated;
GRANT SELECT (idea_id, creator_id, creator_name, content_hash, pitch_version, submitted_at, recorded_at, source)
  ON public.idea_origin_records TO authenticated;
GRANT SELECT ON public.idea_milestones, public.idea_contributions TO authenticated;

-- 6. An idea with a fully signed agreement, or with contributions from other people, can no longer be deleted from the
--    app (deleting it would also delete those records). It can be archived instead. Removing an account still works.
CREATE OR REPLACE FUNCTION public.guard_idea_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_api_request() THEN RETURN OLD; END IF;
  IF EXISTS (SELECT 1 FROM public.agreements a WHERE a.idea_id = OLD.id AND a.status = 'executed')
     OR EXISTS (SELECT 1 FROM public.idea_contributions c WHERE c.idea_id = OLD.id AND c.contributor_id IS DISTINCT FROM OLD.user_id AND c.status <> 'withdrawn') THEN
    RAISE EXCEPTION 'This idea has signed agreements or contributions from other people, so it cannot be deleted. Archive it instead to keep the record' USING ERRCODE = 'PB014';
  END IF;
  RETURN OLD;
END; $$;
CREATE TRIGGER ideas_delete_guard BEFORE DELETE ON public.ideas
FOR EACH ROW EXECUTE FUNCTION public.guard_idea_delete();

-- 7. The founder describes a change they have just saved (the newest version, made by them in the last 30 minutes and
--    after _after_version when given). Returns the version noted, or NULL when there is no fresh change to describe.
CREATE OR REPLACE FUNCTION public.note_pitch_change(_idea_id uuid, _note text, _major boolean DEFAULT false, _after_version integer DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  _text text := regexp_replace(btrim(COALESCE(_note, '')), '[ \t]+', ' ', 'g');
  v public.pitch_versions%ROWTYPE;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.ideas WHERE id = _idea_id AND user_id = _uid) THEN
    RAISE EXCEPTION 'Only the founder can describe changes to this idea' USING ERRCODE = 'PB001';
  END IF;
  IF char_length(_text) < 3 OR char_length(_text) > 500 THEN
    RAISE EXCEPTION 'Describe the change in 3 to 500 characters' USING ERRCODE = 'PB099';
  END IF;

  SELECT * INTO v FROM public.pitch_versions WHERE idea_id = _idea_id ORDER BY version DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND OR v.created_by IS DISTINCT FROM _uid OR v.created_at < now() - interval '30 minutes'
     OR v.noted_at IS NOT NULL OR (_after_version IS NOT NULL AND v.version <= _after_version) THEN
    RETURN NULL;
  END IF;
  UPDATE public.pitch_versions SET change_note = _text, is_major = COALESCE(_major, false), noted_at = now() WHERE id = v.id;
  RETURN v.version;
END; $$;

-- 8. Milestones: the founder adds and closes them. Completing one tells the active participants.
CREATE OR REPLACE FUNCTION public.add_idea_milestone(_idea_id uuid, _kind text, _title text, _description text DEFAULT NULL, _due_date date DEFAULT NULL)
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
  IF (SELECT count(*) FROM public.idea_milestones WHERE idea_id = _idea_id) >= 200 THEN
    RAISE EXCEPTION 'This idea already has 200 milestones and tasks' USING ERRCODE = 'PB099';
  END IF;
  INSERT INTO public.idea_milestones (idea_id, kind, title, description, due_date, created_by)
  VALUES (_idea_id, _kind, _t, _d, _due_date, _uid) RETURNING id INTO _id;
  RETURN _id;
END; $$;

CREATE OR REPLACE FUNCTION public.close_idea_milestone(_milestone_id uuid, _outcome text, _note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  m public.idea_milestones%ROWTYPE;
  _n text := NULLIF(btrim(COALESCE(_note, '')), '');
  _idea text;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT m2.* INTO m FROM public.idea_milestones m2 JOIN public.ideas i ON i.id = m2.idea_id
   WHERE m2.id = _milestone_id AND i.user_id = _uid FOR UPDATE OF m2;
  IF NOT FOUND THEN RAISE EXCEPTION 'Milestone not found' USING ERRCODE = 'PB001'; END IF;
  IF m.status <> 'planned' THEN RAISE EXCEPTION 'This milestone is already closed' USING ERRCODE = 'PB010'; END IF;
  IF _outcome IS NULL OR _outcome NOT IN ('completed', 'cancelled') THEN RAISE EXCEPTION 'Choose completed or cancelled' USING ERRCODE = 'PB099'; END IF;
  IF _n IS NOT NULL AND char_length(_n) > 1000 THEN RAISE EXCEPTION 'The note can have at most 1000 characters' USING ERRCODE = 'PB099'; END IF;

  UPDATE public.idea_milestones SET status = _outcome, closed_by = _uid, closed_at = now(), closing_note = _n WHERE id = m.id;

  IF _outcome = 'completed' THEN
    SELECT title INTO _idea FROM public.ideas WHERE id = m.idea_id;
    INSERT INTO public.notifications (user_id, title, body, link, type)
    SELECT DISTINCT a.investor_id, (CASE m.kind WHEN 'task' THEN 'Task' ELSE 'Milestone' END) || ' completed on ' || COALESCE(_idea, 'an idea'),
           '"' || m.title || '" was marked as completed.', '/app/ideas/' || m.idea_id::text || '/history', 'contribution'
      FROM public.agreements a WHERE a.idea_id = m.idea_id AND a.status = 'executed' AND a.investor_id <> _uid;
  END IF;
END; $$;

-- 9. Recording a contribution: by the founder or an active participant, about their own work.
CREATE OR REPLACE FUNCTION public.record_contribution(
  _idea_id uuid, _category text, _title text, _description text,
  _contributed_on date DEFAULT NULL, _pitch_version integer DEFAULT NULL, _milestone_id uuid DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  i public.ideas%ROWTYPE;
  a public.agreements%ROWTYPE;
  _role text;
  _status text;
  _t text := regexp_replace(btrim(COALESCE(_title, '')), '\s+', ' ', 'g');
  _d text := btrim(COALESCE(_description, ''));
  _on date := COALESCE(_contributed_on, current_date);
  _name text;
  _id uuid;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO i FROM public.ideas WHERE id = _idea_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Idea not found' USING ERRCODE = 'PB001'; END IF;

  IF i.user_id = _uid THEN
    _role := 'founder'; _status := 'recorded';
  ELSE
    SELECT * INTO a FROM public.agreements
     WHERE idea_id = _idea_id AND investor_id = _uid AND status = 'executed' ORDER BY executed_at DESC LIMIT 1;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Only the founder and people with a signed agreement on this idea can record contributions' USING ERRCODE = 'PB001';
    END IF;
    _role := a.participation_type::text; _status := 'pending';
  END IF;

  IF _category IS NULL OR NOT (_category = ANY (enum_range(NULL::public.contribution_category)::text[])) THEN
    RAISE EXCEPTION 'Choose a category for the contribution' USING ERRCODE = 'PB099';
  END IF;
  IF char_length(_t) < 3 OR char_length(_t) > 120 THEN RAISE EXCEPTION 'Give the contribution a title of 3 to 120 characters' USING ERRCODE = 'PB099'; END IF;
  IF char_length(_d) < 10 THEN RAISE EXCEPTION 'Describe the contribution in at least 10 characters' USING ERRCODE = 'PB099'; END IF;
  IF char_length(_d) > 4000 THEN RAISE EXCEPTION 'The description can have at most 4000 characters' USING ERRCODE = 'PB099'; END IF;
  IF _on > current_date + 1 THEN RAISE EXCEPTION 'The date of the contribution cannot be in the future' USING ERRCODE = 'PB099'; END IF;
  IF _on < DATE '2000-01-01' THEN RAISE EXCEPTION 'Choose a realistic date for the contribution' USING ERRCODE = 'PB099'; END IF;
  IF _pitch_version IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.pitch_versions WHERE idea_id = _idea_id AND version = _pitch_version) THEN
    RAISE EXCEPTION 'That version of the idea does not exist' USING ERRCODE = 'PB099';
  END IF;
  IF _milestone_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.idea_milestones WHERE id = _milestone_id AND idea_id = _idea_id) THEN
    RAISE EXCEPTION 'That milestone does not belong to this idea' USING ERRCODE = 'PB099';
  END IF;
  IF (SELECT count(*) FROM public.idea_contributions WHERE idea_id = _idea_id AND contributor_id = _uid AND created_at > now() - interval '1 day') >= 20 THEN
    RAISE EXCEPTION 'You have recorded 20 contributions to this idea in the last day. Try again later' USING ERRCODE = 'PB099';
  END IF;

  SELECT NULLIF(btrim(full_name), '') INTO _name FROM public.profiles WHERE id = _uid;
  INSERT INTO public.idea_contributions (idea_id, contributor_id, contributor_name, contributor_role, agreement_id, category, title, description,
                                         contributed_on, pitch_version, milestone_id, status)
  VALUES (_idea_id, _uid, _name, _role, a.id, _category::public.contribution_category, _t, _d, _on, _pitch_version, _milestone_id, _status)
  RETURNING id INTO _id;

  IF _status = 'pending' THEN
    INSERT INTO public.notifications (user_id, title, body, link, type)
    VALUES (i.user_id, 'Contribution to review on ' || i.title,
            COALESCE(_name, 'A participant') || ' recorded a contribution: "' || _t || '". Acknowledge it or decline it.',
            '/app/ideas/' || i.id::text || '/history', 'contribution');
  END IF;
  RETURN _id;
END; $$;

-- 10. The founder acknowledges (confirms the work was done) or declines (with a reason) a participant's contribution.
CREATE OR REPLACE FUNCTION public.review_contribution(_contribution_id uuid, _decision text, _note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  c public.idea_contributions%ROWTYPE;
  _n text := NULLIF(btrim(COALESCE(_note, '')), '');
  _idea text;
  _founder text;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT c2.* INTO c FROM public.idea_contributions c2 JOIN public.ideas i ON i.id = c2.idea_id
   WHERE c2.id = _contribution_id AND i.user_id = _uid FOR UPDATE OF c2;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contribution not found' USING ERRCODE = 'PB001'; END IF;
  IF c.status <> 'pending' THEN RAISE EXCEPTION 'This contribution has already been reviewed or withdrawn' USING ERRCODE = 'PB010'; END IF;
  IF _decision IS NULL OR _decision NOT IN ('acknowledge', 'decline') THEN RAISE EXCEPTION 'Choose to acknowledge or decline the contribution' USING ERRCODE = 'PB099'; END IF;
  IF _n IS NOT NULL AND char_length(_n) > 1000 THEN RAISE EXCEPTION 'The note can have at most 1000 characters' USING ERRCODE = 'PB099'; END IF;
  IF _decision = 'decline' AND char_length(COALESCE(_n, '')) < 3 THEN RAISE EXCEPTION 'Say why you are declining the contribution' USING ERRCODE = 'PB099'; END IF;

  UPDATE public.idea_contributions
     SET status = CASE _decision WHEN 'acknowledge' THEN 'acknowledged' ELSE 'declined' END,
         reviewed_by = _uid, reviewed_at = now(), review_note = _n
   WHERE id = c.id;

  IF c.contributor_id IS NOT NULL THEN
    SELECT title INTO _idea FROM public.ideas WHERE id = c.idea_id;
    SELECT COALESCE(NULLIF(btrim(full_name), ''), 'The founder') INTO _founder FROM public.profiles WHERE id = _uid;
    INSERT INTO public.notifications (user_id, title, body, link, type)
    VALUES (c.contributor_id,
            CASE _decision WHEN 'acknowledge' THEN 'Contribution acknowledged' ELSE 'Contribution declined' END,
            COALESCE(_founder, 'The founder') || CASE _decision WHEN 'acknowledge' THEN ' acknowledged' ELSE ' declined' END ||
            ' your contribution "' || c.title || '" to ' || COALESCE(_idea, 'the idea') || COALESCE(': "' || _n || '"', '.'),
            '/app/ideas/' || c.idea_id::text || '/history', 'contribution');
  END IF;
END; $$;

-- 11. The contributor withdraws a contribution that is still waiting for review. The row stays in the history.
CREATE OR REPLACE FUNCTION public.withdraw_contribution(_contribution_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  c public.idea_contributions%ROWTYPE;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO c FROM public.idea_contributions WHERE id = _contribution_id AND contributor_id = _uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contribution not found' USING ERRCODE = 'PB001'; END IF;
  IF c.status <> 'pending' THEN RAISE EXCEPTION 'Only a contribution that is waiting for review can be withdrawn' USING ERRCODE = 'PB010'; END IF;
  UPDATE public.idea_contributions SET status = 'withdrawn', withdrawn_at = now() WHERE id = c.id;
END; $$;

-- 12. The whole history of an idea, as the caller may see it, in one call.
CREATE OR REPLACE FUNCTION public.get_idea_history(_idea_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  i public.ideas%ROWTYPE;
  _founder boolean;
  _participant boolean;
  _full boolean;
  _types jsonb;
  _origin jsonb;
  _versions jsonb;
  _people jsonb;
  _contributions jsonb;
  _milestones jsonb;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO i FROM public.ideas WHERE id = _idea_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Idea not found' USING ERRCODE = 'PB001'; END IF;
  _founder := i.user_id = _uid;
  _participant := EXISTS (SELECT 1 FROM public.agreements a WHERE a.idea_id = _idea_id AND a.investor_id = _uid AND a.status = 'executed');
  IF NOT _founder AND NOT _participant
     AND NOT EXISTS (SELECT 1 FROM public.idea_origin_records o WHERE o.idea_id = _idea_id AND o.creator_id = _uid) THEN
    RAISE EXCEPTION 'Only the founder and people with a signed agreement on this idea can see its history' USING ERRCODE = 'PB001';
  END IF;
  _full := public.has_pitch_access(_idea_id);

  SELECT COALESCE(jsonb_agg(DISTINCT a.participation_type), '[]'::jsonb) INTO _types
    FROM public.agreements a WHERE a.idea_id = _idea_id AND a.investor_id = _uid AND a.status = 'executed';

  SELECT jsonb_build_object(
      'creator_id', o.creator_id, 'creator_name', o.creator_name,
      'creator_avatar_url', (SELECT p.avatar_url FROM public.profiles p WHERE p.id = o.creator_id),
      'creator_is_founder', o.creator_id IS NOT DISTINCT FROM i.user_id,
      'pitch_version', o.pitch_version, 'content_hash', o.content_hash,
      'submitted_at', o.submitted_at, 'recorded_at', o.recorded_at, 'source', o.source,
      'still_open', o.source = 'submission' AND now() < o.submitted_at + interval '60 minutes',
      'snapshot', public.history_snapshot(o.snapshot, _full))
    INTO _origin FROM public.idea_origin_records o WHERE o.idea_id = _idea_id;

  -- Before the version list is cut to the last 100, so a long history still shows its oldest change.
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'version', v.version, 'created_at', v.created_at, 'created_by', v.created_by,
      'author_name', (SELECT NULLIF(btrim(p.full_name), '') FROM public.profiles p WHERE p.id = v.created_by),
      'changed_fields', to_jsonb(COALESCE(v.changed_fields, ARRAY[]::text[])),
      'content_hash', v.content_hash, 'change_note', v.change_note, 'is_major', v.is_major, 'noted_at', v.noted_at,
      'snapshot', public.history_snapshot(v.snapshot, _full)) ORDER BY v.version DESC), '[]'::jsonb)
    INTO _versions
    FROM (SELECT * FROM public.pitch_versions WHERE idea_id = _idea_id ORDER BY version DESC LIMIT 100) v;

  -- Everyone with a fully signed agreement. Role and responsibilities are visible to the team; the money, equity and
  -- rights terms only to the founder and to that participant.
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'agreement_id', CASE WHEN _founder OR a.investor_id = _uid THEN a.id END,
      'user_id', a.investor_id,
      'name', COALESCE(NULLIF(btrim(p.full_name), ''), a.parties #>> '{investor,name}'),
      'avatar_url', p.avatar_url,
      'participation_type', a.participation_type,
      'agreement_type', a.agreement_type,
      'role_title', NULLIF(a.terms ->> 'role_title', ''),
      'responsibilities', NULLIF(a.terms ->> 'investor_responsibilities', ''),
      'signed_at', a.executed_at,
      'is_you', a.investor_id = _uid,
      'terms', CASE WHEN _founder OR a.investor_id = _uid THEN jsonb_strip_nulls(jsonb_build_object(
          'amount', a.amount,
          'equity_percent', a.terms -> 'equity_percent',
          'ownership_rights', NULLIF(a.terms ->> 'ownership_rights', ''),
          'decision_rights', NULLIF(a.terms ->> 'decision_rights', ''),
          'vesting', NULLIF(a.terms ->> 'vesting', ''),
          'ip_ownership', NULLIF(a.terms ->> 'ip_ownership', ''),
          'ip_terms', NULLIF(a.terms ->> 'ip_terms', ''),
          'contribution_terms', NULLIF(a.terms ->> 'contribution_terms', ''),
          'founder_responsibilities', NULLIF(a.terms ->> 'founder_responsibilities', ''))) END
    ) ORDER BY a.executed_at, a.id), '[]'::jsonb)
    INTO _people
    FROM public.agreements a LEFT JOIN public.profiles p ON p.id = a.investor_id
   WHERE a.idea_id = _idea_id AND a.status = 'executed';

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', c.id, 'contributor_id', c.contributor_id,
      'contributor_name', COALESCE(NULLIF(btrim(p.full_name), ''), c.contributor_name),
      'contributor_role', c.contributor_role, 'category', c.category, 'title', c.title, 'description', c.description,
      'contributed_on', c.contributed_on, 'pitch_version', c.pitch_version, 'milestone_id', c.milestone_id,
      'status', c.status, 'reviewed_by_name', (SELECT NULLIF(btrim(r.full_name), '') FROM public.profiles r WHERE r.id = c.reviewed_by),
      'reviewed_at', c.reviewed_at, 'review_note', c.review_note, 'withdrawn_at', c.withdrawn_at, 'created_at', c.created_at,
      'is_yours', c.contributor_id = _uid) ORDER BY c.created_at DESC, c.id), '[]'::jsonb)
    INTO _contributions
    FROM public.idea_contributions c LEFT JOIN public.profiles p ON p.id = c.contributor_id
   WHERE c.idea_id = _idea_id AND (_founder OR _participant);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', m.id, 'kind', m.kind, 'title', m.title, 'description', m.description, 'due_date', m.due_date, 'status', m.status,
      'created_at', m.created_at, 'closed_at', m.closed_at, 'closing_note', m.closing_note,
      'closed_by_name', (SELECT NULLIF(btrim(p.full_name), '') FROM public.profiles p WHERE p.id = m.closed_by)
    ) ORDER BY m.created_at, m.id), '[]'::jsonb)
    INTO _milestones
    FROM public.idea_milestones m WHERE m.idea_id = _idea_id AND (_founder OR _participant);

  RETURN jsonb_build_object(
    'idea', jsonb_build_object('id', i.id, 'title', i.title, 'status', i.status, 'visibility', i.visibility, 'created_at', i.created_at),
    'founder', (SELECT jsonb_build_object('id', i.user_id, 'name', NULLIF(btrim(p.full_name), ''), 'avatar_url', p.avatar_url)
                  FROM (SELECT 1) x LEFT JOIN public.profiles p ON p.id = i.user_id),
    'viewer', jsonb_build_object('id', _uid, 'is_founder', _founder, 'is_participant', _participant,
                                 'can_contribute', _founder OR _participant, 'sees_confidential', _full, 'participation_types', _types),
    'origin', _origin,
    'versions', _versions,
    'participants', _people,
    'contributions', _contributions,
    'milestones', _milestones);
END; $$;

-- 13. Agreements: one optional term for every participation type, "Contributions and idea ownership", where the
--     parties write down how contributions are recognised and anything they agree about the idea's ownership and IP.
--     The checks and the clean-up are the same as before, plus this one field.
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
  PERFORM public.terms_text(_terms, 'contribution_terms', 'contribution and idea ownership terms', 2000, false, 0, '');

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
    'termination_terms', NULLIF(btrim(COALESCE(_terms ->> 'termination_terms', '')), ''),
    'contribution_terms', NULLIF(btrim(COALESCE(_terms ->> 'contribution_terms', '')), ''));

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

-- 14. Who may call what. Helpers and triggers are internal; the actions and the history are for signed-in users.
--     can_view_idea_history() stays callable because the read policies use it (it only ever answers for the caller).
-- is_api_request() keeps its default access: the guards call it, and it only reads the caller's own request.
REVOKE EXECUTE ON FUNCTION public.history_snapshot(jsonb, boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_idea_origin() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.trg_idea_origin() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_pitch_versions() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_idea_milestone() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_idea_contribution() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_idea_delete() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.validate_agreement_terms(text, numeric, jsonb, boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.normalize_agreement_terms(text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.can_view_idea_history(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.note_pitch_change(uuid, text, boolean, integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.add_idea_milestone(uuid, text, text, text, date) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.close_idea_milestone(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.record_contribution(uuid, text, text, text, date, integer, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.review_contribution(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.withdraw_contribution(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_idea_history(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_idea_history(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.note_pitch_change(uuid, text, boolean, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.add_idea_milestone(uuid, text, text, text, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.close_idea_milestone(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_contribution(uuid, text, text, text, date, integer, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_contribution(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.withdraw_contribution(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_idea_history(uuid) TO authenticated;
