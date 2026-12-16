-- ============================================================================
-- Only Spyda can change a wallet.
--
-- The "own row" update policy on public.profiles let a signed-in person
-- change ANY column of their own profile straight from the browser,
-- wallet_balance and spyda_token_balance included: anyone who knew how could
-- give themselves credits without paying.
--
-- From now on the app's signed-in users may write only the settings the app
-- itself saves (name, brand, avatar, their own AI keys). Every credit change
-- already runs through security-definer functions (redeem_coupon,
-- charge_download, the admin tools) or the server's service role, which these
-- grants do not touch, so nothing in the app changes.
--
-- Run after 20261218000000_protect_profiles_and_claude_key.sql. Safe to run
-- again.
-- ============================================================================

alter table public.profiles add column if not exists anthropic_key text;

-- Signed-in users: no blanket insert or update on profiles any more.
revoke insert, update on table public.profiles from authenticated;

-- What the Workspace settings screen saves, and nothing else. A missing
-- profile row (normally made by the sign-up trigger) can still be created,
-- but only with the plain profile fields: the wallet starts at its default.
-- Columns are granted only where they exist, so the grant never fails part way.
do $$
declare
  v_update text;
  v_insert text;
begin
  select string_agg(quote_ident(column_name), ', ') into v_update
    from information_schema.columns
   where table_schema = 'public' and table_name = 'profiles'
     and column_name in ('display_name', 'brand_name', 'avatar_url', 'openai_key', 'groq_key', 'anthropic_key', 'updated_at');
  select string_agg(quote_ident(column_name), ', ') into v_insert
    from information_schema.columns
   where table_schema = 'public' and table_name = 'profiles'
     and column_name in ('id', 'display_name', 'brand_name', 'avatar_url');
  if v_update is not null then
    execute format('grant update (%s) on table public.profiles to authenticated', v_update);
  end if;
  if v_insert is not null then
    execute format('grant insert (%s) on table public.profiles to authenticated', v_insert);
  end if;
end;
$$;

notify pgrst, 'reload schema';
