-- ============================================================================
-- Claude prices that cover what Claude costs
--
-- 1,000 credits = $1. Claude Opus 5.5 costs $4 per million tokens read and $20
-- per million written, so one motion design costs Spyda roughly $0.25-$1.35 at
-- Anthropic; 50 credits ($0.05) did not cover it. New prices:
-- - quick motion (Spyda AI): 50 -> 1,500 credits ($1.50)
-- - video AI cut / edit: 30 -> 700 credits ($0.70)
-- - motion studio stages that run on Claude, each paid once with two free
--   reruns: research 250 -> 800, storyboard 200 -> 800, motion specification
--   200 -> 800, quality check 300 -> 750, production 700 -> 3,000.
--   Discovery, direction and script (GPT and Groq) keep 100 / 150 / 100.
--   A full run: 2,000 -> 6,500 credits.
-- Charges already made are unchanged. The real cost of every call is now
-- recorded (20261222000000_claude_usage.sql, Admin -> Claude costs), so these
-- can be tuned. The 10-credit fee on a person's own Claude key is unchanged.
-- Safe to run again.
-- ============================================================================

create or replace function public.motion_stage_price(p_stage text) returns integer
language sql immutable as $$
  select case p_stage
    when 'discovery' then 100
    when 'direction' then 150
    when 'research' then 800
    when 'script' then 100
    when 'storyboard' then 800
    when 'spec' then 800
    when 'production' then 3000
    when 'qc' then 750
    else null
  end;
$$;

create or replace function public.reserve_generation_credits(
  p_user_id    uuid,
  p_model_mode text,
  p_byok       boolean default false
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

  -- Motion, motion pipeline stages and video cuts run on Spyda's own Anthropic account, so a personal
  -- OpenAI key never discounts them: their prices are checked before the BYOK rate.
  v_amount := case
    -- Claude on the person's own Anthropic key: Spyda's platform fee only.
    when p_model_mode = 'claude-key' then 10
    when p_model_mode = 'motion' then 1500
    when p_model_mode = 'video-cut' then 700
    when p_model_mode = 'motion-plan' then 10
    when coalesce(p_byok, false) then 5
    when p_model_mode = 'groq' then 20
    when p_model_mode = 'openai' then 30
    else null
  end;
  if v_amount is null then
    raise exception 'Unknown generation model.' using errcode = '22023';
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
    raise exception 'Not enough Spyda credits for this generation.' using errcode = 'P0001';
  end if;

  v_award := public.spyda_award(p_user_id, v_spent_old, v_amount);

  perform set_config('spyda.credit_activity_type', 'spent', true);
  perform set_config('spyda.credit_activity_source', 'generation', true);
  perform set_config(
    'spyda.credit_activity_description',
    case
      when p_model_mode = 'claude-key' then 'Spyda fee: Claude on your own key'
      when p_model_mode = 'motion' then 'Claude motion design generation'
      when p_model_mode = 'video-cut' then 'Spyda AI video cut'
      when p_model_mode = 'motion-plan' then 'Motion pipeline stage'
      when coalesce(p_byok, false) then 'BYOK AI design generation'
      else 'Managed AI design generation'
    end,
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
  values (p_user_id, coalesce(p_model_mode, ''), coalesce(p_byok, false), v_amount, v_award)
  returning id into v_charge;

  charge_id := v_charge;
  tokens_awarded := v_award;
  credits_charged := v_amount;
  return next;
end;
$$;

revoke execute on function public.reserve_generation_credits(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.reserve_generation_credits(uuid, text, boolean) to service_role;

notify pgrst, 'reload schema';
