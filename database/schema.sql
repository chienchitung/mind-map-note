-- MindMapNote cloud database (Neon Postgres).
--
-- The whole structure behind sign-in and cloud backup: run it on a new Neon
-- database to rebuild everything except the data. It can be run again on a
-- database that already has it; it never drops a table or deletes a row.
--
-- Neon provides two things it relies on, so turn these on first:
--   Neon Auth  the neon_auth schema, with the accounts
--   Data API   the "authenticated" role and auth.user_id(), the id of the
--              signed-in person making the request
--
-- After changing the structure: update this file in the same commit, and
-- refresh the Data API's schema cache in the Neon Console.
--
-- Neon's setup lets signed-in people read and write any NEW table by
-- default, so a table must get row-level security in the same step that
-- creates it. database/test/check.sql fails if one doesn't have it.

BEGIN;

GRANT USAGE ON SCHEMA public TO authenticated;

-- The current notes and folders, one row per person: { tree, notes }.
CREATE TABLE IF NOT EXISTS public.workspaces (
    user_id    text        NOT NULL DEFAULT auth.user_id(),
    data       jsonb       NOT NULL,
    note_count integer     NOT NULL DEFAULT 0,
    device     text,
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT workspaces_pkey PRIMARY KEY (user_id)
);

-- Earlier copies of that row, written only by the trigger below.
CREATE TABLE IF NOT EXISTS public.workspace_history (
    id         bigint      GENERATED ALWAYS AS IDENTITY,
    user_id    text        NOT NULL,
    data       jsonb       NOT NULL,
    note_count integer     NOT NULL DEFAULT 0,
    device     text,
    saved_at   timestamptz NOT NULL,
    CONSTRAINT workspace_history_pkey PRIMARY KEY (id)
);
CREATE INDEX IF NOT EXISTS workspace_history_user_idx
    ON public.workspace_history (user_id, saved_at DESC);

-- Images used in notes, as data URLs.
CREATE TABLE IF NOT EXISTS public.workspace_images (
    user_id    text        NOT NULL DEFAULT auth.user_id(),
    image_id   text        NOT NULL,
    data_url   text        NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT workspace_images_pkey PRIMARY KEY (user_id, image_id)
);

-- Voice-note transcripts. The audio itself stays on the device.
CREATE TABLE IF NOT EXISTS public.voice_transcripts (
    user_id                text        NOT NULL DEFAULT auth.user_id(),
    note_id                text        NOT NULL,
    recorded_at            bigint      NOT NULL,
    transcript             text        NOT NULL,
    timestamped_transcript text        NOT NULL DEFAULT '',
    audio_bytes            bigint      NOT NULL DEFAULT 0,
    device                 text,
    updated_at             timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT voice_transcripts_pkey PRIMARY KEY (user_id, note_id)
);

-- Recordings deleted on one device, so the person's other devices delete
-- theirs too. with_note: deleted along with its note.
CREATE TABLE IF NOT EXISTS public.deleted_recordings (
    user_id    text        NOT NULL DEFAULT auth.user_id(),
    note_id    text        NOT NULL,
    with_note  boolean     NOT NULL,
    deleted_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT deleted_recordings_pkey PRIMARY KEY (user_id, note_id)
);

-- The person's own AI keys, transcription language, appearance and last
-- opened note. The keys are
-- stored encrypted ("sealed:…", by api/settings.ts), with a key only the
-- site's server has.
CREATE TABLE IF NOT EXISTS public.user_settings (
    user_id                text        NOT NULL DEFAULT auth.user_id(),
    gemini_api_key         text        NOT NULL DEFAULT '',
    groq_api_key           text        NOT NULL DEFAULT '',
    transcription_language text        NOT NULL DEFAULT 'auto',
    updated_at             timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT user_settings_pkey PRIMARY KEY (user_id)
);
-- Light, dark or automatic; empty until chosen.
ALTER TABLE public.user_settings ADD COLUMN IF NOT EXISTS theme text NOT NULL DEFAULT ''
    CONSTRAINT user_settings_theme_check CHECK (theme IN ('', 'auto', 'light', 'dark'));
-- The note opened last on any device; empty until one is. It may since have
-- been deleted.
ALTER TABLE public.user_settings ADD COLUMN IF NOT EXISTS last_note_id text NOT NULL DEFAULT '';

-- The account's link to its owner's Google Drive (api/drive.ts). The token is
-- encrypted with a key only the site's server has.
CREATE TABLE IF NOT EXISTS public.drive_links (
    user_id       text        NOT NULL DEFAULT auth.user_id(),
    refresh_token text        NOT NULL,
    email         text        NOT NULL DEFAULT '',
    updated_at    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT drive_links_pkey PRIMARY KEY (user_id)
);

