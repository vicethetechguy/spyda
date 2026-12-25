-- ============================================================================
-- Spyda Beta: a tester shares one post on X, and is accepted from it
--
-- Joining is now: pick what to test, share one post on X, send its link. The
-- administrator opens the post, looks at its views and likes to see that the
-- X account is real and active, and accepts or declines.
--
-- The 5,000 phase 1 credits, and the 500 for the tester who invited them, are
-- paid when the tester is ACCEPTED, not when they sign up. Everyone who had
-- already joined before this script stays accepted and keeps their credits.
--
-- Run after 20270104000000_beta_program.sql. Safe to run again.
-- ============================================================================

-- ── 1. Where a tester stands ────────────────────────────────────────────────
-- posting: still has to share · review: sent the post · accepted · declined.
alter table public.beta_testers add column if not exists status text not null default 'accepted'
  check (status in ('posting', 'review', 'accepted', 'declined'));
alter table public.beta_testers alter column status set default 'posting';
alter table public.beta_testers add column if not exists post_id text;
alter table public.beta_testers add column if not exists post_url text;
alter table public.beta_testers add column if not exists posted_at timestamptz;
alter table public.beta_testers add column if not exists review_note text not null default '' check (char_length(review_note) <= 300);

-- One post counts for one person. A handle is taken only once its owner has
-- sent a post from it, so nobody can hold someone else's name.
create unique index if not exists beta_testers_post_idx on public.beta_testers(post_id);
drop index if exists public.beta_testers_handle_idx;
create unique index if not exists beta_testers_proven_handle_idx
  on public.beta_testers(lower(x_handle)) where status in ('review', 'accepted');

-- ── 2. The tester's own standing ────────────────────────────────────────────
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
    'status', t.status,
    'post_url', t.post_url,
    'note', t.review_note,
    'rank', t.rank,
    'removed', t.removed,
    'awards', coalesce((select jsonb_agg(jsonb_build_object('phase', a.phase, 'credits', a.credits) order by a.phase) from public.beta_phase_awards a where a.user_id = t.user_id), '[]'::jsonb),
    'invited', (select count(*) from public.beta_testers f where f.referred_by = t.user_id and f.status = 'accepted'),
    'invite_credits', (select coalesce(sum(f.referral_credits), 0) from public.beta_testers f where f.referred_by = t.user_id)
  )
  from public.beta_testers t
  where t.user_id = auth.uid();
$$;

-- ── 3. Joining: nothing is paid yet ─────────────────────────────────────────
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
  v_status    text;
  v_referrer  uuid;
begin
  if v_user is null then
    raise exception 'Create your Spyda account first, then join the beta.' using errcode = '42501';
  end if;
  -- Until the post is sent, the handle and the track can still be changed.
  select status into v_status from public.beta_testers where user_id = v_user;
  if v_status in ('review', 'accepted') then
    return public.my_beta();
  end if;
  if not exists (select 1 from auth.users u where u.id = v_user and u.email_confirmed_at is not null) then
    raise exception 'Confirm your email address first, then join the beta.';
  end if;
  if v_status is null and not (select joining_open from public.beta_settings) then
    raise exception 'The beta is not taking new testers right now.';
  end if;
  if v_handle !~ '^[A-Za-z0-9_]{1,15}$' then
    raise exception 'Enter a valid X handle.';
  end if;
  if p_track is null or p_track not in ('graphics', 'motion', 'video') then
    raise exception 'Pick what you will test.';
  end if;
  if exists (select 1 from public.beta_testers
              where lower(x_handle) = lower(v_handle) and user_id <> v_user and status in ('review', 'accepted')) then
    raise exception 'That X account is already in the beta program.';
  end if;

  -- The beta link they opened, or else the invite their account was created with.
  if v_code <> '' then
    select c.user_id into v_referrer from public.referral_codes c where c.code = v_code;
  end if;
  if v_referrer is null then
    select r.referrer_id into v_referrer from public.referrals r where r.friend_id = v_user;
  end if;
  select t.user_id into v_referrer from public.beta_testers t
   where t.user_id = v_referrer and t.user_id <> v_user and not t.removed;

  insert into public.beta_testers as b (user_id, x_handle, track, referred_by, status)
  values (v_user, v_handle, p_track, v_referrer, 'posting')
  on conflict (user_id) do update
    set x_handle = excluded.x_handle, track = excluded.track,
        referred_by = coalesce(b.referred_by, excluded.referred_by)
    where b.status in ('posting', 'declined');
  return public.my_beta();
end;
$$;

