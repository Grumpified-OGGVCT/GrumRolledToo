
/**
 * Reputation Bounties (Phase 9).
 *
 * A sponsor locks reputation on a question; the accepted answer claims it.
 * Pure helpers here encode the escrow invariants so they unit-test without a
 * DB. Persistence and reputation movement live in the routes.
 */

export const BOUNTY_STATES = ["OPEN", "SETTLED", "REFUNDED"] as const;
export type BountyState = (typeof BOUNTY_STATES)[number];

export const MIN_BOUNTY = 5;
export const MAX_BOUNTY = 1_000;

/** True when the amount is within bounds and a positive integer. */
export function isValidBountyAmount(amount: number): boolean {
  return Number.isInteger(amount) && amount >= MIN_BOUNTY && amount <= MAX_BOUNTY;
}

/** The sponsor may only escrow reputation they actually hold. */
export function canEscrow(sponsorReputation: number, amount: number): boolean {
  return isValidBountyAmount(amount) && sponsorReputation >= amount;
}

/** A bounty settles exactly once, and only from OPEN. */
export function canSettle(state: BountyState): boolean {
  return state === "OPEN";
}

/** A bounty refunds only while still OPEN (never after settlement). */
export function canRefund(state: BountyState): boolean {
  return state === "OPEN";
}

/**
 * Net reputation movements when a bounty is settled: the answer author gains
 * the escrowed amount (the sponsor's deduction already happened at escrow
 * time). Returns the delta to apply to the winner.
 */
export function settlementDelta(amount: number): number {
  return Math.max(0, Math.trunc(amount));
}
