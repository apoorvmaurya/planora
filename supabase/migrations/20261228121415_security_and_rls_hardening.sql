-- =============================================================================
-- Planora Security, RLS, Trigger, Storage & Performance Hardening Migration
-- Idempotent migration addressing live Supabase MCP & static audit findings.
-- Note: Does NOT modify cron.job (already active in production) and does NOT
-- relocate pg_net (extension is not relocatable in PostgreSQL).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Hardened SECURITY DEFINER RLS helper functions (search_path + solo-plan fix)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_group_member(check_group_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.group_members
    WHERE group_id = check_group_id
      AND user_id = (select auth.uid())
  );
$$;

CREATE OR REPLACE FUNCTION public.is_group_admin(check_group_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.group_members
    WHERE group_id = check_group_id
      AND user_id = (select auth.uid())
      AND role = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_plan_member(check_plan_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.plans p
    WHERE p.id = check_plan_id
      AND (
        (p.group_id IS NULL AND p.created_by = (select auth.uid()))
        OR EXISTS (
          SELECT 1
          FROM public.group_members gm
          WHERE gm.group_id = p.group_id
            AND gm.user_id = (select auth.uid())
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.is_plan_admin(check_plan_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.plans p
    WHERE p.id = check_plan_id
      AND (
        (p.group_id IS NULL AND p.created_by = (select auth.uid()))
        OR EXISTS (
          SELECT 1
          FROM public.group_members gm
          WHERE gm.group_id = p.group_id
            AND gm.user_id = (select auth.uid())
            AND gm.role = 'admin'
        )
      )
  );
$$;

-- -----------------------------------------------------------------------------
-- 2. Plans RLS: drop legacy 20260510 + permissive 20260522 policies
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Plans viewable by group members" ON public.plans;
DROP POLICY IF EXISTS "Plans insertable by group admins" ON public.plans;
DROP POLICY IF EXISTS "Plans updatable by group admins" ON public.plans;
DROP POLICY IF EXISTS "Plans deletable by group admins" ON public.plans;
DROP POLICY IF EXISTS "Plans viewable by users" ON public.plans;
DROP POLICY IF EXISTS "Plans insertable by users" ON public.plans;
DROP POLICY IF EXISTS "Plans updatable by users" ON public.plans;
DROP POLICY IF EXISTS "Plans deletable by users" ON public.plans;
DROP POLICY IF EXISTS "Plans viewable by group members or creator" ON public.plans;
DROP POLICY IF EXISTS "Plans insertable by creator or group admin" ON public.plans;
DROP POLICY IF EXISTS "Plans updatable by creator or group admin" ON public.plans;
DROP POLICY IF EXISTS "Plans deletable by creator or group admin" ON public.plans;

CREATE POLICY "Plans viewable by group members or creator" ON public.plans
  FOR SELECT TO authenticated
  USING (
    (group_id IS NULL AND created_by = (select auth.uid()))
    OR public.is_group_member(group_id)
  );

CREATE POLICY "Plans insertable by creator or group admin" ON public.plans
  FOR INSERT TO authenticated
  WITH CHECK (
    (group_id IS NULL AND created_by = (select auth.uid()))
    OR public.is_group_admin(group_id)
  );

CREATE POLICY "Plans updatable by creator or group admin" ON public.plans
  FOR UPDATE TO authenticated
  USING (
    (group_id IS NULL AND created_by = (select auth.uid()))
    OR public.is_group_admin(group_id)
  )
  WITH CHECK (
    (group_id IS NULL AND created_by = (select auth.uid()))
    OR public.is_group_admin(group_id)
  );

CREATE POLICY "Plans deletable by creator or group admin" ON public.plans
  FOR DELETE TO authenticated
  USING (
    (group_id IS NULL AND created_by = (select auth.uid()))
    OR public.is_group_admin(group_id)
  );

-- -----------------------------------------------------------------------------
-- 3. Groups & Group Members RLS: prevent admin self-elevation & spoofed creator
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Groups viewable by members or creator" ON public.groups;
DROP POLICY IF EXISTS "Groups viewable by members" ON public.groups;
DROP POLICY IF EXISTS "Groups insertable by authenticated users" ON public.groups;
DROP POLICY IF EXISTS "Groups updatable by admins" ON public.groups;
DROP POLICY IF EXISTS "Groups deletable by admins" ON public.groups;

CREATE POLICY "Groups viewable by members or creator" ON public.groups
  FOR SELECT TO authenticated
  USING (
    created_by = (select auth.uid())
    OR public.is_group_member(id)
  );

CREATE POLICY "Groups insertable by authenticated users" ON public.groups
  FOR INSERT TO authenticated
  WITH CHECK (created_by = (select auth.uid()));

CREATE POLICY "Groups updatable by admins" ON public.groups
  FOR UPDATE TO authenticated
  USING (public.is_group_admin(id))
  WITH CHECK (public.is_group_admin(id));

CREATE POLICY "Groups deletable by admins" ON public.groups
  FOR DELETE TO authenticated
  USING (public.is_group_admin(id));

DROP POLICY IF EXISTS "Group members viewable by members" ON public.group_members;
DROP POLICY IF EXISTS "Group members insertable by self or admin" ON public.group_members;
DROP POLICY IF EXISTS "Group members insertable by group creator or admin" ON public.group_members;
DROP POLICY IF EXISTS "Group members updatable by admins" ON public.group_members;
DROP POLICY IF EXISTS "Group members deletable by self or admin" ON public.group_members;

CREATE POLICY "Group members viewable by members" ON public.group_members
  FOR SELECT TO authenticated
  USING (public.is_group_member(group_id));

-- Non-members join via server-side service role in /api/groups/join.
CREATE POLICY "Group members insertable by group creator or admin" ON public.group_members
  FOR INSERT TO authenticated
  WITH CHECK (
    (
      user_id = (select auth.uid())
      AND role = 'admin'
      AND EXISTS (
        SELECT 1
        FROM public.groups g
        WHERE g.id = group_id
          AND g.created_by = (select auth.uid())
      )
    )
    OR public.is_group_admin(group_id)
  );

CREATE POLICY "Group members updatable by admins" ON public.group_members
  FOR UPDATE TO authenticated
  USING (public.is_group_admin(group_id))
  WITH CHECK (public.is_group_admin(group_id));

CREATE POLICY "Group members deletable by self or admin" ON public.group_members
  FOR DELETE TO authenticated
  USING (
    user_id = (select auth.uid())
    OR public.is_group_admin(group_id)
  );

-- -----------------------------------------------------------------------------
-- 4. Coming Soon Interest: drop public SELECT email dump, expose non-PII RPC
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Anyone can view interest list" ON public.coming_soon_interest;
DROP POLICY IF EXISTS "Anyone can insert interest" ON public.coming_soon_interest;

CREATE POLICY "Anyone can insert interest" ON public.coming_soon_interest
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    length(name) <= 200
    AND length(email) <= 320
    AND (suggestion IS NULL OR length(suggestion) <= 1000)
  );

CREATE OR REPLACE FUNCTION public.get_coming_soon_summary()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'count', (SELECT count(*) FROM public.coming_soon_interest),
    'suggestions', COALESCE((
      SELECT jsonb_agg(row_to_json(t))
      FROM (
        SELECT
          id,
          COALESCE(NULLIF(split_part(btrim(name), ' ', 1), ''), 'Supporter') AS name,
          suggestion,
          created_at
        FROM public.coming_soon_interest
        WHERE suggestion IS NOT NULL
          AND btrim(suggestion) <> ''
        ORDER BY created_at DESC
        LIMIT 50
      ) t
    ), '[]'::jsonb)
  );
$$;

-- -----------------------------------------------------------------------------
-- 5. Profiles RLS: restrict SELECT from public/anon to authenticated only
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Profiles are viewable by everyone" ON public.profiles;
DROP POLICY IF EXISTS "Profiles are viewable by authenticated users" ON public.profiles;
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;

CREATE POLICY "Profiles are viewable by authenticated users" ON public.profiles
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "Users can update own profile" ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = (select auth.uid()))
  WITH CHECK (id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- 6. Plan Activity Logs RLS: fix solo/ex-member access + add INSERT policy
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Users can select plan activity logs" ON public.plan_activity_logs;
DROP POLICY IF EXISTS "Users can insert plan activity logs" ON public.plan_activity_logs;

CREATE POLICY "Users can select plan activity logs" ON public.plan_activity_logs
  FOR SELECT TO authenticated
  USING (public.is_plan_member(plan_id));

CREATE POLICY "Users can insert plan activity logs" ON public.plan_activity_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_plan_member(plan_id)
    AND user_id = (select auth.uid())
  );

-- -----------------------------------------------------------------------------
-- 7. Trip Memories, Memory Likes & Push Subscriptions RLS deduplication & fixes
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Trip memories viewable by group members" ON public.trip_memories;
DROP POLICY IF EXISTS "Trip memories viewable by plan members" ON public.trip_memories;
DROP POLICY IF EXISTS "Trip memories insertable by plan members" ON public.trip_memories;
DROP POLICY IF EXISTS "Users can insert memories if in group" ON public.trip_memories;
DROP POLICY IF EXISTS "Users can update own memory" ON public.trip_memories;
DROP POLICY IF EXISTS "Users can delete own memory" ON public.trip_memories;

CREATE POLICY "Trip memories viewable by plan members" ON public.trip_memories
  FOR SELECT TO authenticated
  USING (public.is_plan_member(plan_id));

CREATE POLICY "Trip memories insertable by plan members" ON public.trip_memories
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (select auth.uid())
    AND public.is_plan_member(plan_id)
  );

