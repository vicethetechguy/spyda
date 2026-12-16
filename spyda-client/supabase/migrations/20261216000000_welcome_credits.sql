-- ============================================================================
-- Welcome credits: every new account starts with 1,000 Spyda credits so people
-- can try the platform before they pay.
--
-- - The sign-up trigger opens the wallet at 1,000 instead of 0 and records
--   `welcome_credits` on the profile, which the app reads to show the welcome
--   card. Accounts that already exist are not changed.
-- - The gift is written to the credit history as "earned", so it appears in
--   the wallet's activity like any other credit.
-- - It is given once: the profile insert does nothing if the row exists, and
--   the history row is only written when the profile was really created.
-- ============================================================================

alter table public.profiles
  add column if not exists welcome_credits integer not null default 0;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_gift constant integer := 1000;
  v_created boolean;
begin
  insert into public.profiles (id, wallet_balance, welcome_credits)
  values (new.id, v_gift, v_gift)
  on conflict (id) do nothing;
  v_created := found;

  if v_created then
    insert into public.credit_transactions (
      user_id, activity_type, source, description, amount, balance_after
    ) values (
      new.id, 'earned', 'welcome_gift', 'Welcome gift: 1,000 Spyda credits to try Spyda', v_gift, v_gift
    );
  end if;

  return new;
end;
$$;

-- The trigger itself is unchanged; recreated so this file stands on its own.
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
