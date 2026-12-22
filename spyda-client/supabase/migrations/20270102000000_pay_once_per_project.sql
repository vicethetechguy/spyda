-- ============================================================================
-- A project is paid for once
--
-- The first clean download of a project costs 100 Spyda Credits (150 with the
-- compressor), as before. After that the same project downloads free: in any
-- format, after more editing, on every device the account is signed in to.
-- A free download with the watermark is not a payment, so the first clean
-- download after it is still charged.
--
-- Downloads paid for before this script did not say which project they were
-- for. Each of them covers one project with the same file name, once.
-- The app before this change keeps working; it just sends no project.
-- Run after 20261124000000_spyda_reward_tiers.sql. Safe to run again.
-- ============================================================================

alter table public.download_charges add column if not exists project_key text;

create unique index if not exists download_charges_project_once
  on public.download_charges(user_id, project_key) where project_key is not null;

-- A file name without its ending, so a PNG and a JPG of one design match.
create or replace function public.download_base_name(p_name text)
returns text language sql immutable set search_path = public
as $$ select nullif(regexp_replace(lower(trim(coalesce(p_name, ''))), '\.[a-z0-9]{2,5}$', ''), '') $$;

-- The payment that already covers this project, or null.
create or replace function public.paid_download(p_user uuid, p_project text, p_name text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select d.id
    from public.download_charges d
   where d.user_id = p_user
     and p_project is not null
     and (d.project_key = p_project
          or (d.project_key is null
              and public.download_base_name(d.file_name) = public.download_base_name(p_name)))
   order by (d.project_key is null), d.created_at
   limit 1
$$;
revoke execute on function public.paid_download(uuid, text, text) from public, anon, authenticated;

-- What the download card asks before it shows a price.
create or replace function public.download_is_paid(p_project text, p_file_name text default null)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.paid_download(auth.uid(), left(nullif(trim(coalesce(p_project, '')), ''), 200),
                              left(nullif(trim(coalesce(p_file_name, '')), ''), 160)) is not null
$$;
revoke execute on function public.download_is_paid(text, text) from public, anon;
grant execute on function public.download_is_paid(text, text) to authenticated;

-- The charge itself: the same as before, plus the project. The old version is
-- removed first so there is only ever one.
drop function if exists public.charge_download(text, boolean, text);

create or replace function public.charge_download(
  p_kind       text,
  p_compressed boolean default false,
  p_file_name  text default null,
  p_project    text default null
) returns table (
  charge_id       uuid,
  wallet_balance  integer,
  credits_charged integer,
  tokens_awarded  integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user      uuid := auth.uid();
  v_amount    integer := 100 + case when coalesce(p_compressed, false) then 50 else 0 end;
  v_bal       integer;
  v_spent_old integer;
  v_award     integer;
  v_charge    uuid;
  v_name      text := left(nullif(trim(coalesce(p_file_name, '')), ''), 160);
  v_project   text := left(nullif(trim(coalesce(p_project, '')), ''), 200);
begin
  if v_user is null then
    raise exception 'Sign in to download.' using errcode = '28000';
  end if;
  if p_kind is null or p_kind not in ('image', 'video', 'file') then
    raise exception 'Unknown download type.' using errcode = '22023';
  end if;

  select p.wallet_balance, p.credits_spent_total
    into v_bal, v_spent_old
    from public.profiles p
   where p.id = v_user
   for update;

  if v_bal is null then
    raise exception 'Wallet not found for this account.' using errcode = 'P0002';
  end if;

  -- Paid for before, on any device: the file is free. The wallet row above is
  -- locked, so two devices downloading at once still pay only once.
  v_charge := public.paid_download(v_user, v_project, v_name);
  if v_charge is not null then
    update public.download_charges d set project_key = v_project
     where d.id = v_charge and d.project_key is null;
    charge_id := v_charge;
    wallet_balance := v_bal;
    credits_charged := 0;
    tokens_awarded := 0;
    return next;
    return;
  end if;

  if v_bal < v_amount then
    raise exception 'Not enough Spyda credits: this download costs % credits.', v_amount using errcode = 'P0001';
  end if;

  v_award := public.spyda_award(v_user, v_spent_old, v_amount);

  perform set_config('spyda.credit_activity_type', 'spent', true);
  perform set_config('spyda.credit_activity_source', 'download', true);
  perform set_config(
    'spyda.credit_activity_description',
    case when coalesce(p_compressed, false) then 'Compressed download' else 'Download' end
      || coalesce(' · ' || v_name, ''),
    true
  );

  update public.profiles p
     set wallet_balance      = p.wallet_balance - v_amount,
         credits_spent_total = coalesce(p.credits_spent_total, 0) + v_amount,
         spyda_token_balance = coalesce(p.spyda_token_balance, 0) + v_award
   where p.id = v_user
   returning p.wallet_balance into wallet_balance;

  insert into public.download_charges (user_id, kind, compressed, amount, file_name, tokens_awarded, project_key)
  values (v_user, p_kind, coalesce(p_compressed, false), v_amount, v_name, v_award, v_project)
  returning id into v_charge;

  charge_id := v_charge;
  credits_charged := v_amount;
  tokens_awarded := v_award;
  return next;
end;
$$;

revoke execute on function public.charge_download(text, boolean, text, text) from public, anon;
grant execute on function public.charge_download(text, boolean, text, text) to authenticated;

notify pgrst, 'reload schema';

-- What you should see when it has worked.
select 'Pay once per project, then download free on any device' as downloads, 'on' as status;