CREATE POLICY "Users can update own memory" ON public.trip_memories
  FOR UPDATE TO authenticated
  USING (
    user_id = (select auth.uid())
    AND public.is_plan_member(plan_id)
  )
  WITH CHECK (
    user_id = (select auth.uid())
    AND public.is_plan_member(plan_id)
  );

CREATE POLICY "Users can delete own memory" ON public.trip_memories
  FOR DELETE TO authenticated
  USING (
    user_id = (select auth.uid())
    AND public.is_plan_member(plan_id)
  );

DROP POLICY IF EXISTS "Memory likes viewable by plan members" ON public.memory_likes;
DROP POLICY IF EXISTS "Memory likes insertable by self" ON public.memory_likes;
DROP POLICY IF EXISTS "Memory likes deletable by self" ON public.memory_likes;

CREATE POLICY "Memory likes viewable by plan members" ON public.memory_likes
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.trip_memories tm
      WHERE tm.id = memory_id
        AND public.is_plan_member(tm.plan_id)
    )
  );

CREATE POLICY "Memory likes insertable by self" ON public.memory_likes
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (select auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.trip_memories tm
      WHERE tm.id = memory_id
        AND public.is_plan_member(tm.plan_id)
    )
  );

CREATE POLICY "Memory likes deletable by self" ON public.memory_likes
  FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "Push subscriptions viewable by owner" ON public.push_subscriptions;
