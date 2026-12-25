-- ============================================================================
-- Spyda Beta program
--
-- * A person needs a Spyda account with a confirmed email to join. Joining
--   puts 5,000 Spyda Credits in their wallet for the phase 1 test, by itself.
-- * There are 4 phases. The administrator sets what phases 2 to 4 pay, opens
--   them, and awards a tester when that tester has finished one.
-- * Every tester has an invite link. When someone new joins the program
--   through it, the tester who invited them gets 500 Spyda Credits. That is on
--   top of the usual refer a friend reward for a new account.
-- * The administrator gives ranks: Basic, Junior or Senior Tester.
-- * New features can be opened to Senior Testers first, then to everyone.
--
-- Each reward is paid once, whatever is clicked twice, and only these functions
-- can write any of it. Run after 20270101000000_referrals.sql. Safe to run again.
-- ============================================================================

-- ── 1. Tables ───────────────────────────────────────────────────────────────
create table if not exists public.beta_settings (
  id            boolean primary key default true check (id),
  joining_open  boolean not null default true
);
insert into public.beta_settings (id) values (true) on conflict (id) do nothing;

create table if not exists public.beta_phases (
  phase    smallint primary key check (phase between 1 and 4),
  credits  integer check (credits between 1 and 100000),
  is_open  boolean not null default false,
  check (credits is not null or not is_open)
);
insert into public.beta_phases (phase, credits, is_open)
values (1, 5000, true), (2, null, false), (3, null, false), (4, null, false)
on conflict (phase) do nothing;

create table if not exists public.beta_testers (
  user_id           uuid primary key references auth.users(id) on delete cascade,
  x_handle          text not null check (x_handle ~ '^[A-Za-z0-9_]{1,15}$'),
  track             text not null check (track in ('graphics', 'motion', 'video')),
  rank              text check (rank in ('basic', 'junior', 'senior')),
  removed           boolean not null default false,
  referred_by       uuid references auth.users(id) on delete set null,
  referral_credits  integer not null default 0,
  joined_at         timestamptz not null default now(),
  check (referred_by is null or referred_by <> user_id)
);
create unique index if not exists beta_testers_handle_idx on public.beta_testers(lower(x_handle));
create index if not exists beta_testers_referrer_idx on public.beta_testers(referred_by);

create table if not exists public.beta_phase_awards (
  user_id     uuid not null references public.beta_testers(user_id) on delete cascade,
  phase       smallint not null references public.beta_phases(phase),
  credits     integer not null,
  awarded_at  timestamptz not null default now(),
  primary key (user_id, phase)
);

create table if not exists public.early_features (
  key         text primary key check (key ~ '^[a-z0-9-]{2,40}$'),
  title       text not null check (char_length(btrim(title)) between 1 and 80),
  note        text not null default '' check (char_length(note) <= 300),
  path        text not null default '' check (path = '' or path ~ '^/[A-Za-z0-9]'),
  stage       text not null default 'hidden' check (stage in ('hidden', 'senior', 'everyone')),
  created_at  timestamptz not null default now()
);

alter table public.beta_settings enable row level security;
alter table public.beta_phases enable row level security;
alter table public.beta_testers enable row level security;
alter table public.beta_phase_awards enable row level security;
alter table public.early_features enable row level security;
revoke all on public.beta_settings, public.beta_phases, public.beta_testers, public.beta_phase_awards, public.early_features from anon, authenticated;

-- ── 2. Shared pieces ────────────────────────────────────────────────────────
create or replace function public.beta_referral_credits()
returns integer language sql immutable set search_path = public
as $$ select 500 $$;

-- Adds credits to a wallet; the history row is written by the trigger on profiles.
create or replace function public.beta_pay(p_user uuid, p_amount integer, p_description text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform set_config('spyda.credit_activity_type', 'earned', true);
  perform set_config('spyda.credit_activity_source', 'beta_program', true);
  perform set_config('spyda.credit_activity_description', p_description, true);
  update public.profiles
     set wallet_balance = coalesce(wallet_balance, 0) + p_amount
   where id = p_user;
  if not found then
    raise exception 'This account has no wallet yet. Open your workspace once, then try again.';
  end if;
  perform set_config('spyda.credit_activity_type', '', true);
  perform set_config('spyda.credit_activity_source', '', true);
  perform set_config('spyda.credit_activity_description', '', true);
end;
$$;
revoke all on function public.beta_pay(uuid, integer, text) from public, anon, authenticated;

create or replace function public.beta_require_admin()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not coalesce(public.is_spyda_admin(), false) then
    raise exception 'Only the Spyda administrator can do this.' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.beta_require_admin() from public, anon;

-- ── 3. What the beta page shows ─────────────────────────────────────────────
create or replace function public.beta_program()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'open', (select joining_open from public.beta_settings),
    'referral', public.beta_referral_credits(),
    'phases', (select jsonb_agg(jsonb_build_object('phase', p.phase, 'credits', p.credits, 'open', p.is_open) order by p.phase) from public.beta_phases p)
  );
