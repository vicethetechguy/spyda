-- Motion studio (/motion): one motion design costs 2,000 credits for the
-- whole ten-stage process, split across the stages that use AI:
--
--   discovery   (GPT)              100
--   direction   (GPT)              150
--   research    (Claude Opus 5.5)  250
--   script      (Groq)             100
--   storyboard  (Claude Opus 5.5)  200
--   spec        (Claude Opus 5.5)  200
--   production  (Claude Opus 5.5)  700   (refines with QC fixes count as production)
--   qc          (Claude Opus 5.5)  300
--   assets, delivery                 0   (uploads; rendering runs in the browser)
--                                 -----
--                                 2,000
--
-- A stage is charged the first time it runs in a project; the next two runs of
-- the same stage in that project (reworks, refines) are free; after that the
-- next run starts a new paid round. A failed run is refunded and does not use
-- up a free rework.
--
-- Production is refused until the project has run its direction, storyboard
-- and spec stages, so the review gate holds on the server too.
--
-- Replaces the flat 'motion-plan' price of 20261212000000. Idempotent.

create table if not exists public.motion_pipeline_runs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  pipeline_id text not null,
  stage       text not null,
  charge_id   uuid references public.generation_charges(id) on delete set null,
  status      text not null default 'active' check (status in ('active', 'refunded')),
  created_at  timestamptz not null default now()
);

create index if not exists motion_pipeline_runs_lookup_idx
  on public.motion_pipeline_runs(user_id, pipeline_id, stage);

alter table public.motion_pipeline_runs enable row level security;
-- Only the service role (the API) reads and writes runs.

create or replace function public.motion_stage_price(p_stage text) returns integer
language sql immutable as $$
  select case p_stage
    when 'discovery' then 100
    when 'direction' then 150
    when 'research' then 250
    when 'script' then 100
    when 'storyboard' then 200
    when 'spec' then 200
    when 'production' then 700
    when 'qc' then 300
    else null
  end;
$$;

create or replace function public.reserve_motion_stage(
  p_user_id     uuid,
  p_pipeline_id text,
  p_stage       text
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

  -- Every third run (the 1st, 4th, 7th...) is paid; the two after it are free.
  if v_runs % 3 = 0 then
    v_amount := v_price;
    if v_bal < v_amount then
      raise exception 'Not enough Spyda credits for this stage.' using errcode = 'P0001';
    end if;
    v_award := public.spyda_award(p_user_id, v_spent_old, v_amount);

    perform set_config('spyda.credit_activity_type', 'spent', true);
    perform set_config('spyda.credit_activity_source', 'generation', true);
    perform set_config('spyda.credit_activity_description', 'Motion studio: ' || p_stage, true);

    update public.profiles p
       set wallet_balance      = p.wallet_balance - v_amount,
           credits_spent_total = p.credits_spent_total + v_amount,
           spyda_token_balance = p.spyda_token_balance + v_award
     where p.id = p_user_id
     returning p.wallet_balance into v_bal;

    insert into public.generation_charges (user_id, model_mode, byok, amount, tokens_awarded)
    values (p_user_id, 'motion-' || p_stage, false, v_amount, v_award)
    returning id into v_charge;
  end if;

  insert into public.motion_pipeline_runs (user_id, pipeline_id, stage, charge_id)
  values (p_user_id, p_pipeline_id, p_stage, v_charge)
  returning id into run_id;

  charge_id := v_charge;
  wallet_balance := v_bal;
  credits_charged := v_amount;
  tokens_awarded := v_award;
  free_reworks := 2 - (v_runs % 3);
  return next;
end;
$$;

create or replace function public.refund_motion_stage(
  p_run_id uuid
) returns table (
  refunded       boolean,
  wallet_balance integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_run public.motion_pipeline_runs;
begin
  select * into v_run from public.motion_pipeline_runs r where r.id = p_run_id for update;
  if v_run.id is null or v_run.status <> 'active' then
    refunded := false;
    return next;
    return;
  end if;
  update public.motion_pipeline_runs set status = 'refunded' where id = v_run.id;
  if v_run.charge_id is not null then
    select r.refunded, r.wallet_balance into refunded, wallet_balance
      from public.refund_generation_credits(v_run.charge_id) r;
  else
    refunded := true;
    select p.wallet_balance into wallet_balance from public.profiles p where p.id = v_run.user_id;
  end if;
  return next;
end;
$$;

revoke execute on function public.reserve_motion_stage(uuid, text, text) from public, anon, authenticated;
grant execute on function public.reserve_motion_stage(uuid, text, text) to service_role;
revoke execute on function public.refund_motion_stage(uuid) from public, anon, authenticated;
grant execute on function public.refund_motion_stage(uuid) to service_role;
