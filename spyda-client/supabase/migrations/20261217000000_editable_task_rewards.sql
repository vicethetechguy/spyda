-- ============================================================================
-- Editable task rewards, and the admin Tasks error
--
-- 1. The admin Tasks tab failed with "structure of query does not match
--    function result type". auth.users.email is varchar while
--    admin_list_community_task_claims promises text, and RETURN QUERY needs an
--    exact match. 20260802000000 fixed this but may not be applied everywhere,
--    so the fixed function is repeated here (it is safe to run twice).
-- 2. The welcome tasks for new users paid a fixed 60 credits. The amount is now
--    a setting the admin can change; claims already paid keep what they got.
-- 3. The admin can change an existing community task: its title, description,
--    link, wording and reward. Claims already approved keep what they were paid.
-- ============================================================================

-- ── 1. Admin task claims list (email cast to text) ─────────────────────────
create or replace function public.admin_list_community_task_claims(p_status text default 'pending')
returns table (
  claim_id uuid, task_id uuid, task_title text, reward_credits integer,
  user_id uuid, email text, spyda_id text, proof text, status text,
  admin_note text, credits_awarded integer, submitted_at timestamptz, reviewed_at timestamptz
)
language plpgsql security definer set search_path = public, auth
as $$
begin
  if not public.is_spyda_admin() then
    raise exception 'Only Spyda Admin can review task claims.' using errcode = '42501';
  end if;
  if p_status is not null and p_status not in ('draft', 'pending', 'approved', 'rejected') then
    raise exception 'Unknown task claim status.';
  end if;

  return query
    select
      c.id,
      t.id,
      t.title::text,
      t.reward_credits,
      c.user_id,
      coalesce(u.email, '')::text,
      ('SPY-' || upper(substr(c.user_id::text, 1, 4)) || '-' || upper(right(c.user_id::text, 4)))::text,
      c.proof::text,
      c.status::text,
      c.admin_note::text,
      c.credits_awarded,
      c.submitted_at,
      c.reviewed_at
    from public.community_task_claims c
    join public.community_tasks t on t.id = c.task_id
    join auth.users u on u.id = c.user_id
    where p_status is null or c.status = p_status
    order by c.submitted_at desc nulls last, c.updated_at desc;
end;
$$;

-- ── 2. Welcome reward amount ─────────────────────────────────────────────────
create table if not exists public.spyda_settings (
  key         text primary key,
  int_value   integer,
  updated_by  uuid references auth.users(id) on delete set null,
  updated_at  timestamptz not null default now()
);

alter table public.spyda_settings enable row level security;
revoke all on table public.spyda_settings from anon, authenticated;

insert into public.spyda_settings (key, int_value)
values ('welcome_reward_credits', 60)
on conflict (key) do nothing;

-- Anyone may read the amount: the task page shows it before sign-in too.
create or replace function public.welcome_reward_credits()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select s.int_value from public.spyda_settings s where s.key = 'welcome_reward_credits'),
    60
  );
$$;

revoke all on function public.welcome_reward_credits() from public;
grant execute on function public.welcome_reward_credits() to anon, authenticated;

