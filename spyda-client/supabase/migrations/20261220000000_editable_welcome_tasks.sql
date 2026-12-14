-- ============================================================================
-- Editable welcome tasks
--
-- The three welcome tasks (follow Spyda on X, repost the pinned post, follow
-- Vice on X) had their wording and links written into the app. They now live
-- here, so Spyda Admin can change each one's title, description, account label
-- and link. Their prize is the welcome_reward_credits setting
-- (20261217000000_editable_task_rewards.sql).
--
-- The three task ids stay fixed: each person's progress is stored per task in
-- welcome_reward_claims (follow_spyda, repost_pinned, follow_vice).
-- ============================================================================

create table if not exists public.welcome_tasks (
  id           text primary key check (id in ('follow_spyda', 'repost_pinned', 'follow_vice')),
  position     integer not null,
  title        text not null check (char_length(btrim(title)) between 3 and 80),
  description  text not null check (char_length(btrim(description)) between 3 and 240),
  account      text not null check (char_length(btrim(account)) between 1 and 40),
  url          text not null check (url ~ '^https://'),
  updated_by   uuid references auth.users(id) on delete set null,
  updated_at   timestamptz not null default now()
);

alter table public.welcome_tasks enable row level security;
revoke all on table public.welcome_tasks from anon, authenticated;

-- Today's wording, so nothing changes until the admin edits it.
insert into public.welcome_tasks (id, position, title, description, account, url) values
  ('follow_spyda', 1, 'Follow Spyda on X',
   'Follow Spyda for product releases, design intelligence, and community updates.',
   '@spydadesign', 'https://x.com/spydadesign'),
  ('repost_pinned', 2, 'Repost Spyda''s pinned post',
   'Share the pinned Spyda post with your creative community.',
   'Pinned post', 'https://x.com/i/status/2078473548688216257'),
  ('follow_vice', 3, 'Follow Vice on X',
   'Follow the builder behind Spyda and the wider product journey.',
   '@viceonchain', 'https://x.com/viceonchain')
on conflict (id) do nothing;

-- Anyone may read them: the tasks page shows them.
create or replace function public.list_welcome_tasks()
returns table (id text, title text, description text, account text, url text)
language sql
stable
security definer
set search_path = public
as $$
  select t.id::text, t.title::text, t.description::text, t.account::text, t.url::text
    from public.welcome_tasks t
   order by t.position;
$$;

revoke all on function public.list_welcome_tasks() from public;
grant execute on function public.list_welcome_tasks() to anon, authenticated;

create or replace function public.admin_update_welcome_task(
  p_id text,
  p_title text,
  p_description text,
  p_account text,
  p_url text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text := btrim(coalesce(p_url, ''));
begin
  if not public.is_spyda_admin() then
    raise exception 'Only Spyda Admin can edit the welcome tasks.' using errcode = '42501';
  end if;
  if v_url !~ '^https://' then
    raise exception 'The task link must start with https://';
  end if;
  update public.welcome_tasks
     set title = btrim(coalesce(p_title, '')),
         description = btrim(coalesce(p_description, '')),
         account = btrim(coalesce(p_account, '')),
         url = v_url,
         updated_by = auth.uid(),
         updated_at = now()
   where id = p_id;
  if not found then
    raise exception 'Unknown welcome task.';
  end if;
end;
$$;

revoke all on function public.admin_update_welcome_task(text, text, text, text, text) from public;
grant execute on function public.admin_update_welcome_task(text, text, text, text, text) to authenticated;

notify pgrst, 'reload schema';
