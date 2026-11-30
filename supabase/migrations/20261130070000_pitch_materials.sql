-- Pitch supporting materials: documents, images and videos, each either confidential or public.
--
-- Builds on the restricted documents of 20261026130000 (same table, same bucket, same NDA rule):
--   * Confidential (the default): exactly as before. Only the founder can read the original. An investor gets a
--     document or image only through the pitch-document server function, after has_pitch_access() (approved
--     request + accepted NDA), as a copy stamped with their name. A video cannot be stamped, so that function
--     hands out a link to it that expires after 10 minutes, again only after the access check, and logs the view.
--   * Public: shown to everyone who can see the pitch itself (the same rule as the ideas table: published and
--     public, or the owner, or an admin). The buckets stay private; the app reads these files through
--     short-lived signed links, so the files of a draft or private pitch never leak.
-- Limits per pitch (checked by the database, not only by the browser): 10 documents (PDF, 10 MB each),
-- 12 images (PNG or JPEG, 10 MB each), 3 videos (MP4, WebM or MOV, 50 MB each) and 250 MB in total.

-- 1. Videos get their own private bucket (the documents bucket stays at 10 MB and PDF/PNG/JPEG).
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('pitch-videos', 'pitch-videos', false, 52428800, ARRAY['video/mp4', 'video/webm', 'video/quicktime'])
ON CONFLICT (id) DO UPDATE
  SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Like the documents bucket: only the founder of an idea can touch the folder named after that idea.
CREATE POLICY "founders read their pitch videos" ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'pitch-videos' AND EXISTS (
  SELECT 1 FROM public.ideas i WHERE i.id::text = (storage.foldername(name))[1] AND i.user_id = auth.uid()));
CREATE POLICY "founders upload their pitch videos" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'pitch-videos' AND EXISTS (
  SELECT 1 FROM public.ideas i WHERE i.id::text = (storage.foldername(name))[1] AND i.user_id = auth.uid()));
CREATE POLICY "founders delete their pitch videos" ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'pitch-videos' AND EXISTS (
  SELECT 1 FROM public.ideas i WHERE i.id::text = (storage.foldername(name))[1] AND i.user_id = auth.uid()));

-- 2. What each file is, and who may see it. Existing rows stay confidential; existing images become "image".
ALTER TABLE public.pitch_documents
  ADD COLUMN kind text NOT NULL DEFAULT 'document',
  ADD COLUMN category text NOT NULL DEFAULT 'other',
  ADD COLUMN access text NOT NULL DEFAULT 'confidential',
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
UPDATE public.pitch_documents SET kind = 'image' WHERE mime_type IN ('image/png', 'image/jpeg');

ALTER TABLE public.pitch_documents DROP CONSTRAINT pitch_documents_mime;
ALTER TABLE public.pitch_documents DROP CONSTRAINT pitch_documents_size;
ALTER TABLE public.pitch_documents
  ADD CONSTRAINT pitch_documents_kind CHECK (kind IN ('document', 'image', 'video')),
  ADD CONSTRAINT pitch_documents_access CHECK (access IN ('public', 'confidential')),
  ADD CONSTRAINT pitch_documents_mime CHECK (
    (kind = 'document' AND mime_type = 'application/pdf')
    OR (kind = 'image' AND mime_type IN ('image/png', 'image/jpeg'))
    OR (kind = 'video' AND mime_type IN ('video/mp4', 'video/webm', 'video/quicktime'))),
  ADD CONSTRAINT pitch_documents_size CHECK (
    size_bytes > 0 AND size_bytes <= CASE WHEN kind = 'video' THEN 52428800 ELSE 10485760 END),
  ADD CONSTRAINT pitch_documents_category CHECK (
    (kind = 'document' AND category IN ('pitch_deck', 'business_plan', 'financial_projections', 'market_research', 'presentation', 'other'))
    OR (kind = 'image' AND category IN ('product', 'prototype', 'design', 'photo', 'diagram', 'other'))
    OR (kind = 'video' AND category IN ('product_demo', 'introduction', 'prototype_demo', 'presentation', 'other')));
CREATE INDEX idx_pitch_documents_public ON public.pitch_documents (idea_id) WHERE access = 'public';

