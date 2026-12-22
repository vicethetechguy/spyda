-- ============================================================================
-- Sign-up gift and refer a friend
--
-- 1. Every new account starts with 1,000 Spyda Credits. Already set up by
--    20261216000000_welcome_credits.sql; restated here, unchanged, so running
--    this one script is enough.
-- 2. Every person has an invite link. A friend who signs up through it gets
--    the 1,000 above, and the person who invited them gets 100 Spyda Credits
--    once the friend's email address is confirmed.
--
-- The app sends the code with the sign-up (raw_user_meta_data.referral_code).
-- Each friend counts once, only when the account is created, and only these
-- functions can write a referral. A problem with a referral never stops
-- someone from signing up. Accounts that already exist are not changed.
-- Safe to run again.
-- ============================================================================

-- ── 1. The sign-up gift ─────────────────────────────────────────────────────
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

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ── 2. Invite codes and who invited whom ────────────────────────────────────
create table if not exists public.referral_codes (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  code        text not null unique check (code ~ '^[A-Z0-9]{8}$'),
  created_at  timestamptz not null default now()
);

create table if not exists public.referrals (
  friend_id    uuid primary key references auth.users(id) on delete cascade,
  referrer_id  uuid not null references auth.users(id) on delete cascade,
  credits      integer not null default 0,
  created_at   timestamptz not null default now(),
  paid_at      timestamptz,
  check (friend_id <> referrer_id)
);
create index if not exists referrals_referrer_idx on public.referrals(referrer_id);

-- Nobody reads or writes these directly; the app uses my_referral().
alter table public.referral_codes enable row level security;
alter table public.referrals enable row level security;
revoke all on public.referral_codes, public.referrals from anon, authenticated;

-- What the person who invites gets, in one place.
create or replace function public.referral_reward_credits()
returns integer language sql immutable set search_path = public
as $$ select 100 $$;

-- ── 3. Record the invite at sign-up, pay it when the email is confirmed ─────
create or replace function public.handle_referral()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code      text;
  v_referrer  uuid;
  v_reward    integer := public.referral_reward_credits();
begin
  if tg_op = 'INSERT' then
    v_code := upper(btrim(coalesce(new.raw_user_meta_data->>'referral_code', '')));
    if v_code = '' then return new; end if;
    insert into public.referrals (friend_id, referrer_id)
    select new.id, c.user_id
      from public.referral_codes c
     where c.code = v_code and c.user_id <> new.id
    on conflict (friend_id) do nothing;
  end if;

  if new.email_confirmed_at is null then return new; end if;

  update public.referrals
     set paid_at = now(), credits = v_reward
   where friend_id = new.id and paid_at is null
  returning referrer_id into v_referrer;
  if v_referrer is null then return new; end if;

  -- The wallet history row is written by the trigger on profiles.
  perform set_config('spyda.credit_activity_type', 'earned', true);
  perform set_config('spyda.credit_activity_source', 'referral', true);
  perform set_config('spyda.credit_activity_description',
    'Refer a friend: ' || v_reward || ' Spyda credits, your friend joined', true);
  update public.profiles
     set wallet_balance = coalesce(wallet_balance, 0) + v_reward
   where id = v_referrer;
  if not found then
    raise exception 'The referrer has no wallet.';
  end if;
  perform set_config('spyda.credit_activity_type', '', true);
  perform set_config('spyda.credit_activity_source', '', true);
  perform set_config('spyda.credit_activity_description', '', true);
  return new;
exception when others then
  raise warning 'Referral not recorded for %: %', new.id, sqlerrm;
  return new;
end;
$$;
revoke all on function public.handle_referral() from public, anon, authenticated;

drop trigger if exists on_auth_user_referral on auth.users;
create trigger on_auth_user_referral
  after insert on auth.users
  for each row execute function public.handle_referral();

drop trigger if exists on_auth_user_referral_confirmed on auth.users;
create trigger on_auth_user_referral_confirmed
  after update of email_confirmed_at on auth.users
  for each row
  when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
  execute function public.handle_referral();

-- ── 4. The signed-in person's own code and results ──────────────────────────
create or replace function public.my_referral()
returns table (code text, joined integer, waiting integer, earned integer, reward integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_code text;
begin
  if v_user is null then
    raise exception 'Sign in to invite friends.' using errcode = '42501';
  end if;
  select c.code into v_code from public.referral_codes c where c.user_id = v_user;
  while v_code is null loop
    insert into public.referral_codes (user_id, code)
    values (v_user, upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)))
    on conflict do nothing;
    select c.code into v_code from public.referral_codes c where c.user_id = v_user;
  end loop;
  return query
    select v_code,
           (count(r.friend_id) filter (where r.paid_at is not null))::integer,
           (count(r.friend_id) filter (where r.paid_at is null))::integer,
           coalesce(sum(r.credits), 0)::integer,
           public.referral_reward_credits()
      from public.referrals r where r.referrer_id = v_user;
end;
$$;
revoke all on function public.my_referral() from public, anon;
grant execute on function public.my_referral() to authenticated;

notify pgrst, 'reload schema';

-- What you should see when it has worked.
select 'Sign-up gift: 1,000 Spyda Credits' as reward, 'on' as status
union all
select 'Refer a friend: ' || public.referral_reward_credits() || ' Spyda Credits', 'on';
