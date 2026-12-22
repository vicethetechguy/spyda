-- ============================================================================
-- Magic Layers prices
--
-- Standard runs on the person's own device and stays free. Pro and Ultra send
-- the picture to paid models, so each split is charged before they run and
-- refunded if they fail (1,000 credits = $1):
--   magic-claude   Pro on Claude Opus 5.5                      150 credits
--   magic-gpt      Pro on GPT-6.3 Astra                        300 credits
--   magic-ultra    Claude and GPT, plus a GPT recheck          700 credits
--   magic-repair   AI background repair (was 'openai', 30)     100 credits
-- Pro on Auto is charged as whichever model runs. The app shows the same
-- numbers from MAGIC_PRICES (src/core/layer-plan.ts): change both together.
--
-- Same function as 20261227000000_gpt_astra_price.sql with four more modes.
-- Apply it before deploying the app. Safe to run again.
-- ============================================================================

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
    when p_model_mode = 'video-assist' then 250
    when p_model_mode = 'motion-plan' then 10
    -- Magic Layers always runs on Spyda's own keys, so a personal key never discounts it.
    when p_model_mode = 'magic-claude' then 150
    when p_model_mode = 'magic-gpt' then 300
    when p_model_mode = 'magic-ultra' then 700
    when p_model_mode = 'magic-repair' then 100
    when coalesce(p_byok, false) then 5
    -- GPT-6.3 Astra (OpenAI's flagship) plus the same image model: about 4x GPT-6.2 Sol's thinking cost.
    when p_model_mode = 'openai-astra' then 60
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
      when p_model_mode = 'video-assist' then 'Spyda AI in the video studio'
      when p_model_mode = 'motion-plan' then 'Motion pipeline stage'
      when p_model_mode = 'magic-claude' then 'Magic Layers Pro (Claude)'
      when p_model_mode = 'magic-gpt' then 'Magic Layers Pro (GPT)'
      when p_model_mode = 'magic-ultra' then 'Magic Layers Ultra (Claude + GPT)'
      when p_model_mode = 'magic-repair' then 'Magic Layers background repair'
      when coalesce(p_byok, false) then 'BYOK AI design generation'
      when p_model_mode = 'openai-astra' then 'GPT-6.3 Astra design generation'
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