-- ── 4. Sending the post ─────────────────────────────────────────────────────
create or replace function public.submit_beta_post(p_url text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row    public.beta_testers;
  v_parts  text[];
  v_email  text;
begin
  select * into v_row from public.beta_testers where user_id = auth.uid() for update;
  if not found or v_row.removed then
    raise exception 'Join the beta first, then send your post.' using errcode = '42501';
  end if;
  if v_row.status in ('review', 'accepted') then
    return public.my_beta();
  end if;
  v_parts := regexp_match(btrim(coalesce(p_url, '')), '^(?:https?://)?(?:www\.|mobile\.)?(?:x|twitter)\.com/([A-Za-z0-9_]{1,15}|i/web)/status(?:es)?/([0-9]{5,25})(?:[/?#].*)?$', 'i');
  if v_parts is null then
    raise exception 'That is not a link to a post on X. Open your post, tap Share, then Copy link.';
  end if;
  if lower(v_parts[1]) not in ('i', 'i/web') and lower(v_parts[1]) <> lower(v_row.x_handle) then
    raise exception 'That post is from @%, but you joined as @%.', v_parts[1], v_row.x_handle;
  end if;
  begin
    update public.beta_testers
       set status = 'review', post_id = v_parts[2], posted_at = now(), review_note = '',
           post_url = 'https://x.com/' || x_handle || '/status/' || v_parts[2]
     where user_id = v_row.user_id;
  exception when unique_violation then
    raise exception 'That post or X account was already used to join the beta.';
  end;

  select u.email into v_email from auth.users u where u.id = v_row.user_id;
  insert into public.admin_notifications (event_type, title, message, actor_user_id, metadata)
  values ('beta_joined', 'Beta post to check', coalesce(v_email, 'Someone') || ' shared a post as @' || v_row.x_handle, v_row.user_id,
          jsonb_build_object('track', v_row.track, 'x_handle', v_row.x_handle, 'post_id', v_parts[2]));
  return public.my_beta();
end;
$$;
revoke all on function public.submit_beta_post(text) from public, anon;
grant execute on function public.submit_beta_post(text) to authenticated;

-- ── 5. Accepting: this is when credits are paid, once ───────────────────────
create or replace function public.admin_review_beta(p_user uuid, p_accept boolean, p_note text default '')
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row      public.beta_testers;
  v_credits  integer;
  v_reward   integer := public.beta_referral_credits();
  v_pair     record;
begin
  perform public.beta_require_admin();
  select * into v_row from public.beta_testers where user_id = p_user for update;
  if not found or v_row.removed then
    raise exception 'That tester is not in the program.';
  end if;
  if v_row.status = 'accepted' then
    if p_accept then return; end if;
    raise exception 'That tester is already accepted. Remove them instead.';
  end if;
  if v_row.post_id is null or v_row.status = 'posting' then
    raise exception 'They have not sent a post yet.';
  end if;

  if not coalesce(p_accept, false) then
    -- They can share again and send a new link.
    update public.beta_testers
       set status = 'declined', review_note = left(btrim(coalesce(p_note, '')), 300)
     where user_id = p_user;
    return;
  end if;

  begin
    update public.beta_testers set status = 'accepted', review_note = '' where user_id = p_user;
  exception when unique_violation then
    raise exception 'That X account is already in the beta program.';
  end;

  select p.credits into v_credits from public.beta_phases p where p.phase = 1;
  insert into public.beta_phase_awards (user_id, phase, credits) values (p_user, 1, v_credits)
  on conflict (user_id, phase) do nothing;
  if found then
    perform public.beta_pay(p_user, v_credits, 'Spyda Beta phase 1: ' || v_credits || ' Spyda credits');
  end if;

  -- Invites pay once both people are accepted, whichever of them comes second.
  for v_pair in
    select f.user_id as friend, r.user_id as referrer
      from public.beta_testers f
      join public.beta_testers r on r.user_id = f.referred_by
     where (f.user_id = p_user or r.user_id = p_user)
       and f.status = 'accepted' and r.status = 'accepted'
       and not f.removed and not r.removed and f.referral_credits = 0
  loop
    update public.beta_testers set referral_credits = v_reward where user_id = v_pair.friend and referral_credits = 0;
    if found then
      perform public.beta_pay(v_pair.referrer, v_reward, 'Spyda Beta invite: ' || v_reward || ' Spyda credits, a new tester was accepted');
    end if;
  end loop;
end;
$$;
revoke all on function public.admin_review_beta(uuid, boolean, text) from public, anon;
grant execute on function public.admin_review_beta(uuid, boolean, text) to authenticated;

-- ── 6. Ranks and phases are for accepted testers only ───────────────────────
create or replace function public.beta_accepted_only()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not exists (select 1 from public.beta_testers where user_id = new.user_id and status = 'accepted') then
    raise exception 'Accept this tester first.';
  end if;
  return new;
end;
$$;
drop trigger if exists beta_awards_accepted_only on public.beta_phase_awards;
create trigger beta_awards_accepted_only before insert on public.beta_phase_awards
  for each row execute function public.beta_accepted_only();
drop trigger if exists beta_rank_accepted_only on public.beta_testers;
create trigger beta_rank_accepted_only before update of rank on public.beta_testers
  for each row when (new.rank is not null) execute function public.beta_accepted_only();

drop function if exists public.admin_list_beta_testers();
create function public.admin_list_beta_testers()
returns table (
  user_id uuid, email text, x_handle text, track text, rank text, removed boolean, joined_at timestamptz,
  phases integer[], credits integer, invited integer, referred_by text, feedback integer,
  status text, post_url text, posted_at timestamptz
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
           (select count(*) from public.beta_testers f where f.referred_by = t.user_id and f.status = 'accepted')::integer,
           (select r.x_handle from public.beta_testers r where r.user_id = t.referred_by),
           (select count(*) from public.beta_feedback b where b.user_id = t.user_id)::integer,
           t.status, t.post_url, t.posted_at
      from public.beta_testers t
      left join auth.users u on u.id = t.user_id
     order by t.joined_at desc;
end;
$$;
revoke all on function public.admin_list_beta_testers() from public, anon;
grant execute on function public.admin_list_beta_testers() to authenticated;

notify pgrst, 'reload schema';

-- What you should see when it has worked.
select 'Beta post check is on' as beta_program,
       count(*) filter (where status = 'accepted') as accepted_testers,
       count(*) filter (where status = 'review') as posts_to_check
  from public.beta_testers;
