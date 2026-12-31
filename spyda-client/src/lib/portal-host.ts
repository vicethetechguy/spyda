/**
 * Where a floating card must live. An open <dialog> sits above the whole page
 * and freezes everything outside it, so a card opened from one goes inside it.
 */
export const portalHost = (from?: Element | null): HTMLElement =>
  (from ? from.closest<HTMLElement>('dialog[open]') : [...document.querySelectorAll<HTMLElement>('dialog:modal')].pop()) ?? document.body