-- Everyone reaches only their own rows; history is read-only.
ALTER TABLE public.workspaces        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_images  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voice_transcripts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deleted_recordings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.drive_links       ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.workspaces, public.workspace_history, public.workspace_images,
    public.voice_transcripts, public.deleted_recordings, public.user_settings,
    public.drive_links FROM PUBLIC, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workspaces, public.workspace_images,
    public.voice_transcripts, public.deleted_recordings, public.user_settings,
    public.drive_links TO authenticated;
GRANT SELECT ON public.workspace_history TO authenticated;

DROP POLICY IF EXISTS workspaces_own ON public.workspaces;
CREATE POLICY workspaces_own ON public.workspaces FOR ALL TO authenticated
    USING (auth.user_id() = user_id) WITH CHECK (auth.user_id() = user_id);

DROP POLICY IF EXISTS workspace_history_read_own ON public.workspace_history;
CREATE POLICY workspace_history_read_own ON public.workspace_history FOR SELECT TO authenticated
    USING (auth.user_id() = user_id);

DROP POLICY IF EXISTS workspace_images_own ON public.workspace_images;
CREATE POLICY workspace_images_own ON public.workspace_images FOR ALL TO authenticated
    USING (auth.user_id() = user_id) WITH CHECK (auth.user_id() = user_id);

DROP POLICY IF EXISTS voice_transcripts_own ON public.voice_transcripts;
CREATE POLICY voice_transcripts_own ON public.voice_transcripts FOR ALL TO authenticated
    USING (auth.user_id() = user_id) WITH CHECK (auth.user_id() = user_id);

DROP POLICY IF EXISTS deleted_recordings_own ON public.deleted_recordings;
CREATE POLICY deleted_recordings_own ON public.deleted_recordings FOR ALL TO authenticated
    USING (auth.user_id() = user_id) WITH CHECK (auth.user_id() = user_id);

DROP POLICY IF EXISTS user_settings_own ON public.user_settings;
CREATE POLICY user_settings_own ON public.user_settings FOR ALL TO authenticated
    USING (auth.user_id() = user_id) WITH CHECK (auth.user_id() = user_id);

DROP POLICY IF EXISTS drive_links_own ON public.drive_links;
CREATE POLICY drive_links_own ON public.drive_links FOR ALL TO authenticated
    USING (auth.user_id() = user_id) WITH CHECK (auth.user_id() = user_id);

-- Before each save, keeps the copy being replaced, and stamps the new one.
-- The app compares updated_at to notice a save from another device.
CREATE OR REPLACE FUNCTION public.archive_workspace()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Keep at most one archived copy per hour, and the latest 30 per user.
  IF NOT EXISTS (SELECT 1 FROM workspace_history WHERE user_id = OLD.user_id AND saved_at > now() - interval '1 hour') THEN
    INSERT INTO workspace_history (user_id, data, note_count, device, saved_at)
    VALUES (OLD.user_id, OLD.data, OLD.note_count, OLD.device, OLD.updated_at);
    DELETE FROM workspace_history WHERE user_id = OLD.user_id AND id NOT IN (
      SELECT id FROM workspace_history WHERE user_id = OLD.user_id ORDER BY saved_at DESC LIMIT 30);
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.archive_workspace() FROM PUBLIC, authenticated;

CREATE OR REPLACE TRIGGER workspaces_archive
    BEFORE UPDATE ON public.workspaces
    FOR EACH ROW EXECUTE FUNCTION public.archive_workspace();

-- "Delete account" in the app.
CREATE OR REPLACE FUNCTION public.delete_my_account()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE uid text := auth.user_id();
BEGIN
  -- Only ever the signed-in caller's own account: there is no parameter.
  IF uid IS NULL OR uid = '' THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.workspace_history WHERE user_id = uid;
  DELETE FROM public.workspaces WHERE user_id = uid;
  DELETE FROM public.workspace_images WHERE user_id = uid;
  DELETE FROM public.voice_transcripts WHERE user_id = uid;
  DELETE FROM public.deleted_recordings WHERE user_id = uid;
  DELETE FROM public.user_settings WHERE user_id = uid;
  DELETE FROM public.drive_links WHERE user_id = uid;
  -- Sessions and linked Google/email logins go with it (ON DELETE CASCADE).
  DELETE FROM neon_auth."user" WHERE id = uid::uuid;
END;
$function$;
REVOKE ALL ON FUNCTION public.delete_my_account() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_my_account() TO authenticated;

COMMIT;
