-- ============================================================================
-- Claude on a person's own key: a 10-credit Spyda fee
--
-- With a Claude API key saved in Workspace Preferences, Claude features run on
-- that key (api/_claude.ts) and Spyda charges only its platform fee:
-- - motion designs and video AI: the 'claude-key' price, 10 credits. When the
--   wallet cannot cover it the server still runs the request on their key,
--   uncharged (api/_claude.ts, withClaudeKeyFee).
-- - motion studio stages that run on Claude: 10 credits a run instead of the
--   stage price (free when the wallet is under 10). The approval gate before
--   production still applies. Stages that run on GPT or Groq use Spyda's keys
--   and keep their normal price.
-- Without a key nothing changes: Spyda's Claude key and the normal prices.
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
    when p_model_mode = 'motion' then 50
    when p_model_mode = 'video-cut' then 30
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

-- A new optional argument, so the three-argument version is replaced, not
-- overloaded. Both versions are dropped first so this file can be run again.
drop function if exists public.reserve_motion_stage(uuid, text, text);
drop function if exists public.reserve_motion_stage(uuid, text, text, boolean);
create function public.reserve_motion_stage(
  p_user_id     uuid,
  p_pipeline_id text,
  p_stage       text,
  p_own_key     boolean default false
) returns table (
  run_id          uuid,
  charge_id       uuid,
  wallet_balance  integer,
  credits_charged integer,
  tokens_awarded  integer,
  free_reworks    integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_price     integer := public.motion_stage_price(p_stage);
  v_runs      integer;
  v_bal       integer;
  v_spent_old integer;
  v_award     integer := 0;
  v_charge    uuid;
  v_amount    integer := 0;
begin
  if p_user_id is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  if v_price is null or coalesce(p_pipeline_id, '') !~ '^motion-[a-z0-9-]{4,60}$' then
    raise exception 'Unknown motion stage.' using errcode = '22023';
  end if;

  if p_stage = 'production' and (
    select count(distinct r.stage) from public.motion_pipeline_runs r
     where r.user_id = p_user_id and r.pipeline_id = p_pipeline_id and r.status = 'active'
       and r.stage in ('direction', 'storyboard', 'spec')
  ) < 3 then
    raise exception 'Approve the concept, storyboard and motion specification before production.' using errcode = 'P0003';
  end if;

  select p.wallet_balance, p.credits_spent_total
    into v_bal, v_spent_old
    from public.profiles p
   where p.id = p_user_id
   for update;
  if v_bal is null then
    raise exception 'Wallet not found for this account.' using errcode = 'P0002';
  end if;

  select count(*) into v_runs
    from public.motion_pipeline_runs r
   where r.user_id = p_user_id and r.pipeline_id = p_pipeline_id and r.stage = p_stage and r.status = 'active';

  -- On the person's own Claude key every run costs Spyda's 10-credit fee, and
  -- runs free when the wallet cannot cover it (their key pays for Claude).
  -- Otherwise every third run (the 1st, 4th, 7th...) is paid; the two after it are free.
  if coalesce(p_own_key, false) then
    v_amount := case when v_bal >= 10 then 10 else 0 end;
  elsif v_runs % 3 = 0 then
    v_amount := v_price;
    if v_bal < v_amount then
      raise exception 'Not enough Spyda credits for this stage.' using errcode = 'P0001';
    end if;
  end if;
  if v_amount > 0 then
    v_award := public.spyda_award(p_user_id, v_spent_old, v_amount);

    perform set_config('spyda.credit_activity_type', 'spent', true);
    perform set_config('spyda.credit_activity_source', 'generation', true);
    perform set_config('spyda.credit_activity_description', case when coalesce(p_own_key, false) then 'Spyda fee: motion studio ' || p_stage || ' on your own Claude key' else 'Motion studio: ' || p_stage end, true);

    update public.profiles p
       set wallet_balance      = p.wallet_balance - v_amount,
           credits_spent_total = p.credits_spent_total + v_amount,
           spyda_token_balance = p.spyda_token_balance + v_award
     where p.id = p_user_id
     returning p.wallet_balance into v_bal;

    insert into public.generation_charges (user_id, model_mode, byok, amount, tokens_awarded)
    values (p_user_id, 'motion-' || p_stage, coalesce(p_own_key, false), v_amount, v_award)
    returning id into v_charge;
  end if;

  insert into public.motion_pipeline_runs (user_id, pipeline_id, stage, charge_id)
  values (p_user_id, p_pipeline_id, p_stage, v_charge)
  returning id into run_id;

  charge_id := v_charge;
  wallet_balance := v_bal;
  credits_charged := v_amount;
  tokens_awarded := v_award;
  free_reworks := case when coalesce(p_own_key, false) then 0 else 2 - (v_runs % 3) end;
  return next;
end;
$$;

revoke execute on function public.reserve_motion_stage(uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.reserve_motion_stage(uuid, text, text, boolean) to service_role;

notify pgrst, 'reload schema';
