-- ============================================================================
-- Creative discovery reads the brand's website, with Claude
--
-- The motion studio's first stage now runs on Claude Opus 5.5 (it was GPT): the
-- person can give their website, which the server reads (api/_brand-site.ts)
-- for its colours, fonts, logo and words, and Claude turns it into the brand
-- brief. Its price rises to cover Claude: discovery 100 -> 400 credits (paid
-- once, with two free reruns, like every stage). A full motion design:
-- 6,500 -> 6,800 credits. On the person's own Claude key it is the 10-credit
-- fee instead. Safe to run again.
-- ============================================================================

create or replace function public.motion_stage_price(p_stage text) returns integer
language sql immutable as $$
  select case p_stage
    when 'discovery' then 400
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

notify pgrst, 'reload schema';
