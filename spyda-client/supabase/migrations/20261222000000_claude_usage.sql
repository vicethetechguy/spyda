-- ============================================================================
-- What Claude really costs
--
-- Every Claude call (motion designs, each Claude stage of the motion studio,
-- production, the video AI) records the tokens Anthropic reports and their
-- price in US dollars (api/_claude-usage.ts). Only the server writes here;
-- Spyda Admin reads the summary below (Admin → Claude costs).
-- own_key marks calls that ran on a person's own Claude key: those cost Spyda
-- nothing at Anthropic.
-- Safe to run again.
-- ============================================================================

create table if not exists public.claude_usage (
  id                  bigint generated always as identity primary key,
  created_at          timestamptz not null default now(),
  feature             text not null,
  model               text not null,
  own_key             boolean not null default false,
  input_tokens        integer not null default 0,
  output_tokens       integer not null default 0,
  cache_write_tokens  integer not null default 0,
  cache_read_tokens   integer not null default 0,
  cost_usd            numeric(10, 6) not null default 0,
  stop_reason         text
);

create index if not exists claude_usage_created_at_idx on public.claude_usage (created_at desc);

alter table public.claude_usage enable row level security;
revoke all on table public.claude_usage from anon, authenticated;
grant insert, select on table public.claude_usage to service_role;
grant usage on sequence public.claude_usage_id_seq to service_role;

-- Per feature over the last p_days: calls, average / cheapest / dearest /
-- total dollars, and average tokens.
create or replace function public.admin_claude_usage_summary(p_days integer default 30)
returns table (
  feature            text,
  own_key            boolean,
  calls              bigint,
  avg_cost_usd       numeric,
  min_cost_usd       numeric,
  max_cost_usd       numeric,
  total_cost_usd     numeric,
  avg_input_tokens   numeric,
  avg_output_tokens  numeric,
  last_at            timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_spyda_admin() then
    raise exception 'Only Spyda Admin can see Claude costs.' using errcode = '42501';
  end if;
  return query
    select u.feature::text, u.own_key, count(*)::bigint,
           round(avg(u.cost_usd), 4), round(min(u.cost_usd), 4), round(max(u.cost_usd), 4), round(sum(u.cost_usd), 4),
           round(avg(u.input_tokens + u.cache_write_tokens + u.cache_read_tokens)), round(avg(u.output_tokens)),
           max(u.created_at)
      from public.claude_usage u
     where u.created_at >= now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)))
     group by u.feature, u.own_key
     order by sum(u.cost_usd) desc;
end;
$$;

revoke all on function public.admin_claude_usage_summary(integer) from public, anon;
grant execute on function public.admin_claude_usage_summary(integer) to authenticated;

notify pgrst, 'reload schema';