-- Which bucket a kind of file lives in.
CREATE OR REPLACE FUNCTION public.pitch_material_bucket(_kind text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE WHEN _kind = 'video' THEN 'pitch-videos' ELSE 'pitch-documents' END
$$;

-- 3. Every new or replaced file is checked on the server: it must really be in storage, in the right bucket, with
--    the size and type that were declared, and the pitch's limits must allow it. Database admins and seed scripts
--    (not API requests) skip the storage check, like the other guards.
CREATE OR REPLACE FUNCTION public.check_pitch_material()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _api boolean := public.is_api_request();
  _meta jsonb;
  _limit integer;
  _count integer;
  _total bigint;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.idea_id IS DISTINCT FROM OLD.idea_id OR NEW.kind IS DISTINCT FROM OLD.kind
       OR NEW.uploaded_by IS DISTINCT FROM OLD.uploaded_by OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Only the title, category, access and file of a material can be changed';
    END IF;
    NEW.updated_at := now();
  END IF;

  -- First, so nobody learns anything about another founder's materials from the messages below.
  IF _api AND NOT EXISTS (SELECT 1 FROM public.ideas i WHERE i.id = NEW.idea_id AND i.user_id = auth.uid()) THEN
    RAISE EXCEPTION 'You can only add materials to your own pitches' USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.file_path IS NOT DISTINCT FROM OLD.file_path AND NEW.size_bytes IS NOT DISTINCT FROM OLD.size_bytes
     AND NEW.mime_type IS NOT DISTINCT FROM OLD.mime_type AND NEW.sha256 IS NOT DISTINCT FROM OLD.sha256 THEN
    RETURN NEW;   -- only the title, category or access changed
  END IF;

  IF _api THEN
    SELECT o.metadata INTO _meta FROM storage.objects o
     WHERE o.bucket_id = public.pitch_material_bucket(NEW.kind) AND o.name = NEW.file_path
     ORDER BY o.created_at DESC LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION 'The uploaded file could not be found. Please upload it again.'; END IF;
    IF (_meta ->> 'size') IS NULL OR (_meta ->> 'size')::bigint <> NEW.size_bytes
       OR lower(btrim(split_part(COALESCE(_meta ->> 'mimetype', ''), ';', 1))) <> NEW.mime_type THEN
      RAISE EXCEPTION 'The stored file does not match the details sent with it. Please upload it again.';
    END IF;
  END IF;

  -- One check at a time per pitch, so two uploads at once cannot both slip under a limit.
  PERFORM pg_advisory_xact_lock(hashtextextended('pitch-materials:' || NEW.idea_id::text, 0));
  _limit := CASE NEW.kind WHEN 'video' THEN 3 WHEN 'image' THEN 12 ELSE 10 END;
  SELECT count(*) FILTER (WHERE d.kind = NEW.kind), COALESCE(sum(d.size_bytes), 0)
    INTO _count, _total
    FROM public.pitch_documents d WHERE d.idea_id = NEW.idea_id AND d.id <> NEW.id;
  IF TG_OP = 'INSERT' AND _count >= _limit THEN
    RAISE EXCEPTION 'A pitch can have at most % %.', _limit,
      CASE NEW.kind WHEN 'video' THEN 'videos' WHEN 'image' THEN 'images' ELSE 'documents' END;
  END IF;
  IF _total + NEW.size_bytes > 262144000 THEN
    RAISE EXCEPTION 'A pitch can hold at most 250 MB of supporting materials. Remove something first.';
  END IF;
  RETURN NEW;
END; $$;
REVOKE EXECUTE ON FUNCTION public.check_pitch_material() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER pitch_documents_check BEFORE INSERT OR UPDATE ON public.pitch_documents
FOR EACH ROW EXECUTE FUNCTION public.check_pitch_material();

-- The count now lives in the trigger above (per kind); the policy keeps the ownership rule.
DROP POLICY IF EXISTS "founders add documents" ON public.pitch_documents;
CREATE POLICY "founders add documents" ON public.pitch_documents FOR INSERT TO authenticated
WITH CHECK (
  uploaded_by = auth.uid()
  AND EXISTS (SELECT 1 FROM public.ideas i WHERE i.id = idea_id AND i.user_id = auth.uid())
);

-- 4. The founder can rename, recategorise, change the access level, or replace the file in place.
CREATE POLICY "founders edit documents" ON public.pitch_documents FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.ideas i WHERE i.id = idea_id AND i.user_id = auth.uid()))
WITH CHECK (EXISTS (SELECT 1 FROM public.ideas i WHERE i.id = idea_id AND i.user_id = auth.uid()));
GRANT UPDATE (title, category, access, file_path, mime_type, size_bytes, sha256) ON public.pitch_documents TO authenticated;

