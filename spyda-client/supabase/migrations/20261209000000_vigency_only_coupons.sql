-- ============================================================================
-- Vigency-only credit codes
--
-- Spyda accepts only credit codes that Vigency issued, and Spyda itself can no
-- longer create codes.
--
--   * coupons.issuer marks who issued each code. New codes can only be
--     'vigency'. Codes made earlier in Spyda's own Admin screen are kept, with
--     issuer 'spyda_admin', and can't be redeemed until someone decides what
--     to do with them (see the note at step 1).
--   * generate_coupon(p_credit_amount) can be called only with the
--     service_role key (Vigency's server). It makes a random SPYDA-XXXX-XXXX
--     code from a cryptographically secure source, for 1 to 1,000,000 credits.
--   * redeem_coupon(p_code) accepts a code only if it exists, was issued by
--     Vigency, is active and was never redeemed. It burns the code and credits
--     the wallet in one transaction, gives one generic message for every
--     failure, and allows at most 10 attempts per user per 15 minutes.
--
-- Run 'supabase/checks/01_coupons_report.sql' first and keep its output.
-- ============================================================================

create extension if not exists pgcrypto with schema extensions;

-- ── 1. Who issued each code ─────────────────────────────────────────────────
-- generate_coupon stores auth.uid() in created_by. Vigency's server calls it
-- with the service_role key, where auth.uid() is NULL, so codes with no
-- creator came from Vigency. Codes with a creator were made by a signed-in
-- user, which means Spyda's own Admin > Coupons screen.
--
-- NOTE: codes marked 'spyda_admin' are not deleted and their status is not
-- changed, but redeem_coupon rejects them. If some of them were sold to
-- customers, mark them as Vigency's on purpose, for example:
--   update public.coupons set issuer = 'vigency' where code in ('SPYDA-…');
alter table public.coupons add column if not exists issuer text;

update public.coupons
   set issuer = case when created_by is null then 'vigency' else 'spyda_admin' end
 where issuer is null;

alter table public.coupons alter column issuer set default 'vigency';
alter table public.coupons alter column issuer set not null;

alter table public.coupons drop constraint if exists coupons_issuer_check;
alter table public.coupons
  add constraint coupons_issuer_check
  check (issuer in ('vigency', 'spyda_admin'));

-- created_at already exists and serves as the issue time, so no issued_at
-- column is added.

-- New rows must be Vigency's. 'spyda_admin' exists only for the rows
-- backfilled above. A code's text and amount never change after it is issued,
-- and an issuer can only be changed to 'vigency'.
create or replace function public.coupons_guard_issuer()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'INSERT' then
    if new.issuer is distinct from 'vigency' then
      raise exception 'Only Vigency can issue Spyda credit codes.'
        using errcode = '42501';
    end if;
  else
    if new.code is distinct from old.code
       or new.credit_amount is distinct from old.credit_amount then
      raise exception 'A credit code''s text and amount cannot be changed.'
        using errcode = '42501';
    end if;
    if new.issuer is distinct from old.issuer and new.issuer <> 'vigency' then
      raise exception 'Only Vigency can issue Spyda credit codes.'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists coupons_guard_issuer on public.coupons;
create trigger coupons_guard_issuer
  before insert or update on public.coupons
  for each row execute function public.coupons_guard_issuer();

-- ── 2. Lock the table ───────────────────────────────────────────────────────
-- RLS is on with no policies, and anon and authenticated have no table
-- privileges, so a signed-in user can't read, insert, update or delete any
-- code directly. Codes are reached only through the functions below.
alter table public.coupons enable row level security;
revoke all on table public.coupons from public, anon, authenticated;
grant select, insert, update, delete on table public.coupons to service_role;

-- ── 3. generate_coupon: Vigency only ────────────────────────────────────────
-- Drop every overload, including the old generate_coupon(integer, text) that
-- let the admin pick a custom code.
do $$
declare
  v_function record;
begin
  for v_function in
    select pg_get_function_identity_arguments(p.oid) as args
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'generate_coupon'
  loop
    execute format('drop function public.generate_coupon(%s)', v_function.args);
  end loop;
end;
$$;

-- p_credit_amount is numeric so that 2.5 gets a clear message rather than a
-- type error. Over REST nothing changes: Vigency still sends
-- {"p_credit_amount": 1500} and gets back the coupons row (id, code,
-- credit_amount, status, created_at, issuer, ...).
create function public.generate_coupon(
  p_credit_amount numeric
) returns public.coupons
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  -- 32 characters with no 0/O/1/I. 256 is a multiple of 32, so taking a
  -- random byte modulo 32 keeps every character equally likely.
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_claims   jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  v_bytes    bytea;
  v_chars    text;
  v_coupon   public.coupons;
  v_try      integer := 0;
  i          integer;
begin
  -- Second lock behind the grants below: refuse browser roles outright.
  if coalesce(v_claims ->> 'role', '') in ('anon', 'authenticated') then
    raise exception 'Only Vigency can issue Spyda credit codes.'
      using errcode = '42501';
  end if;

  if p_credit_amount is null
     or p_credit_amount <> trunc(p_credit_amount)
     or p_credit_amount < 1
     or p_credit_amount > 1000000 then
    raise exception 'p_credit_amount must be a whole number from 1 to 1,000,000.'
      using errcode = '22023';
  end if;

  loop
    v_try := v_try + 1;
    v_bytes := extensions.gen_random_bytes(8);
    v_chars := '';
    for i in 0..7 loop
      v_chars := v_chars || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
    end loop;

    begin
      insert into public.coupons (code, credit_amount, status, issuer, created_by)
      values (
        'SPYDA-' || substr(v_chars, 1, 4) || '-' || substr(v_chars, 5, 4),
        p_credit_amount::integer,
        'active',
        'vigency',
        null
      )
      returning * into v_coupon;
      return v_coupon;
    exception when unique_violation then
      -- The code is already taken (the unique index on upper(code)). Try again.
      if v_try >= 10 then
        raise exception 'Could not create a unique code. Please try again.';
      end if;
    end;
  end loop;
end;
$$;

revoke all on function public.generate_coupon(numeric) from public, anon, authenticated;
grant execute on function public.generate_coupon(numeric) to service_role;

-- ── 4. Redeem attempts (rate limit) ─────────────────────────────────────────
create table if not exists public.coupon_redeem_attempts (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references auth.users(id) on delete cascade,
  attempted_at  timestamptz not null default now(),
  succeeded     boolean not null default false
);

create index if not exists coupon_redeem_attempts_user_time_idx
  on public.coupon_redeem_attempts (user_id, attempted_at desc);

alter table public.coupon_redeem_attempts enable row level security;
revoke all on table public.coupon_redeem_attempts from public, anon, authenticated;

-- ── 5. redeem_coupon: Vigency codes only, once ──────────────────────────────
-- Failures return ok = false rather than raising an error, so the attempt row
-- survives and counts toward the limit. Signing out is the only case that
-- still raises.
drop function if exists public.redeem_coupon(text);
create function public.redeem_coupon(
  p_code text
) returns table (
  ok            boolean,
  message       text,
  credit_amount integer,
  new_balance   integer
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
#variable_conflict use_column
declare
  v_uid       uuid := auth.uid();
  v_code      text := upper(btrim(coalesce(p_code, '')));
  v_recent    integer;
  v_attempt   bigint;
  v_amount    integer;
  v_burned    text;
  v_balance   integer;
begin
  if v_uid is null then
    raise exception 'You must be signed in to redeem a code.'
      using errcode = '28000';
  end if;

  -- One redeem at a time per user, so parallel requests can't slip past the
  -- limit.
  perform pg_advisory_xact_lock(hashtextextended('spyda.redeem:' || v_uid::text, 0));

  delete from public.coupon_redeem_attempts a
   where a.user_id = v_uid and a.attempted_at < now() - interval '1 day';

  select count(*) into v_recent
    from public.coupon_redeem_attempts a
   where a.user_id = v_uid and a.attempted_at > now() - interval '15 minutes';

  if v_recent >= 10 then
    return query select false,
      'Too many attempts. Please wait 15 minutes and try again.'::text,
      null::integer, null::integer;
    return;
  end if;

  insert into public.coupon_redeem_attempts (user_id)
  values (v_uid)
  returning id into v_attempt;

  -- The check and the burn are one statement. Two requests with the same code
  -- queue on the row lock, and the second finds status = 'redeemed' and
  -- matches nothing.
  update public.coupons c
     set status = 'redeemed',
         redeemed_by = v_uid,
         redeemed_at = now()
   where upper(c.code) = v_code
     and c.issuer = 'vigency'
     and c.status = 'active'
     and c.redeemed_at is null
     and c.redeemed_by is null
  returning c.credit_amount, c.code into v_amount, v_burned;

  if v_burned is null then
    return query select false,
      'This code isn''t valid or has already been used'::text,
      null::integer, null::integer;
    return;
  end if;

  insert into public.profiles (id, wallet_balance)
  values (v_uid, 0)
  on conflict (id) do nothing;

  perform set_config('spyda.credit_activity_type', 'funded', true);
  perform set_config('spyda.credit_activity_source', 'coupon', true);
  perform set_config('spyda.credit_activity_description', 'Redeemed code ' || v_burned, true);

  update public.profiles p
     set wallet_balance = coalesce(p.wallet_balance, 0) + v_amount
   where p.id = v_uid
  returning p.wallet_balance into v_balance;

  update public.coupon_redeem_attempts a
     set succeeded = true
   where a.id = v_attempt;

  return query select true, 'Credits added'::text, v_amount, v_balance;
end;
$$;

revoke all on function public.redeem_coupon(text) from public, anon;
grant execute on function public.redeem_coupon(text) to authenticated;

-- ── 6. Admin list shows the issuer (read only, admin only) ──────────────────
drop function if exists public.admin_list_coupons();
create function public.admin_list_coupons()
returns table (
  id uuid,
  code text,
  credit_amount integer,
  status text,
  issuer text,
  redeemed_by uuid,
  redeemed_email text,
  redeemed_at timestamptz,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
begin
  if not public.is_spyda_admin() then
    raise exception 'Only the Spyda administrator can view credit codes.'
      using errcode = '42501';
  end if;

  return query
    select c.id, c.code, c.credit_amount, c.status::text, c.issuer,
           c.redeemed_by, u.email::text, c.redeemed_at, c.created_at
      from public.coupons c
      left join auth.users u on u.id = c.redeemed_by
     order by c.created_at desc;
end;
$$;

revoke all on function public.admin_list_coupons() from public, anon;
grant execute on function public.admin_list_coupons() to authenticated;

notify pgrst, 'reload schema';