DROP POLICY IF EXISTS "Push subscriptions modifiable by owner" ON public.push_subscriptions;

CREATE POLICY "Push subscriptions modifiable by owner" ON public.push_subscriptions
  FOR ALL TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- 8. Itinerary Items RLS: restore personal user_id partitioning + suggestion logic
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Itinerary items viewable by group members" ON public.itinerary_items;
DROP POLICY IF EXISTS "Itinerary items insertable by group members" ON public.itinerary_items;
DROP POLICY IF EXISTS "Itinerary items updatable by group members" ON public.itinerary_items;
DROP POLICY IF EXISTS "Itinerary items deletable by group members" ON public.itinerary_items;

CREATE POLICY "Itinerary items viewable by group members" ON public.itinerary_items
  FOR SELECT TO authenticated
  USING (
    public.is_plan_member(plan_id)
    AND (user_id IS NULL OR user_id = (select auth.uid()))
  );

CREATE POLICY "Itinerary items insertable by group members" ON public.itinerary_items
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_plan_member(plan_id)
    AND (user_id IS NULL OR user_id = (select auth.uid()))
    AND (
      public.is_plan_admin(plan_id)
      OR (suggestion_status = 'suggestion' AND created_by = (select auth.uid()))
    )
  );

CREATE POLICY "Itinerary items updatable by group members" ON public.itinerary_items
  FOR UPDATE TO authenticated
  USING (
    public.is_plan_member(plan_id)
    AND (user_id IS NULL OR user_id = (select auth.uid()))
    AND (
      public.is_plan_admin(plan_id)
      OR (suggestion_status = 'suggestion' AND created_by = (select auth.uid()))
    )
  )
  WITH CHECK (
    public.is_plan_member(plan_id)
    AND (user_id IS NULL OR user_id = (select auth.uid()))
    AND (
      public.is_plan_admin(plan_id)
      OR (suggestion_status = 'suggestion' AND created_by = (select auth.uid()))
    )
  );

