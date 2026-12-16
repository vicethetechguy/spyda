-- ============================================================================
-- Protect profiles, then add a person's own Claude API key.
--
-- 1. Row-level security was never switched on for public.profiles, so the
--    "own row" policies in 20260719000000 did nothing: anyone holding the
--    site's public (anon) key could read every profile, including the OpenAI
--    and Groq keys people saved in Workspace Preferences. Checked on
--    2026-12-14: an unsigned request returned a profile row.
--    Switching it on makes each account see and change only its own row,
--    which is all the app ever asks for. Admin screens use security-definer
--    functions and the server uses the service role, so neither is affected.
--    The sign-up trigger is security definer too, so new profiles still work.
--
-- 2. anthropic_key sits next to openai_key and groq_key under those same
--    policies. The app sends it on the requests that use Claude
--    (api/_claude.ts), and the server runs Claude on it instead of Spyda's key.
-- ============================================================================

alter table public.profiles enable row level security;

-- Signed-out visitors have no profile to see.
revoke all on table public.profiles from anon;

-- The own-row policies, restated so this file stands on its own.
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  with check (auth.uid() = id);

alter table public.profiles
  add column if not exists anthropic_key text;

notify pgrst, 'reload schema';
