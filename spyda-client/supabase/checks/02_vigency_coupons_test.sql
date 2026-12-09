-- ============================================================================
-- Vigency-only credit codes — tests. Run AFTER the migration.
--
-- Paste into the Supabase SQL editor and run. Each test runs inside a
-- sub-transaction that is rolled back, so no code, wallet balance, attempt or
-- notification is left behind. The result is one row per check.
--
-- Uses the oldest account in auth.users as the "signed-in user". Its balance
-- is changed only inside the rolled-back block.
-- ============================================================================

create or replace function pg_temp.vigency_coupon_tests()
returns table (check_name text, passed boolean, detail text)
language plpgsql
as $$
declare
  r_name   text[]  := '{}';
  r_pass   boolean[] := '{}';
  r_detail text[]  := '{}';
  v_user   uuid;
  v_coupon public.coupons;
  v_res    record;
  v_before integer;
  v_after  integer;
  v_msg    text;
  v_amount numeric;
  i        integer;

  generic constant text := 'This code isn''t valid or has already been used';
begin
  select id into v_user from auth.users order by created_at limit 1;
  if v_user is null then
    raise exception 'Needs at least one account in auth.users.';
  end if;

  begin  -- everything below is rolled back at the end
    -- 1. service_role gets a code for 1500
    perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
    execute 'set local role service_role';
    select * into v_coupon from public.generate_coupon(1500);
    execute 'reset role';
    r_name := r_name || 'service_role: generate_coupon(1500) returns a code'::text;
    r_pass := r_pass || (v_coupon.code ~ '^SPYDA-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$'
                         and v_coupon.credit_amount = 1500
                         and v_coupon.status = 'active'
                         and v_coupon.issuer = 'vigency'
                         and v_coupon.id is not null
                         and v_coupon.created_at is not null);
    r_detail := r_detail || format('%s, %s credits, %s, issuer %s',
                                   v_coupon.code, v_coupon.credit_amount, v_coupon.status, v_coupon.issuer);

    -- 2. anon can't call it
    v_msg := null;
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    execute 'set local role anon';
    begin
      perform public.generate_coupon(1500);
    exception when others then v_msg := sqlerrm;
    end;
    execute 'reset role';
    r_name := r_name || 'anon: generate_coupon is refused'::text;
    r_pass := r_pass || (v_msg is not null);
    r_detail := r_detail || coalesce(v_msg, 'NOT refused');

    -- 3. a signed-in user can't call it
    v_msg := null;
    perform set_config('request.jwt.claims',
      json_build_object('role', 'authenticated', 'sub', v_user)::text, true);
    execute 'set local role authenticated';
    begin
      perform public.generate_coupon(1500);
    exception when others then v_msg := sqlerrm;
    end;
    execute 'reset role';
    r_name := r_name || 'signed-in user: generate_coupon is refused'::text;
    r_pass := r_pass || (v_msg is not null);
    r_detail := r_detail || coalesce(v_msg, 'NOT refused');

    -- 4. a signed-in user can't read or insert codes directly
    v_msg := null;
    execute 'set local role authenticated';
    begin
      perform 1 from public.coupons limit 1;
    exception when others then v_msg := sqlerrm;
    end;
    execute 'reset role';
    r_name := r_name || 'signed-in user: cannot read the coupons table'::text;
    r_pass := r_pass || (v_msg is not null);
    r_detail := r_detail || coalesce(v_msg, 'NOT refused');

    v_msg := null;
    execute 'set local role authenticated';
    begin
      insert into public.coupons (code, credit_amount) values ('SPYDA-TEST-HACK', 999);
    exception when others then v_msg := sqlerrm;
    end;
    execute 'reset role';
    r_name := r_name || 'signed-in user: cannot insert a code'::text;
    r_pass := r_pass || (v_msg is not null);
    r_detail := r_detail || coalesce(v_msg, 'NOT refused');

    -- 5. the Vigency code redeems once and adds 1500 credits
    select coalesce(wallet_balance, 0) into v_before from public.profiles where id = v_user;
    v_before := coalesce(v_before, 0);
    execute 'set local role authenticated';
    select * into v_res from public.redeem_coupon(lower(v_coupon.code));
    execute 'reset role';
    select coalesce(wallet_balance, 0) into v_after from public.profiles where id = v_user;
    r_name := r_name || 'Vigency code redeems and adds the credits'::text;
    r_pass := r_pass || (v_res.ok and v_res.credit_amount = 1500 and v_after = v_before + 1500);
    r_detail := r_detail || format('ok=%s, +%s, balance %s -> %s', v_res.ok, v_res.credit_amount, v_before, v_after);

    -- 6. the same code a second time fails
    execute 'set local role authenticated';
    select * into v_res from public.redeem_coupon(v_coupon.code);
    execute 'reset role';
    select coalesce(wallet_balance, 0) into v_before from public.profiles where id = v_user;
    r_name := r_name || 'second redeem of the same code fails'::text;
    r_pass := r_pass || (not v_res.ok and v_res.message = generic and v_before = v_after);
    r_detail := r_detail || format('ok=%s, "%s", balance %s', v_res.ok, v_res.message, v_before);

    -- 7. inserting a code with another issuer is rejected
    v_msg := null;
    begin
      insert into public.coupons (code, credit_amount, status, issuer)
      values ('SPYDA-ZZZZ-ZZZ1', 500, 'active', 'promo');
    exception when others then v_msg := sqlerrm;
    end;
    r_name := r_name || 'insert with issuer ''promo'' is rejected'::text;
    r_pass := r_pass || (v_msg is not null);
    r_detail := r_detail || coalesce(v_msg, 'NOT rejected');

    v_msg := null;
    begin
      insert into public.coupons (code, credit_amount, status, issuer)
      values ('SPYDA-ZZZZ-ZZZ2', 500, 'active', 'spyda_admin');
    exception when others then v_msg := sqlerrm;
    end;
    r_name := r_name || 'insert with issuer ''spyda_admin'' is rejected'::text;
    r_pass := r_pass || (v_msg is not null);
    r_detail := r_detail || coalesce(v_msg, 'NOT rejected');

    -- 8. an old Spyda-made code (issuer spyda_admin) can't be redeemed.
    --    The guard trigger is switched off only to plant this row, and the
    --    rollback restores it.
    alter table public.coupons disable trigger coupons_guard_issuer;
    insert into public.coupons (code, credit_amount, status, issuer, created_by)
    values ('SPYDA-ZZZZ-ZZZ3', 500, 'active', 'spyda_admin', v_user);
    alter table public.coupons enable trigger coupons_guard_issuer;
    execute 'set local role authenticated';
    select * into v_res from public.redeem_coupon('SPYDA-ZZZZ-ZZZ3');
    execute 'reset role';
    r_name := r_name || 'non-Vigency code is rejected at redeem'::text;
    r_pass := r_pass || (not v_res.ok and v_res.message = generic);
    r_detail := r_detail || format('ok=%s, "%s"', v_res.ok, v_res.message);

    -- 9. an unknown code gets the same message
    execute 'set local role authenticated';
    select * into v_res from public.redeem_coupon('SPYDA-NOPE-NOPE');
    execute 'reset role';
    r_name := r_name || 'unknown code gets the same generic message'::text;
    r_pass := r_pass || (not v_res.ok and v_res.message = generic);
    r_detail := r_detail || format('ok=%s, "%s"', v_res.ok, v_res.message);

    -- 10. amounts 0, -5, 2.5 and 2000000 are rejected
    perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
    foreach v_amount in array array[0, -5, 2.5, 2000000]::numeric[] loop
      v_msg := null;
      execute 'set local role service_role';
      begin
        perform public.generate_coupon(v_amount);
      exception when others then v_msg := sqlerrm;
      end;
      execute 'reset role';
      r_name := r_name || format('generate_coupon(%s) is rejected', v_amount);
      r_pass := r_pass || (v_msg is not null);
      r_detail := r_detail || coalesce(v_msg, 'NOT rejected');
    end loop;

    -- 11. rate limit: 4 attempts so far (tests 5, 6, 8, 9), so 6 more are
    --     allowed and the 11th is refused
    perform set_config('request.jwt.claims',
      json_build_object('role', 'authenticated', 'sub', v_user)::text, true);
    execute 'set local role authenticated';
    for i in 1..6 loop
      select * into v_res from public.redeem_coupon('SPYDA-NOPE-NOPE');
    end loop;
    select * into v_res from public.redeem_coupon('SPYDA-NOPE-NOPE');
    execute 'reset role';
    r_name := r_name || '11th attempt within 15 minutes is refused'::text;
    r_pass := r_pass || (not v_res.ok and v_res.message like 'Too many attempts%');
    r_detail := r_detail || format('ok=%s, "%s"', v_res.ok, v_res.message);

    raise exception using errcode = 'P0001', message = 'spyda_tests_rollback';
  exception when others then
    execute 'reset role';
    if sqlerrm <> 'spyda_tests_rollback' then
      r_name := r_name || 'test run'::text;
      r_pass := r_pass || false;
      r_detail := r_detail || ('stopped early: ' || sqlerrm);
    end if;
  end;

  return query
    select n, p, d
      from unnest(r_name, r_pass, r_detail) as t(n, p, d);
end;
$$;

select * from pg_temp.vigency_coupon_tests();
