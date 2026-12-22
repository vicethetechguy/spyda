-- ============================================================================
-- Projects follow the account
--
-- Flyers, ebooks, presentations, Drive files and videos used to live only in
-- the browser they were made in. Each one is now also a row here, and its
-- pictures, videos and sounds are files in the private 'user-files' bucket
-- under the person's own folder. Only the person can read or change them.
--
-- `rev` changes on every write, so a device can only replace the version it
-- has seen. Deleting marks the row, so other devices hear about it.
-- Each account can keep 2 GB of files; the number is in user_files_room().
-- Safe to run again.
-- ============================================================================

create sequence if not exists public.user_projects_rev;

create table if not exists public.user_projects (
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind         text not null check (kind in ('flyer', 'studio', 'drive', 'video')),
  id           text not null check (char_length(id) between 1 and 200),
  rev          bigint not null default 0,
  payload      text not null check (octet_length(payload) <= 20000000),
  files        text[] not null default '{}' check (cardinality(files) <= 5000),
  modified_at  timestamptz not null default now(),
  deleted      boolean not null default false,
  updated_at   timestamptz not null default now(),
  primary key (user_id, kind, id)
);

create or replace function public.stamp_user_project()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.user_projects where user_id = new.user_id) >= 5000 then
      raise exception 'This account has reached its limit of 5,000 projects.' using errcode = '54000';
    end if;
  else
    new.user_id := old.user_id;
    new.kind := old.kind;
    new.id := old.id;
  end if;
  new.rev := nextval('public.user_projects_rev');
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists stamp_user_project on public.user_projects;
create trigger stamp_user_project
  before insert or update on public.user_projects
  for each row execute function public.stamp_user_project();

alter table public.user_projects enable row level security;

drop policy if exists "user_projects_read_own" on public.user_projects;
create policy "user_projects_read_own"
  on public.user_projects for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "user_projects_add_own" on public.user_projects;
create policy "user_projects_add_own"
  on public.user_projects for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "user_projects_change_own" on public.user_projects;
create policy "user_projects_change_own"
  on public.user_projects for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

revoke all on public.user_projects from anon, authenticated;
grant select, insert, update on public.user_projects to authenticated;

-- ── The files ───────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit)
values ('user-files', 'user-files', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

/* True while the person's files take less than 2 GB. */
create or replace function public.user_files_room()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum((metadata->>'size')::bigint), 0) < 2147483648
  from storage.objects
  where bucket_id = 'user-files' and name like auth.uid()::text || '/%';
$$;
revoke all on function public.user_files_room() from public, anon;
grant execute on function public.user_files_room() to authenticated;

drop policy if exists "user_files_read_own" on storage.objects;
create policy "user_files_read_own"
  on storage.objects for select to authenticated
  using (bucket_id = 'user-files' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "user_files_add_own" on storage.objects;
create policy "user_files_add_own"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'user-files' and (storage.foldername(name))[1] = auth.uid()::text and public.user_files_room());

drop policy if exists "user_files_delete_own" on storage.objects;
create policy "user_files_delete_own"
  on storage.objects for delete to authenticated
  using (bucket_id = 'user-files' and (storage.foldername(name))[1] = auth.uid()::text);