create or replace function public.admin_set_welcome_reward_credits(p_credits integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_spyda_admin() then
    raise exception 'Only Spyda Admin can change the welcome reward.' using errcode = '42501';
  end if;
  if p_credits is null or p_credits < 1 or p_credits > 1000000 then
    raise exception 'The welcome reward must be between 1 and 1,000,000 credits.';
  end if;
  insert into public.spyda_settings (key, int_value, updated_by, updated_at)
  values ('welcome_reward_credits', p_credits, auth.uid(), now())
  on conflict (key) do update
    set int_value = excluded.int_value, updated_by = excluded.updated_by, updated_at = now();
  return p_credits;
end;
$$;

revoke all on function public.admin_set_welcome_reward_credits(integer) from public;
grant execute on function public.admin_set_welcome_reward_credits(integer) to authenticated;

-- The amount was pinned to 60 in two checks; any positive amount is now valid.
alter table public.welcome_reward_claims
  drop constraint if exists welcome_reward_claims_credits_awarded_check;
alter table public.welcome_reward_claims
  add constraint welcome_reward_claims_credits_awarded_check check (credits_awarded >= 0);
alter table public.welcome_reward_payouts
  drop constraint if exists welcome_reward_payouts_amount_check;
alter table public.welcome_reward_payouts
  add constraint welcome_reward_payouts_amount_check check (amount > 0);

-- The payout now reads the amount from the setting.
create or replace function public.admin_review_welcome_reward_claim(
  p_user_id uuid,
  p_approved boolean,
  p_note text default null
) returns table (
  status text,
  user_balance integer,
  admin_balance integer,
  recipient_email text,
  spyda_id text,
  x_handle text,
  payout_id uuid
)
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_admin uuid := auth.uid();
  v_claim public.welcome_reward_claims;
  v_admin_balance integer;
  v_user_balance_before integer;
  v_user_balance_after integer;
  v_recipient_email text;
  v_spyda_id text;
  v_payout_id uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_reward integer := public.welcome_reward_credits();
begin
  if not public.is_spyda_admin() then
    raise exception 'Only Spyda Admin can review welcome rewards.'
      using errcode = '42501';
  end if;
  if p_approved is null then
    raise exception 'Choose approve or reject.';
  end if;

  select c.* into v_claim
    from public.welcome_reward_claims c
   where c.user_id = p_user_id
   for update;

  if v_claim.user_id is null then
    raise exception 'This reward claim no longer exists.';
  end if;
  if v_claim.status <> 'pending' then
    raise exception 'Only pending claims can be reviewed.';
  end if;

  select
    coalesce(u.email, '')::text,
    (
      'SPY-'
      || upper(substr(u.id::text, 1, 4))
      || '-'
      || upper(right(u.id::text, 4))
    )::text
    into v_recipient_email, v_spyda_id
    from auth.users u
   where u.id = p_user_id;

  if v_recipient_email is null then
    raise exception 'The Spyda account attached to this claim no longer exists.';
  end if;

  insert into public.profiles (id, wallet_balance)
  values (v_admin, 0), (p_user_id, 0)
  on conflict (id) do nothing;

  if not p_approved then
    update public.welcome_reward_claims c
       set status = 'rejected',
           admin_note = coalesce(v_note, 'The submitted X tasks could not be verified.'),
           reviewed_by = v_admin,
           reviewed_at = now(),
           updated_at = now()
     where c.user_id = p_user_id;

    select coalesce(p.wallet_balance, 0) into v_user_balance_after
      from public.profiles p where p.id = p_user_id;
    select coalesce(p.wallet_balance, 0) into v_admin_balance
      from public.profiles p where p.id = v_admin;

    status := 'rejected';
    user_balance := v_user_balance_after;
    admin_balance := v_admin_balance;
    recipient_email := v_recipient_email;
    spyda_id := v_spyda_id;
    x_handle := v_claim.x_handle;
    payout_id := null;
    return next;
    return;
  end if;

  if v_claim.credits_awarded <> 0 then
    raise exception 'This reward has already been marked as paid.';
  end if;
  if exists (
    select 1 from public.welcome_reward_payouts payout
     where payout.user_id = p_user_id
  ) then
    raise exception 'This Spyda account already has a welcome-reward payout receipt.';
  end if;

  select coalesce(p.wallet_balance, 0) into v_admin_balance
    from public.profiles p where p.id = v_admin for update;
  if v_admin_balance < v_reward then
    raise exception 'The Spyda admin wallet needs at least % credits to approve this claim.', v_reward;
  end if;

  select coalesce(p.wallet_balance, 0) into v_user_balance_before
    from public.profiles p where p.id = p_user_id for update;

  perform set_config('spyda.credit_activity_type', 'spent', true);
  perform set_config('spyda.credit_activity_source', 'welcome_reward', true);
  perform set_config(
    'spyda.credit_activity_description',
    'Welcome reward paid to ' || v_spyda_id,
    true
  );
  update public.profiles p
     set wallet_balance = coalesce(p.wallet_balance, 0) - v_reward
   where p.id = v_admin
   returning p.wallet_balance into v_admin_balance;

  perform set_config('spyda.credit_activity_type', 'earned', true);
  perform set_config('spyda.credit_activity_source', 'welcome_reward', true);
  perform set_config(
    'spyda.credit_activity_description',
    'Welcome reward for verified @' || v_claim.x_handle,
    true
  );
  update public.profiles p
     set wallet_balance = coalesce(p.wallet_balance, 0) + v_reward
   where p.id = p_user_id
   returning p.wallet_balance into v_user_balance_after;

  insert into public.welcome_reward_payouts (
    user_id,
    admin_id,
    x_handle,
    amount,
    user_balance_before,
    user_balance_after,
    admin_balance_after
  ) values (
    p_user_id,
    v_admin,
    v_claim.x_handle,
    v_reward,
    v_user_balance_before,
    v_user_balance_after,
    v_admin_balance
  )
  returning id into v_payout_id;

  update public.welcome_reward_claims c
     set status = 'approved',
         admin_note = v_note,
         credits_awarded = v_reward,
         reviewed_by = v_admin,
         reviewed_at = now(),
         updated_at = now()
   where c.user_id = p_user_id;

  status := 'approved';
  user_balance := v_user_balance_after;
  admin_balance := v_admin_balance;
  recipient_email := v_recipient_email;
  spyda_id := v_spyda_id;
  x_handle := v_claim.x_handle;
  payout_id := v_payout_id;
  return next;
end;
$$;

revoke all on function public.admin_review_welcome_reward_claim(uuid, boolean, text) from public;
grant execute on function public.admin_review_welcome_reward_claim(uuid, boolean, text) to authenticated;

-- ── 3. Edit a community task ─────────────────────────────────────────────────
create or replace function public.admin_update_community_task(
  p_task_id uuid,
  p_title text,
  p_description text,
  p_action_url text,
  p_action_label text,
  p_verification_hint text,
  p_reward_credits integer
) returns public.community_tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  v_task public.community_tasks;
begin
  if not public.is_spyda_admin() then
    raise exception 'Only Spyda Admin can edit tasks.' using errcode = '42501';
  end if;
  if p_reward_credits is null or p_reward_credits < 1 or p_reward_credits > 1000000 then
    raise exception 'The reward must be between 1 and 1,000,000 credits.';
  end if;
  update public.community_tasks
     set title = btrim(p_title),
         description = btrim(p_description),
         action_url = nullif(btrim(coalesce(p_action_url, '')), ''),
         action_label = coalesce(nullif(btrim(coalesce(p_action_label, '')), ''), 'Open task'),
         verification_hint = coalesce(nullif(btrim(coalesce(p_verification_hint, '')), ''), 'Paste the link or handle that proves you completed this task.'),
         reward_credits = p_reward_credits,
         updated_at = now()
   where id = p_task_id
  returning * into v_task;
  if v_task.id is null then
    raise exception 'Task not found.';
  end if;
  return v_task;
end;
$$;

revoke all on function public.admin_update_community_task(uuid, text, text, text, text, text, integer) from public;
grant execute on function public.admin_update_community_task(uuid, text, text, text, text, text, integer) to authenticated;

notify pgrst, 'reload schema';
