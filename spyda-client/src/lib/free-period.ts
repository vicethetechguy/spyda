/**
 * Christmas gift: Spyda is free until the end of January 1, 2027 (Lagos time).
 * Downloads and AI take no credits; after that moment every price comes back by
 * itself. The app and the server (api/_billing.ts) both read this one date.
 */
export const FREE_UNTIL = Date.parse('2027-01-02T00:00:00+01:00')

/**
 * Free AI still costs Spyda real money, so each account gets this many credits'
 * worth in any 24 hours (1,000 credits = $1). Downloads are not limited.
 */
export const FREE_AI_PER_DAY = 10_000

let clock = () => Date.now()
/** Tests choose the date; pass nothing to go back to the real one. */
export function setFreeClock(next: () => number = () => Date.now()) { clock = next }

export const isFreePeriod = () => clock() < FREE_UNTIL

/** A price as the app shows it: "700 credits", or "Free" while the gift lasts. */
export const creditLabel = (credits: number) => (isFreePeriod() || credits <= 0 ? 'Free' : `${credits.toLocaleString()} credits`)
