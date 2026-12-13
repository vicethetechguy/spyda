-- ============================================================================
-- Beta feedback
--
-- Testers press F anywhere in the app to send a quick note about what they are
-- doing. Each note keeps the page, the tool in use and a mood, and raises an
-- admin notification so the administrator sees it straight away.
-- ============================================================================

create table if not exists public.beta_feedback (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind        text not null default 'idea' check (kind in ('idea', 'bug', 'love', 'confusing')),
  mood        smallint check (mood between 1 and 5),
  message     text not null check (char_length(btrim(message)) between 1 and 4000),
  area        text not null default '' check (char_length(area) <= 120),
  tool        text not null default '' check (char_length(tool) <= 120),
  path        text not null default '' check (char_length(path) <= 300),
  context     jsonb not null default '{}'::jsonb,
  status      text not null default 'new' check (status in ('new', 'reviewing', 'planned', 'done')),
  admin_note  text not null default '' check (char_length(admin_note) <= 1000),
  reviewed_at timestamptz,
  created_at  timestamptz not null default now()
);

create index if not exists beta_feedback_created_idx on public.beta_feedback(created_at desc);
create index if not exists beta_feedback_user_idx on public.beta_feedback(user_id, created_at desc);
create index if not exists beta_feedback_status_idx on public.beta_feedback(status, created_at desc);

alter table public.beta_feedback enable row level security;
revoke all on table public.beta_feedback from anon, authenticated;
grant select, insert on table public.beta_feedback to authenticated;

-- Testers can only send fresh, untriaged notes about themselves.
drop policy if exists "testers_send_own_feedback" on public.beta_feedback;
create policy "testers_send_own_feedback"
  on public.beta_feedback for insert to authenticated
  with check (user_id = auth.uid() and status = 'new' and admin_note = '' and reviewed_at is null);

drop policy if exists "testers_and_admin_read_feedback" on public.beta_feedback;
create policy "testers_and_admin_read_feedback"
  on public.beta_feedback for select to authenticated
  using (user_id = auth.uid() or public.is_spyda_admin());

create or replace function public.beta_feedback_admin_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_where text;
begin
  select coalesce(u.email, '') into v_email from auth.users u where u.id = new.user_id;
  v_where := nullif(concat_ws(' · ', nullif(new.area, ''), nullif(new.tool, '')), '');

  insert into public.admin_notifications (event_type, title, message, actor_user_id, metadata)
  values (
    'beta_feedback',
    case new.kind
      when 'bug' then 'Beta bug report'
      when 'love' then 'Beta tester loves something'
      when 'confusing' then 'Beta tester is confused'
      else 'Beta feedback'
    end || coalesce(' · ' || v_where, ''),
    left(new.message, 500),
    new.user_id,
    jsonb_build_object(
      'feedback_id', new.id,
      'email', coalesce(v_email, ''),
      'kind', new.kind,
      'mood', new.mood,
      'area', new.area,
      'tool', new.tool,
      'path', new.path
    )
  );
  return new;
end;
$$;

drop trigger if exists beta_feedback_admin_notification on public.beta_feedback;
create trigger beta_feedback_admin_notification
  after insert on public.beta_feedback
  for each row execute function public.beta_feedback_admin_notification();

-- ── Admin: read and triage ─────────────────────────────────────────────────

drop function if exists public.admin_list_beta_feedback(integer);
create function public.admin_list_beta_feedback(p_limit integer default 200)
returns table (
  id uuid,
  user_id uuid,
  email text,
  spyda_id text,
  kind text,
  mood smallint,
  message text,
  area text,
  tool text,
  path text,
  context jsonb,
  status text,
  admin_note text,
  reviewed_at timestamptz,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if not public.is_spyda_admin() then
    raise exception 'Only the Spyda administrator can read beta feedback.'
      using errcode = '42501';
  end if;

  return query
    select
      f.id,
      f.user_id,
      coalesce(u.email, '')::text,
      ('SPY-' || upper(substr(f.user_id::text, 1, 4)) || '-' || upper(right(f.user_id::text, 4)))::text,
      f.kind, f.mood, f.message, f.area, f.tool, f.path, f.context,
      f.status, f.admin_note, f.reviewed_at, f.created_at
    from public.beta_feedback f
    left join auth.users u on u.id = f.user_id
    order by f.created_at desc
    limit greatest(1, least(coalesce(p_limit, 200), 1000));
end;
$$;

revoke all on function public.admin_list_beta_feedback(integer) from public;
grant execute on function public.admin_list_beta_feedback(integer) to authenticated;

drop function if exists public.admin_update_beta_feedback(uuid, text, text);
create function public.admin_update_beta_feedback(
  p_id uuid,
  p_status text,
  p_note text default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_spyda_admin() then
    raise exception 'Only the Spyda administrator can triage beta feedback.'
      using errcode = '42501';
  end if;
  if p_status not in ('new', 'reviewing', 'planned', 'done') then
    raise exception 'Unknown feedback status: %', p_status;
  end if;

  update public.beta_feedback
     set status = p_status,
         admin_note = coalesce(left(p_note, 1000), admin_note),
         reviewed_at = case when p_status = 'new' then null else now() end
   where id = p_id;
  if not found then
    raise exception 'That feedback no longer exists.';
  end if;
end;
$$;

revoke all on function public.admin_update_beta_feedback(uuid, text, text) from public;
grant execute on function public.admin_update_beta_feedback(uuid, text, text) to authenticated;
