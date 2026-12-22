-- ============================================================================
-- Ebooks and presentations built by Claude, or by GPT and Claude together
--
-- In Studio people now pick who builds an ebook or deck. Prices are per page
-- and cover what each model costs to run (about $0.035 to $0.065 a page for
-- Claude Opus 5.6 at $4 / $20 per million tokens):
--
--              GPT (unchanged)   Claude   GPT + Claude
--   standard          5            40          50
--   advanced         20            55          70
--   expert           35            85         145
--
-- "Together" is two charges for each batch: 'claude-<level>' for the pages and
-- 'review-<level>' for GPT checking them. If only the check fails, only the
-- check is refunded.
-- reserve_studio_build_credits reads this list, so nothing else changes.
-- Safe to run again.
-- ============================================================================

create or replace function public.studio_page_price(p_level text) returns integer
language sql immutable as $$
  select case p_level
    when 'standard' then 5
    when 'advanced' then 20
    when 'expert' then 35
    when 'claude-standard' then 40
    when 'claude-advanced' then 55
    when 'claude-expert' then 85
    when 'review-standard' then 10
    when 'review-advanced' then 15
    when 'review-expert' then 60
    else null
  end;
$$;
