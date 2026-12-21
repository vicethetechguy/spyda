-- ============================================================================
-- Ebooks and presentations: pay per page, by how smart the writing is
--
-- When someone asks Spyda AI in Studio to build an ebook or a deck, they first
-- choose how many pages and the level, see the price, and confirm. Spyda AI
-- plans an outline, then writes the pages a few at a time; each batch is
-- charged here (pages x the level's price) and refunded if it fails.
--   standard  GPT-6.2 Sol                     5 credits a page
--   advanced  GPT-6.3 Astra                  20 credits a page
--   expert    GPT-6.3 Astra, thinking harder 35 credits a page
-- The charge is recorded in generation_charges as 'studio-<level>', so the
-- usual refund (refund_generation_credits) and SPYDA awards apply.
-- Safe to run again.
-- ============================================================================

create or replace function public.studio_page_price(p_level text) returns integer
language sql immutable as $$
  select case p_level
    when 'standard' then 5
    when 'advanced' then 20
    when 'expert' then 35
    else null
  end;
$$;

create or replace function public.reserve_studio_build_credits(
  p_user_id uuid,
  p_level   text,
  p_pages   integer
) returns table (
  charge_id           uuid,
  wallet_balance      integer,
  credits_spent_total integer,
  spyda_token_balance integer,
  tokens_awarded      integer,
  credits_charged     integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_amount    integer;
  v_bal       integer;
  v_spent_old integer;
  v_award     integer;
  v_charge    uuid;
begin
  if p_user_id is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;

  if p_pages is null or p_pages < 1 or p_pages > 12 then
    raise exception 'Write between 1 and 12 pages at a time.' using errcode = '22023';
  end if;
  v_amount := public.studio_page_price(p_level) * p_pages;
  if v_amount is null then
    raise exception 'Unknown writing level.' using errcode = '22023';
  end if;

  select p.wallet_balance, p.credits_spent_total
    into v_bal, v_spent_old
    from public.profiles p
   where p.id = p_user_id
   for update;

  if v_bal is null then
    raise exception 'Wallet not found for this account.' using errcode = 'P0002';
  end if;
  if v_bal < v_amount then
    raise exception 'Not enough Spyda credits for these pages.' using errcode = 'P0001';
  end if;

  v_award := public.spyda_award(p_user_id, v_spent_old, v_amount);

  perform set_config('spyda.credit_activity_type', 'spent', true);
  perform set_config('spyda.credit_activity_source', 'generation', true);
  perform set_config(
    'spyda.credit_activity_description',
    'Spyda AI wrote ' || p_pages || ' page' || case when p_pages = 1 then '' else 's' end || ' (' || initcap(p_level) || ')',
    true
  );

  update public.profiles p
     set wallet_balance      = p.wallet_balance - v_amount,
         credits_spent_total = p.credits_spent_total + v_amount,
         spyda_token_balance = p.spyda_token_balance + v_award
   where p.id = p_user_id
   returning p.wallet_balance, p.credits_spent_total, p.spyda_token_balance
     into wallet_balance, credits_spent_total, spyda_token_balance;

  insert into public.generation_charges (user_id, model_mode, byok, amount, tokens_awarded)
  values (p_user_id, 'studio-' || p_level, false, v_amount, v_award)
  returning id into v_charge;

  charge_id := v_charge;
  tokens_awarded := v_award;
  credits_charged := v_amount;
  return next;
end;
$$;

revoke execute on function public.reserve_studio_build_credits(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.reserve_studio_build_credits(uuid, text, integer) to service_role;
