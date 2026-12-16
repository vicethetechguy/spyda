-- ============================================================================
-- The welcome tasks now pay 1,000 Spyda credits instead of 60.
--
-- The amount is the welcome_reward_credits setting from
-- 20261217000000_editable_task_rewards.sql (the admin can still change it on
-- the welcome reviews page). Claims already paid keep what they got; claims
-- approved from now on pay the new amount, from the admin wallet as before.
-- Safe to run again.
-- ============================================================================

insert into public.spyda_settings (key, int_value, updated_at)
values ('welcome_reward_credits', 1000, now())
on conflict (key) do update
  set int_value = excluded.int_value, updated_at = now();

-- The fallback, should the setting ever be missing.
create or replace function public.welcome_reward_credits()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select s.int_value from public.spyda_settings s where s.key = 'welcome_reward_credits'),
    1000
  );
$$;

revoke all on function public.welcome_reward_credits() from public;
grant execute on function public.welcome_reward_credits() to anon, authenticated;

notify pgrst, 'reload schema';
