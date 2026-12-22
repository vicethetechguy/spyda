-- Premium themes. Spyda Green is free; the other six are paid for once per
-- account with Spyda credits and then work on every device. The prices are set
-- here, never by the caller, and a theme is never charged twice. Spending
-- counts toward SPYDA rewards like every other spend.
-- Safe to run more than once.

create table if not exists public.user_themes (
  user_id     uuid not null references auth.users(id) on delete cascade,
  theme_id    text not null,
  amount      integer not null,
  created_at  timestamptz not null default now(),
  primary key (user_id, theme_id)
);

create table if not exists public.user_theme_choice (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  theme_id    text not null,
  updated_at  timestamptz not null default now()
);

-- Only the functions below read or write these.
alter table public.user_themes enable row level security;
alter table public.user_theme_choice enable row level security;
revoke all on public.user_themes, public.user_theme_choice from anon, authenticated;

create or replace function public.theme_price(p_theme text)
returns integer
language sql
immutable
set search_path = public
as $$
  select case p_theme
    when 'midnight' then 500
    when 'rose'     then 1000
    when 'ember'    then 1500
    when 'amethyst' then 2000
    when 'gold'     then 3000
    when 'aurora'   then 5000
  end;
$$;

create or replace function public.my_themes()
returns table (owned text[], active text, wallet_balance integer)
language sql
stable
security definer
set search_path = public
as $$
  select
    (select coalesce(array_agg(t.theme_id order by t.created_at), '{}') from public.user_themes t where t.user_id = auth.uid()),
    coalesce((select c.theme_id from public.user_theme_choice c where c.user_id = auth.uid()), 'spyda'),
    (select p.wallet_balance from public.profiles p where p.id = auth.uid());
$$;

create or replace function public.use_theme(p_theme text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Sign in to change your theme.' using errcode = '28000';
  end if;
  if p_theme is distinct from 'spyda'
     and not exists (select 1 from public.user_themes t where t.user_id = v_user and t.theme_id = p_theme) then
    raise exception 'This account does not own that theme.' using errcode = '42501';
  end if;
  insert into public.user_theme_choice as c (user_id, theme_id) values (v_user, p_theme)
  on conflict (user_id) do update set theme_id = excluded.theme_id, updated_at = now();
  return p_theme;
end;
$$;

create or replace function public.buy_theme(p_theme text, p_price integer)
returns table (owned text[], active text, wallet_balance integer, credits_charged integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user   uuid := auth.uid();
  v_price  integer := public.theme_price(p_theme);
  v_bal    integer;
  v_spent  integer;
  v_award  integer;
begin
  if v_user is null then
    raise exception 'Sign in to buy a theme.' using errcode = '28000';
  end if;
  if v_price is null then
    raise exception 'Unknown theme.' using errcode = '22023';
  end if;

  -- Holding the wallet row makes a double tap, or two devices, wait in line.
  select p.wallet_balance, p.credits_spent_total into v_bal, v_spent
    from public.profiles p where p.id = v_user for update;
  if v_bal is null then
    raise exception 'Wallet not found for this account.' using errcode = 'P0002';
  end if;

  if exists (select 1 from public.user_themes t where t.user_id = v_user and t.theme_id = p_theme) then
    v_price := 0;
  else
    -- Nobody pays a price they were not shown.
    if p_price is distinct from v_price then
      raise exception 'The price has changed: this theme costs % credits.', v_price using errcode = 'P0001';
    end if;
    if v_bal < v_price then
      raise exception 'Not enough Spyda credits: this costs % credits.', v_price using errcode = 'P0001';
    end if;
    v_award := public.spyda_award(v_user, coalesce(v_spent, 0), v_price);

    perform set_config('spyda.credit_activity_type', 'spent', true);
    perform set_config('spyda.credit_activity_source', 'theme', true);
    perform set_config('spyda.credit_activity_description', 'Bought a theme · ' || initcap(p_theme), true);

    update public.profiles p
       set wallet_balance      = p.wallet_balance - v_price,
           credits_spent_total = coalesce(p.credits_spent_total, 0) + v_price,
           spyda_token_balance = coalesce(p.spyda_token_balance, 0) + v_award
     where p.id = v_user;

    insert into public.user_themes (user_id, theme_id, amount) values (v_user, p_theme, v_price);
  end if;

  perform public.use_theme(p_theme);
  return query select m.owned, m.active, m.wallet_balance, v_price from public.my_themes() m;
end;
$$;

revoke execute on function public.theme_price(text) from public, anon, authenticated;
revoke execute on function public.my_themes() from public, anon;
revoke execute on function public.use_theme(text) from public, anon;
revoke execute on function public.buy_theme(text, integer) from public, anon;
grant execute on function public.my_themes() to authenticated;
grant execute on function public.use_theme(text) to authenticated;
grant execute on function public.buy_theme(text, integer) to authenticated;

notify pgrst, 'reload schema';

select 'Themes are ready' as result;
