-- ============================================================================
-- Coupon report — READ ONLY. Run this BEFORE the Vigency-only migration.
--
-- Paste into the Supabase SQL editor and run. It changes nothing.
-- Each block is one result; run them one at a time if the editor only shows
-- the last result.
-- ============================================================================

-- 1. How many codes exist, by how they were created and by status.
--    created_by is auth.uid() of the caller of generate_coupon:
--      * NULL            -> called with the service_role key (Vigency's server),
--                           or inserted by hand in the SQL editor
--      * the admin user  -> made in Spyda's Admin > Coupons screen
--      * anyone else     -> made some other way (should be none)
select
  case
    when c.created_by is null then 'service_role / SQL (no user)'
    when lower(coalesce(u.email, '')) = 'admin@spydadesigns.xyz' then 'Spyda admin screen'
    when u.id is null then 'deleted user'
    else 'other user'
  end as created_via,
  case
    when c.code ~* '^SPYDA-[A-Z0-9]{4}-[A-Z0-9]{4}$' then 'SPYDA-XXXX-XXXX'
    when c.code ~* '^SPY-' then 'SPY- (old format)'
    else 'other format'
  end as code_format,
  c.status,
  count(*)              as codes,
  sum(c.credit_amount)  as total_credits,
  min(c.created_at)     as first_created,
  max(c.created_at)     as last_created
from public.coupons c
left join auth.users u on u.id = c.created_by
group by 1, 2, 3
order by 1, 2, 3;

-- 2. Every function in the database that mentions the coupons table
--    (any of these could be another way to create codes).
select
  p.oid::regprocedure as function,
  case when p.prosecdef then 'security definer' else 'invoker' end as security,
  coalesce(array_to_string(p.proacl::text[], ', '), '(default grants)') as grants
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname not in ('pg_catalog', 'information_schema')
  and p.prosrc ilike '%coupons%'
order by 1;

-- 3. Triggers on the coupons table.
select tgname, pg_get_triggerdef(t.oid) as definition
from pg_trigger t
where t.tgrelid = 'public.coupons'::regclass and not t.tgisinternal;

-- 4. Row Level Security policies and table grants on coupons.
select 'policy' as kind, polname as name, pg_get_expr(polqual, polrelid) as detail
from pg_policy where polrelid = 'public.coupons'::regclass
union all
select 'grant', grantee, string_agg(privilege_type, ', ')
from information_schema.role_table_grants
where table_schema = 'public' and table_name = 'coupons'
group by grantee;

-- 5. The live definition of generate_coupon (to compare with the repo).
select p.oid::regprocedure as function, pg_get_functiondef(p.oid) as definition
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('generate_coupon', 'redeem_coupon');