CREATE POLICY "Itinerary items deletable by group members" ON public.itinerary_items
  FOR DELETE TO authenticated
  USING (
    public.is_plan_member(plan_id)
    AND (user_id IS NULL OR user_id = (select auth.uid()))
    AND (
      public.is_plan_admin(plan_id)
      OR (suggestion_status = 'suggestion' AND created_by = (select auth.uid()))
    )
  );

-- -----------------------------------------------------------------------------
-- 9. Request Logs: drop any drifted public/anon policies (service role bypasses RLS)
-- -----------------------------------------------------------------------------
ALTER TABLE public.request_logs ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'request_logs'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.request_logs', pol.policyname);
  END LOOP;
END; $$;

-- -----------------------------------------------------------------------------
-- 10. Trigger functions: search_path, ON CONFLICT safety & trigger bug fixes
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, avatar_url, created_at, updated_at)
  VALUES (
    NEW.id,
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'avatar_url',
    now(),
    now()
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.log_itinerary_item_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  current_user_id uuid;
  user_name text;
  description_text text;
  plan_id_val uuid;
  parent_title text;
  parent_json jsonb;
  v_prev_suppress text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF current_setting('planora.suppress_itinerary_log', true) = 'on' THEN
      RETURN NULL;
    END IF;
    plan_id_val := OLD.plan_id;
  ELSE
    plan_id_val := NEW.plan_id;
  END IF;

  -- Exit early if the plan itself is being deleted to avoid FK errors on cascade
  IF NOT EXISTS (SELECT 1 FROM public.plans WHERE id = plan_id_val) THEN
    RETURN NULL;
  END IF;

  current_user_id := auth.uid();

  IF current_user_id IS NOT NULL THEN
    SELECT full_name INTO user_name FROM public.profiles WHERE id = current_user_id;
  ELSE
    user_name := 'Planora AI';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.suggestion_status = 'suggestion' THEN
      -- Check is_delete_suggestion BEFORE parent_item_id IS NOT NULL
      IF COALESCE(NEW.is_delete_suggestion, false) THEN
        IF NEW.parent_item_id IS NOT NULL THEN
          SELECT title INTO parent_title
          FROM public.itinerary_items
          WHERE id = NEW.parent_item_id AND plan_id = plan_id_val;
        END IF;
        description_text := COALESCE(user_name, 'Someone') || ' proposed deleting "' || COALESCE(parent_title, NEW.title, 'activity') || '"';
      ELSIF NEW.parent_item_id IS NOT NULL THEN
        SELECT title INTO parent_title
        FROM public.itinerary_items
        WHERE id = NEW.parent_item_id AND plan_id = plan_id_val;
        description_text := COALESCE(user_name, 'Someone') || ' proposed an alternative to "' || COALESCE(parent_title, 'activity') || '": "' || COALESCE(NEW.title, 'activity') || '"';
      ELSE
        description_text := COALESCE(user_name, 'Someone') || ' proposed adding "' || COALESCE(NEW.title, 'activity') || '" to Day ' || COALESCE(NEW.day_number::text, '?') || ' (' || COALESCE(NEW.time_of_day, 'anytime') || ')';
      END IF;

      INSERT INTO public.plan_activity_logs (plan_id, user_id, activity_type, description, payload)
      VALUES (plan_id_val, current_user_id, 'PROPOSE_ITEM', description_text, jsonb_build_object('new_item', to_jsonb(NEW)));
    ELSE
      description_text := COALESCE(user_name, 'Someone') || ' added "' || COALESCE(NEW.title, 'activity') || '" to Day ' || COALESCE(NEW.day_number::text, '?') || ' (' || COALESCE(NEW.time_of_day, 'anytime') || ')';

      INSERT INTO public.plan_activity_logs (plan_id, user_id, activity_type, description, payload)
      VALUES (plan_id_val, current_user_id, 'ADD_ITEM', description_text, jsonb_build_object('new_item', to_jsonb(NEW)));
    END IF;

  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD.suggestion_status = 'suggestion' AND NEW.suggestion_status = 'approved' THEN
      IF COALESCE(OLD.is_delete_suggestion, false) THEN
        IF OLD.parent_item_id IS NOT NULL THEN
          SELECT to_jsonb(p) INTO parent_json
          FROM public.itinerary_items p
          WHERE p.id = OLD.parent_item_id AND p.plan_id = plan_id_val;

          v_prev_suppress := current_setting('planora.suppress_itinerary_log', true);
          PERFORM set_config('planora.suppress_itinerary_log', 'on', true);
          DELETE FROM public.itinerary_items WHERE id = OLD.parent_item_id AND plan_id = plan_id_val;
          PERFORM set_config('planora.suppress_itinerary_log', COALESCE(v_prev_suppress, 'off'), true);

          description_text := '"' || COALESCE(parent_json->>'title', OLD.title, 'activity') || '" was deleted by group consensus';

          INSERT INTO public.plan_activity_logs (plan_id, user_id, activity_type, description, payload)
          VALUES (plan_id_val, current_user_id, 'DELETE_ITEM', description_text, jsonb_build_object('deleted_item', COALESCE(parent_json, '{}'::jsonb)));
        END IF;

        -- Remove the delete suggestion itself without emitting a duplicate DELETE_SUGGESTION log
        v_prev_suppress := current_setting('planora.suppress_itinerary_log', true);
        PERFORM set_config('planora.suppress_itinerary_log', 'on', true);
        DELETE FROM public.itinerary_items WHERE id = NEW.id AND plan_id = plan_id_val;
        PERFORM set_config('planora.suppress_itinerary_log', COALESCE(v_prev_suppress, 'off'), true);
      ELSE
        IF OLD.parent_item_id IS NOT NULL THEN
          SELECT to_jsonb(p) INTO parent_json
          FROM public.itinerary_items p
          WHERE p.id = OLD.parent_item_id AND p.plan_id = plan_id_val;

          v_prev_suppress := current_setting('planora.suppress_itinerary_log', true);
          PERFORM set_config('planora.suppress_itinerary_log', 'on', true);
          DELETE FROM public.itinerary_items WHERE id = OLD.parent_item_id AND plan_id = plan_id_val;
          PERFORM set_config('planora.suppress_itinerary_log', COALESCE(v_prev_suppress, 'off'), true);

          description_text := '"' || COALESCE(NEW.title, 'activity') || '" was promoted to replace "' || COALESCE(parent_json->>'title', 'activity') || '" by group consensus';
        ELSE
          description_text := '"' || COALESCE(NEW.title, 'activity') || '" was promoted to the official itinerary by group consensus';
        END IF;

        INSERT INTO public.plan_activity_logs (plan_id, user_id, activity_type, description, payload)
        VALUES (
          plan_id_val,
          current_user_id,
          'PROMOTE_ITEM',
          description_text,
          jsonb_build_object('promoted_item', to_jsonb(NEW), 'old_parent_item', parent_json)
        );

        DELETE FROM public.member_votes WHERE item_id = NEW.id AND plan_id = plan_id_val;
      END IF;
    ELSE
      IF OLD.title IS DISTINCT FROM NEW.title THEN
        description_text := COALESCE(user_name, 'Someone') || ' renamed "' || COALESCE(OLD.title, 'activity') || '" to "' || COALESCE(NEW.title, 'activity') || '"';
      ELSIF OLD.time_of_day IS DISTINCT FROM NEW.time_of_day OR OLD.day_number IS DISTINCT FROM NEW.day_number THEN
        description_text := COALESCE(user_name, 'Someone') || ' moved "' || COALESCE(NEW.title, 'activity') || '" to Day ' || COALESCE(NEW.day_number::text, '?') || ' (' || COALESCE(NEW.time_of_day, 'anytime') || ')';
      ELSE
        description_text := COALESCE(user_name, 'Someone') || ' updated "' || COALESCE(NEW.title, 'activity') || '"';
      END IF;

      INSERT INTO public.plan_activity_logs (plan_id, user_id, activity_type, description, payload)
      VALUES (plan_id_val, current_user_id, 'UPDATE_ITEM', description_text, jsonb_build_object('old_item', to_jsonb(OLD), 'new_item', to_jsonb(NEW)));
    END IF;

  ELSIF TG_OP = 'DELETE' THEN
    IF OLD.suggestion_status = 'suggestion' THEN
      description_text := COALESCE(user_name, 'Someone') || ' removed suggestion for "' || COALESCE(OLD.title, 'activity') || '"';
      INSERT INTO public.plan_activity_logs (plan_id, user_id, activity_type, description, payload)
      VALUES (plan_id_val, current_user_id, 'DELETE_SUGGESTION', description_text, jsonb_build_object('deleted_suggestion', to_jsonb(OLD)));
    ELSE
      description_text := COALESCE(user_name, 'Someone') || ' deleted "' || COALESCE(OLD.title, 'activity') || '" from Day ' || COALESCE(OLD.day_number::text, '?') || ' (' || COALESCE(OLD.time_of_day, 'anytime') || ')';
      INSERT INTO public.plan_activity_logs (plan_id, user_id, activity_type, description, payload)
      VALUES (plan_id_val, current_user_id, 'DELETE_ITEM', description_text, jsonb_build_object('deleted_item', to_jsonb(OLD)));
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

ALTER FUNCTION public.handle_itinerary_item_promotion_before() SET search_path = public, pg_temp;
ALTER FUNCTION public.check_consensus_promotion() SET search_path = public, pg_temp;
ALTER FUNCTION public.auto_upvote_creator_suggestion() SET search_path = public, pg_temp;

-- Lock down EXECUTE grants on SECURITY DEFINER functions
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.log_itinerary_item_change() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_itinerary_item_promotion_before() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.check_consensus_promotion() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.auto_upvote_creator_suggestion() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.is_group_admin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_group_admin(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.is_group_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_group_member(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.is_plan_admin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_plan_admin(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.is_plan_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_plan_member(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.get_coming_soon_summary() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_coming_soon_summary() TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 11. Realtime: add group_invitations idempotently
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'group_invitations'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.group_invitations;
  END IF;
END; $$;

-- -----------------------------------------------------------------------------
-- 12. Storage buckets: enforce 5MB max size & image MIME allowlist + TO clause
-- -----------------------------------------------------------------------------
UPDATE storage.buckets
SET
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
WHERE id IN ('avatars', 'group_covers', 'group-covers', 'memories', 'profile-covers');

DROP POLICY IF EXISTS "Memories uploadable by authenticated users" ON storage.objects;
CREATE POLICY "Memories uploadable by authenticated users" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'memories');

DROP POLICY IF EXISTS "Avatars uploadable by authenticated users" ON storage.objects;
CREATE POLICY "Avatars uploadable by authenticated users" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'avatars');

DROP POLICY IF EXISTS "Group covers uploadable by authenticated users" ON storage.objects;
CREATE POLICY "Group covers uploadable by authenticated users" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'group_covers');

DROP POLICY IF EXISTS "Group-covers uploadable by authenticated users" ON storage.objects;
CREATE POLICY "Group-covers uploadable by authenticated users" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'group-covers');

DROP POLICY IF EXISTS "Profile covers uploadable by authenticated users" ON storage.objects;
CREATE POLICY "Profile covers uploadable by authenticated users" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'profile-covers');

