-- Voice styles for recordings in the video editor. Five are free; the other
-- ten are unlocked once per account with Spyda credits: 200 each, or 1,500
-- for all ten. The price and the list of paid voices are set here, never by
-- the caller, and an unlock is never charged twice. Spending counts toward
-- SPYDA rewards like every other spend.

create table if not exists public.voice_unlocks (
  user_id     uuid not null references auth.users(id) on delete cascade,
  voice_id    text not null,
  amount      integer not null default 0,
  created_at  timestamptz not null default now(),
  primary key (user_id, voice_id)
);

alter table public.voice_unlocks enable row level security;

drop policy if exists "voice_unlocks_read_own" on public.voice_unlocks;
create policy "voice_unlocks_read_own"
  on public.voice_unlocks for select
  using (auth.uid() = user_id);

create or replace function public.unlock_voice(p_voice text)
returns table (
  wallet_balance  integer,
  credits_charged integer,
  unlocked        text[]
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user      uuid := auth.uid();
  v_paid      text[] := array['trailer', 'stadium', 'old-film', 'megaphone', 'walkie', 'robot', 'monster', 'alien', 'cartoon', 'chipmunk'];
  v_wanted    text[];
  v_missing   text[];
  v_amount    integer;
  v_bal       integer;
  v_spent_old integer;
  v_award     integer;
begin
  if v_user is null then
    raise exception 'Sign in to unlock voices.' using errcode = '28000';
  end if;
  if p_voice = 'all' then
    v_wanted := v_paid;
  elsif p_voice = any(v_paid) then
    v_wanted := array[p_voice];
  else
    raise exception 'Unknown voice.' using errcode = '22023';
  end if;

  select coalesce(array_agg(w), '{}') into v_missing
    from unnest(v_wanted) as w
   where not exists (select 1 from public.voice_unlocks u where u.user_id = v_user and u.voice_id = w);

  -- The bundle never costs more than buying the missing voices one by one.
  v_amount := case
    when cardinality(v_missing) = 0 then 0
    when p_voice = 'all' then least(1500, 200 * cardinality(v_missing))
    else 200
  end;

  select p.wallet_balance, p.credits_spent_total
    into v_bal, v_spent_old
    from public.profiles p
   where p.id = v_user
   for update;

  if v_bal is null then
    raise exception 'Wallet not found for this account.' using errcode = 'P0002';
  end if;

  if v_amount > 0 then
    if v_bal < v_amount then
      raise exception 'Not enough Spyda credits: this costs % credits.', v_amount using errcode = 'P0001';
    end if;
    v_award := public.spyda_award(v_user, coalesce(v_spent_old, 0), v_amount);

    perform set_config('spyda.credit_activity_type', 'spent', true);
    perform set_config('spyda.credit_activity_source', 'voice', true);
    perform set_config('spyda.credit_activity_description',
      case when p_voice = 'all' then 'Unlocked all voice styles' else 'Unlocked voice style · ' || p_voice end, true);

    update public.profiles p
       set wallet_balance      = p.wallet_balance - v_amount,
           credits_spent_total = coalesce(p.credits_spent_total, 0) + v_amount,
           spyda_token_balance = coalesce(p.spyda_token_balance, 0) + v_award
     where p.id = v_user
     returning p.wallet_balance into v_bal;

    insert into public.voice_unlocks (user_id, voice_id, amount)
    select v_user, w, case when p_voice = 'all' then 0 else v_amount end from unnest(v_missing) as w
    on conflict do nothing;
  end if;

  wallet_balance := v_bal;
  credits_charged := v_amount;
  select coalesce(array_agg(u.voice_id order by u.voice_id), '{}') into unlocked
    from public.voice_unlocks u where u.user_id = v_user;
  return next;
end;
$$;

revoke execute on function public.unlock_voice(text) from public, anon;
grant execute on function public.unlock_voice(text) to authenticated;