-- 5. Public materials: readable by whoever can see the pitch, exactly as the ideas table decides.
CREATE POLICY "anyone reads public materials of visible pitches" ON public.pitch_documents FOR SELECT TO anon, authenticated
USING (access = 'public' AND EXISTS (
  SELECT 1 FROM public.ideas i WHERE i.id = idea_id
    AND ((i.status = 'published' AND i.visibility = 'public') OR i.user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'))));
GRANT SELECT ON public.pitch_documents TO anon;

-- The storage side of the same rule. A helper that bypasses row level security, because the storage policy runs
-- as the visitor, who may not read the table directly.
CREATE OR REPLACE FUNCTION public.is_public_pitch_material(_bucket text, _path text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.pitch_documents d JOIN public.ideas i ON i.id = d.idea_id
     WHERE d.file_path = _path AND d.access = 'public' AND public.pitch_material_bucket(d.kind) = _bucket
       AND ((i.status = 'published' AND i.visibility = 'public') OR i.user_id = auth.uid() OR public.has_role(auth.uid(), 'admin')))
$$;
REVOKE EXECUTE ON FUNCTION public.is_public_pitch_material(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_public_pitch_material(text, text) TO anon, authenticated;

CREATE POLICY "anyone reads public pitch materials" ON storage.objects FOR SELECT TO anon, authenticated
USING (bucket_id IN ('pitch-documents', 'pitch-videos') AND public.is_public_pitch_material(bucket_id, name));

-- 6. "Has a detailed pitch" (which offers investors the access request) counts confidential materials only:
--    a pitch with nothing but public photos has nothing to request.
CREATE OR REPLACE FUNCTION public.sync_has_detailed_pitch()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _id uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN _id := OLD.idea_id; ELSE _id := NEW.idea_id; END IF;
  UPDATE public.ideas
     SET has_detailed_pitch = EXISTS (SELECT 1 FROM public.idea_pitch_details WHERE idea_id = _id)
                           OR EXISTS (SELECT 1 FROM public.pitch_documents WHERE idea_id = _id AND access = 'confidential')
   WHERE id = _id;
  RETURN NULL;
END; $$;
DROP TRIGGER IF EXISTS pitch_documents_flag ON public.pitch_documents;
CREATE TRIGGER pitch_documents_flag AFTER INSERT OR DELETE OR UPDATE OF access ON public.pitch_documents
FOR EACH ROW EXECUTE FUNCTION public.sync_has_detailed_pitch();

-- 7. Version history: who may see a material is part of the pitch too. The access level is only written when it is
--    public, so existing versions keep matching fingerprints. (The kind needs no entry: it follows from the file type.)
CREATE OR REPLACE FUNCTION public.record_pitch_version(_idea_id uuid, _at timestamptz DEFAULT now())
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _snap jsonb;
  _docs jsonb;
  _hash text;
  _prev public.pitch_versions%ROWTYPE;
  _cur_public jsonb; _cur_details jsonb; _prev_public jsonb; _prev_details jsonb;
  _changed text[];
BEGIN
  SELECT jsonb_build_object(
    'public', jsonb_build_object(
      'title', i.title, 'tagline', i.tagline, 'description', i.description, 'category', i.category,
      'stage', i.stage, 'funding_target', i.funding_target, 'equity_offered', i.equity_offered),
    'details', (SELECT jsonb_build_object(
        'business_model', d.business_model, 'target_customers', d.target_customers,
        'market_research', d.market_research, 'financial_estimates', d.financial_estimates)
      FROM public.idea_pitch_details d WHERE d.idea_id = i.id)
  ) INTO _snap FROM public.ideas i WHERE i.id = _idea_id;
  IF _snap IS NULL THEN RETURN; END IF;

  SELECT COALESCE(jsonb_agg(
      jsonb_build_object('title', d.title, 'sha256', d.sha256, 'size_bytes', d.size_bytes)
      || jsonb_strip_nulls(jsonb_build_object('access', NULLIF(d.access, 'confidential')))
      ORDER BY d.created_at, d.id), '[]'::jsonb)
    INTO _docs FROM public.pitch_documents d WHERE d.idea_id = _idea_id;
  IF jsonb_array_length(_docs) > 0 THEN _snap := _snap || jsonb_build_object('documents', _docs); END IF;

  _hash := encode(extensions.digest(_snap::text, 'sha256'), 'hex');
  SELECT * INTO _prev FROM public.pitch_versions WHERE idea_id = _idea_id ORDER BY version DESC LIMIT 1;
  IF FOUND AND _prev.content_hash = _hash THEN RETURN; END IF;   -- nothing really changed

  IF FOUND THEN
    _cur_public := _snap->'public';
    _prev_public := _prev.snapshot->'public';
    _cur_details := CASE WHEN jsonb_typeof(_snap->'details') = 'object' THEN _snap->'details' ELSE '{}'::jsonb END;
    _prev_details := CASE WHEN jsonb_typeof(_prev.snapshot->'details') = 'object' THEN _prev.snapshot->'details' ELSE '{}'::jsonb END;
    SELECT array_agg(k ORDER BY k) INTO _changed FROM (
      SELECT 'public.' || x.key AS k
        FROM (SELECT jsonb_object_keys(_cur_public) AS key UNION SELECT jsonb_object_keys(_prev_public)) x
       WHERE (_cur_public -> x.key) IS DISTINCT FROM (_prev_public -> x.key)
      UNION ALL
      SELECT 'details.' || x.key
        FROM (SELECT jsonb_object_keys(_cur_details) AS key UNION SELECT jsonb_object_keys(_prev_details)) x
       WHERE (_cur_details -> x.key) IS DISTINCT FROM (_prev_details -> x.key)
      UNION ALL
      SELECT 'documents' WHERE (_snap -> 'documents') IS DISTINCT FROM (_prev.snapshot -> 'documents')
    ) t;
  END IF;

  INSERT INTO public.pitch_versions (idea_id, version, snapshot, content_hash, changed_fields, created_by, created_at)
  VALUES (_idea_id, COALESCE(_prev.version, 0) + 1, _snap, _hash, _changed, auth.uid(), _at);
END; $$;
REVOKE EXECUTE ON FUNCTION public.record_pitch_version(uuid, timestamptz) FROM PUBLIC, anon, authenticated;

-- Renaming, replacing or changing who may see a material is a new version as well.
DROP TRIGGER IF EXISTS pitch_documents_version ON public.pitch_documents;
CREATE TRIGGER pitch_documents_version AFTER INSERT OR DELETE OR UPDATE OF title, access, file_path, sha256 ON public.pitch_documents
FOR EACH ROW EXECUTE FUNCTION public.trg_pitch_version();

-- 8. The list an approved investor gets now says what each file is. Still no storage paths.
DROP FUNCTION IF EXISTS public.list_pitch_documents(uuid);
CREATE FUNCTION public.list_pitch_documents(_idea_id uuid)
RETURNS TABLE (id uuid, title text, mime_type text, size_bytes integer, created_at timestamptz, kind text, category text, access text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT public.has_pitch_access(_idea_id) THEN RAISE EXCEPTION 'You do not have access to this pitch'; END IF;
  RETURN QUERY
  SELECT d.id, d.title, d.mime_type, d.size_bytes, d.created_at, d.kind, d.category, d.access
  FROM public.pitch_documents d WHERE d.idea_id = _idea_id ORDER BY d.created_at, d.id;
END; $$;
REVOKE EXECUTE ON FUNCTION public.list_pitch_documents(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_pitch_documents(uuid) TO authenticated;