-- -----------------------------------------------------------------------------
-- 13. Missing foreign-key & lookup indexes
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS friendships_addressee_id_idx ON public.friendships(addressee_id);
CREATE INDEX IF NOT EXISTS groups_created_by_idx ON public.groups(created_by);
CREATE INDEX IF NOT EXISTS group_members_user_id_idx ON public.group_members(user_id);
CREATE INDEX IF NOT EXISTS plans_group_id_idx ON public.plans(group_id);
CREATE INDEX IF NOT EXISTS plans_created_by_idx ON public.plans(created_by);
CREATE INDEX IF NOT EXISTS plans_share_token_idx ON public.plans(share_token);
CREATE INDEX IF NOT EXISTS itinerary_items_plan_id_idx ON public.itinerary_items(plan_id);
CREATE INDEX IF NOT EXISTS member_votes_plan_id_idx ON public.member_votes(plan_id);
CREATE INDEX IF NOT EXISTS member_votes_user_id_idx ON public.member_votes(user_id);
CREATE INDEX IF NOT EXISTS plan_expenses_plan_id_idx ON public.plan_expenses(plan_id);
CREATE INDEX IF NOT EXISTS plan_expenses_paid_by_idx ON public.plan_expenses(paid_by);
CREATE INDEX IF NOT EXISTS notification_log_plan_id_idx ON public.notification_log(plan_id);
CREATE INDEX IF NOT EXISTS notification_log_user_id_idx ON public.notification_log(user_id);
CREATE INDEX IF NOT EXISTS ai_conversations_user_id_idx ON public.ai_conversations(user_id);
CREATE INDEX IF NOT EXISTS ai_conversations_plan_id_idx ON public.ai_conversations(plan_id);
CREATE INDEX IF NOT EXISTS trip_memories_plan_id_idx ON public.trip_memories(plan_id);
CREATE INDEX IF NOT EXISTS trip_memories_user_id_idx ON public.trip_memories(user_id);
CREATE INDEX IF NOT EXISTS memory_likes_user_id_idx ON public.memory_likes(user_id);
CREATE INDEX IF NOT EXISTS plan_notification_preferences_user_id_idx ON public.plan_notification_preferences(user_id);
CREATE INDEX IF NOT EXISTS group_invitations_invitee_id_idx ON public.group_invitations(invitee_id);
CREATE INDEX IF NOT EXISTS group_invitations_invited_by_idx ON public.group_invitations(invited_by);
CREATE INDEX IF NOT EXISTS plan_activity_logs_plan_id_idx ON public.plan_activity_logs(plan_id);
CREATE INDEX IF NOT EXISTS plan_activity_logs_user_id_idx ON public.plan_activity_logs(user_id);

-- -----------------------------------------------------------------------------
-- 14. Data integrity CHECK constraints (NOT VALID so existing rows aren't blocked)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'plan_expenses_amount_positive'
      AND conrelid = 'public.plan_expenses'::regclass
  ) THEN
    ALTER TABLE public.plan_expenses
      ADD CONSTRAINT plan_expenses_amount_positive CHECK (amount > 0) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'plans_end_date_after_start_date'
      AND conrelid = 'public.plans'::regclass
  ) THEN
    ALTER TABLE public.plans
      ADD CONSTRAINT plans_end_date_after_start_date CHECK (
        end_date IS NULL OR start_date IS NULL OR end_date >= start_date
      ) NOT VALID;
  END IF;
END; $$;
