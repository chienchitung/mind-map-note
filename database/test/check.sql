-- Checks the rules in schema.sql on a throwaway database (see README.md).
-- Stops at the first broken rule.
\set ON_ERROR_STOP on
INSERT INTO neon_auth."user" VALUES
    ('00000000-0000-0000-0000-00000000000a', 'a@example.com'),
    ('00000000-0000-0000-0000-00000000000b', 'b@example.com');

DO $$
DECLARE
    a constant text := '00000000-0000-0000-0000-00000000000a';
    b constant text := '00000000-0000-0000-0000-00000000000b';
    t text;
    n int;
BEGIN
    SELECT string_agg(relname, ', ') INTO t FROM pg_class
        WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND NOT relrowsecurity;
    ASSERT t IS NULL, 'tables without row-level security: ' || t;

    SET LOCAL ROLE authenticated;
    FOREACH t IN ARRAY ARRAY[a, b] LOOP
        PERFORM set_config('test.user_id', t, true);
        INSERT INTO public.workspaces (data) VALUES (jsonb_build_object('owner', t));
        INSERT INTO public.workspace_images (image_id, data_url) VALUES ('i', t);
        INSERT INTO public.voice_transcripts (note_id, recorded_at, transcript) VALUES ('n', 1, t);
        INSERT INTO public.deleted_recordings (note_id, with_note) VALUES ('n', false);
        INSERT INTO public.user_settings (gemini_api_key) VALUES (t);
    END LOOP;

    -- Signed in as B: only B's rows, and no way to write A's.
    ASSERT (SELECT array_agg(user_id) FROM public.workspaces) = ARRAY[b], 'sees other notes';
    ASSERT (SELECT array_agg(user_id) FROM public.workspace_images) = ARRAY[b], 'sees other images';
    ASSERT (SELECT array_agg(user_id) FROM public.voice_transcripts) = ARRAY[b], 'sees other transcripts';
    ASSERT (SELECT array_agg(user_id) FROM public.deleted_recordings) = ARRAY[b], 'sees other deletions';
    ASSERT (SELECT array_agg(user_id) FROM public.user_settings) = ARRAY[b], 'sees other API keys';
    UPDATE public.workspaces SET data = '{}' WHERE user_id = a;
    GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, 'changed other notes';
    DELETE FROM public.user_settings WHERE user_id = a;
    GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, 'deleted other settings';
    BEGIN
        INSERT INTO public.workspace_images (user_id, image_id, data_url) VALUES (a, 'x', 'x');
        ASSERT false, 'wrote a row for someone else';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;

    -- Saving keeps the replaced copy, at most one an hour.
    UPDATE public.workspaces SET data = '{"v": 2}';
    UPDATE public.workspaces SET data = '{"v": 3}';
    ASSERT (SELECT array_agg(data->>'owner') FROM public.workspace_history) = ARRAY[b], 'history is wrong';
    BEGIN
        DELETE FROM public.workspace_history;
        ASSERT false, 'history can be deleted';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;

    -- ...and only the latest 30.
    RESET ROLE;
    DELETE FROM public.workspace_history;
    INSERT INTO public.workspace_history (user_id, data, saved_at)
        SELECT b, '{}', now() - i * interval '2 hours' FROM generate_series(1, 35) i;
    UPDATE public.workspaces SET updated_at = now() WHERE user_id = b;
    ASSERT (SELECT count(*) FROM public.workspace_history WHERE user_id = b) = 30, 'history is not trimmed to 30';

    -- Deleting the account removes B entirely and leaves A alone.
    SET LOCAL ROLE authenticated;
    PERFORM public.delete_my_account();
    PERFORM set_config('test.user_id', '', true);
    BEGIN
        PERFORM public.delete_my_account();
        ASSERT false, 'account deletion ran without signing in';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    ASSERT (SELECT count(*) FROM public.workspaces) = 0, 'rows visible without signing in';
    RESET ROLE;
    ASSERT (SELECT array_agg(id::text) FROM neon_auth."user") = ARRAY[a], 'wrong account deleted';
    ASSERT (SELECT array_agg(user_id) FROM (SELECT user_id FROM public.workspaces
        UNION ALL SELECT user_id FROM public.workspace_history
        UNION ALL SELECT user_id FROM public.workspace_images
        UNION ALL SELECT user_id FROM public.voice_transcripts
        UNION ALL SELECT user_id FROM public.deleted_recordings
        UNION ALL SELECT user_id FROM public.user_settings) r) = ARRAY[a, a, a, a, a], 'wrong rows deleted';
END $$;
\echo 'database checks passed'