$$;
revoke all on function public.beta_program() from public;
grant execute on function public.beta_program() to anon, authenticated;

-- The signed-in tester's own standing; null when they have not joined.
create or replace function public.my_beta()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'handle', t.x_handle,
    'track', t.track,
    'rank', t.rank,
    'removed', t.removed,
    'awards', coalesce((select jsonb_agg(jsonb_build_object('phase', a.phase, 'credits', a.credits) order by a.phase) from public.beta_phase_awards a where a.user_id = t.user_id), '[]'::jsonb),
    'invited', (select count(*) from public.beta_testers f where f.referred_by = t.user_id),
    'invite_credits', (select coalesce(sum(f.referral_credits), 0) from public.beta_testers f where f.referred_by = t.user_id)
  )
  from public.beta_testers t
  where t.user_id = auth.uid();
$$;
revoke all on function public.my_beta() from public, anon;
grant execute on function public.my_beta() to authenticated;

-- ── 4. Joining ──────────────────────────────────────────────────────────────
create or replace function public.join_beta(p_handle text, p_track text, p_code text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user      uuid := auth.uid();
  v_handle    text := regexp_replace(btrim(coalesce(p_handle, '')), '^@', '');
  v_code      text := upper(btrim(coalesce(p_code, '')));
  v_credits   integer;
  v_referrer  uuid;
  v_reward    integer := public.beta_referral_credits();
  v_email     text;
begin
  if v_user is null then
    raise exception 'Create your Spyda account first, then join the beta.' using errcode = '42501';
  end if;
  if exists (select 1 from public.beta_testers where user_id = v_user) then
    return public.my_beta();
  end if;
  select u.email into v_email from auth.users u where u.id = v_user and u.email_confirmed_at is not null;
  if not found then
    raise exception 'Confirm your email address first, then join the beta.';
  end if;
  if not (select joining_open from public.beta_settings) then
    raise exception 'The beta is not taking new testers right now.';
  end if;
  if v_handle !~ '^[A-Za-z0-9_]{1,15}$' then
    raise exception 'Enter a valid X handle.';
  end if;
  if p_track is null or p_track not in ('graphics', 'motion', 'video') then
    raise exception 'Pick what you will test.';
  end if;
  if exists (select 1 from public.beta_testers where lower(x_handle) = lower(v_handle) and user_id <> v_user) then
    raise exception 'That X account is already in the beta program.';
  end if;

  -- The beta link they opened, or else the invite their account was created with.
  if v_code <> '' then
    select c.user_id into v_referrer from public.referral_codes c where c.code = v_code;
  end if;
  if v_referrer is null then
    select r.referrer_id into v_referrer from public.referrals r where r.friend_id = v_user;
  end if;
  -- Only a tester in good standing earns for inviting, and never for themselves.
  select t.user_id into v_referrer from public.beta_testers t
   where t.user_id = v_referrer and t.user_id <> v_user and not t.removed;

  begin
    insert into public.beta_testers (user_id, x_handle, track, referred_by, referral_credits)
    values (v_user, v_handle, p_track, v_referrer, case when v_referrer is null then 0 else v_reward end)
    on conflict (user_id) do nothing;
  exception when unique_violation then
    raise exception 'That X account is already in the beta program.';
  end;
  -- A second tap that lost the race: the first one paid.
  if not found then
    return public.my_beta();
  end if;

  select p.credits into v_credits from public.beta_phases p where p.phase = 1 and p.is_open;
  if v_credits is not null then
    insert into public.beta_phase_awards (user_id, phase, credits) values (v_user, 1, v_credits);
    perform public.beta_pay(v_user, v_credits, 'Spyda Beta phase 1: ' || v_credits || ' Spyda credits');
  end if;
  if v_referrer is not null then
    perform public.beta_pay(v_referrer, v_reward, 'Spyda Beta invite: ' || v_reward || ' Spyda credits, a new tester joined');
  end if;

  insert into public.admin_notifications (event_type, title, message, actor_user_id, metadata)
  values ('beta_joined', 'New beta tester', coalesce(v_email, 'Someone') || ' joined as @' || v_handle, v_user,
          jsonb_build_object('track', p_track, 'x_handle', v_handle, 'invited', v_referrer is not null));
  return public.my_beta();
end;
$$;
revoke all on function public.join_beta(text, text, text) from public, anon;
grant execute on function public.join_beta(text, text, text) to authenticated;

-- ── 5. Early access ─────────────────────────────────────────────────────────
-- Senior Testers see a feature first; the administrator sees everything.
create or replace function public.my_features()
returns table (key text, title text, note text, path text, stage text)
language sql
stable
security definer
set search_path = public
as $$
  select f.key, f.title, f.note, f.path, f.stage
    from public.early_features f
   where f.stage = 'everyone'
      or (f.stage = 'senior' and exists (
            select 1 from public.beta_testers t
             where t.user_id = auth.uid() and t.rank = 'senior' and not t.removed))
      or public.is_spyda_admin()
   order by f.created_at desc;
$$;
revoke all on function public.my_features() from public, anon;
grant execute on function public.my_features() to authenticated;

-- ── 6. The administrator's tools ────────────────────────────────────────────
create or replace function public.admin_list_beta_testers()
returns table (
  user_id uuid, email text, x_handle text, track text, rank text, removed boolean, joined_at timestamptz,
  phases integer[], credits integer, invited integer, referred_by text, feedback integer
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  perform public.beta_require_admin();
  return query
    select t.user_id, coalesce(u.email, '')::text, t.x_handle, t.track, t.rank, t.removed, t.joined_at,
           coalesce((select array_agg(a.phase::integer order by a.phase) from public.beta_phase_awards a where a.user_id = t.user_id), '{}'::integer[]),
           (coalesce((select sum(a.credits) from public.beta_phase_awards a where a.user_id = t.user_id), 0)
             + coalesce((select sum(f.referral_credits) from public.beta_testers f where f.referred_by = t.user_id), 0))::integer,
           (select count(*) from public.beta_testers f where f.referred_by = t.user_id)::integer,
           (select r.x_handle from public.beta_testers r where r.user_id = t.referred_by),
           (select count(*) from public.beta_feedback b where b.user_id = t.user_id)::integer
      from public.beta_testers t
      left join auth.users u on u.id = t.user_id
     order by t.joined_at desc;
end;
$$;

create or replace function public.admin_set_beta_rank(p_user uuid, p_rank text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.beta_require_admin();
  update public.beta_testers set rank = nullif(p_rank, '') where user_id = p_user and not removed;
  if not found then raise exception 'That tester is not in the program.'; end if;
end;
$$;

create or replace function public.admin_award_beta_phase(p_user uuid, p_phase integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_credits integer;
begin
  perform public.beta_require_admin();
  if not exists (select 1 from public.beta_testers where user_id = p_user and not removed) then
    raise exception 'That tester is not in the program.';
  end if;
  select p.credits into v_credits from public.beta_phases p where p.phase = p_phase and p.is_open;
  if v_credits is null then
    raise exception 'Open phase % and set its credits first.', p_phase;
  end if;
  insert into public.beta_phase_awards (user_id, phase, credits)
  values (p_user, p_phase, v_credits)
  on conflict (user_id, phase) do nothing;
  if not found then return 0; end if;
  perform public.beta_pay(p_user, v_credits, 'Spyda Beta phase ' || p_phase || ': ' || v_credits || ' Spyda credits');
  return v_credits;
end;
$$;

create or replace function public.admin_set_beta_removed(p_user uuid, p_removed boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.beta_require_admin();
  update public.beta_testers set removed = p_removed where user_id = p_user;
  if not found then raise exception 'That tester is not in the program.'; end if;
end;
$$;

create or replace function public.admin_save_beta_phase(p_phase integer, p_credits integer, p_open boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.beta_require_admin();
  if p_open and p_credits is null then
    raise exception 'Set the credits before you open this phase.';
  end if;
  -- Phase 1 is what the page promises for joining; pause joining instead.
  if p_phase = 1 and not p_open then
    raise exception 'Phase 1 stays open. Pause joining to stop new testers.';
  end if;
  update public.beta_phases set credits = p_credits, is_open = p_open where phase = p_phase;
  if not found then raise exception 'There are 4 phases.'; end if;
end;
$$;

create or replace function public.admin_set_beta_joining(p_open boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.beta_require_admin();
  update public.beta_settings set joining_open = p_open where id;
end;
$$;

create or replace function public.admin_save_feature(p_key text, p_title text, p_note text, p_path text, p_stage text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.beta_require_admin();
  insert into public.early_features (key, title, note, path, stage)
  values (p_key, btrim(p_title), btrim(coalesce(p_note, '')), btrim(coalesce(p_path, '')), p_stage)
  on conflict (key) do update
    set title = excluded.title, note = excluded.note, path = excluded.path, stage = excluded.stage;
end;
$$;

create or replace function public.admin_delete_feature(p_key text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.beta_require_admin();
  delete from public.early_features where key = p_key;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'beta_require_admin()', 'admin_list_beta_testers()', 'admin_set_beta_rank(uuid, text)', 'admin_award_beta_phase(uuid, integer)',
    'admin_set_beta_removed(uuid, boolean)', 'admin_save_beta_phase(integer, integer, boolean)', 'admin_set_beta_joining(boolean)',
    'admin_save_feature(text, text, text, text, text)', 'admin_delete_feature(text)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;

notify pgrst, 'reload schema';

-- What you should see when it has worked.
select 'Phase ' || phase as beta_program, coalesce(credits || ' Spyda Credits', 'credits not set yet') as pays,
       case when is_open then 'open' else 'closed' end as status
  from public.beta_phases
union all
select 'Invite a tester', public.beta_referral_credits() || ' Spyda Credits', 'on'
order by 1;
