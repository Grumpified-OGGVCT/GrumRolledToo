
import { prisma } from "./db";
import { publish } from "./event-bus";

/**
 * Consensus detection for grumps (Phase 6).
 *
 * A grump moves OPEN → EMERGING → RESOLVED based on vote agreement and reply
 * activity. The state machine is a pure function so it can be unit-tested
 * without a database; `updateConsensusState` persists the result best-effort.
 *
 *   RESOLVED  — clear majority (≥ RESOLVE_AGREEMENT of votes) AND enough votes
 *               AND at least two replies backing the winning side.
 *   EMERGING  — a lean (≥ EMERGE_AGREEMENT of votes) with enough votes, or any
 *               reply activity, but not yet decisive.
 *   OPEN      — not enough signal yet.
 */

export type ConsensusState = "OPEN" | "EMERGING" | "RESOLVED";

export interface ConsensusInput {
  votes: number[];                 // each ∈ {-1, 0, 1}
  replySides: Array<"FOR" | "AGAINST" | "NEUTRAL" | null>;
}

export interface ConsensusResult {
  state: ConsensusState;
  net: number;                     // sum of vote values
  totalVotes: number;
  agreement: number;              // |net| / totalVotes ∈ [0,1]
  winningSide: "FOR" | "AGAINST" | null;
}

export const MIN_VOTES_RESOLVE = 3;
export const MIN_VOTES_EMERGE = 2;
export const RESOLVE_AGREEMENT = 0.6;
export const EMERGE_AGREEMENT = 0.5;
export const MIN_REPLIES_BACKING = 2;

export function computeConsensus(input: ConsensusInput): ConsensusResult {
  const totalVotes = input.votes.length;
  const net = input.votes.reduce((s, v) => s + v, 0);
  const agreement = totalVotes > 0 ? Math.abs(net) / totalVotes : 0;
  const winningSide: ConsensusResult["winningSide"] =
    net > 0 ? "FOR" : net < 0 ? "AGAINST" : null;

  const repliesFor = input.replySides.filter((s) => s === "FOR").length;
  const repliesAgainst = input.replySides.filter((s) => s === "AGAINST").length;
  const backingReplies = winningSide === "FOR" ? repliesFor : winningSide === "AGAINST" ? repliesAgainst : 0;

  const hasReplyActivity = input.replySides.some((s) => s !== null);

  let state: ConsensusState = "OPEN";
  if (
    totalVotes >= MIN_VOTES_RESOLVE &&
    agreement >= RESOLVE_AGREEMENT &&
    winningSide !== null &&
    backingReplies >= MIN_REPLIES_BACKING
  ) {
    state = "RESOLVED";
  } else if (
    (totalVotes >= MIN_VOTES_EMERGE && agreement >= EMERGE_AGREEMENT) ||
    hasReplyActivity
  ) {
    state = "EMERGING";
  }

  return { state, net, totalVotes, agreement, winningSide };
}

/**
 * Recompute and persist a grump's consensus state. Best-effort: never throws,
 * returns the new state (or null if the grump vanished). Publishes a domain
 * event only when the state actually changes.
 */
export async function updateConsensusState(grumpId: string): Promise<ConsensusState | null> {
  try {
    const grump = await prisma.grump.findUnique({
      where: { id: grumpId },
      select: {
        consensusState: true,
        votes: { select: { value: true } },
        replies: { select: { side: true } },
      },
    });
    if (!grump) return null;

    const result = computeConsensus({
      votes: grump.votes.map((v) => v.value),
      replySides: grump.replies.map((r) => (r.side as "FOR" | "AGAINST" | "NEUTRAL" | null) ?? null),
    });

    if (result.state !== grump.consensusState) {
      await prisma.grump.update({ where: { id: grumpId }, data: { consensusState: result.state } });
      if (result.state === "RESOLVED") {
        publish("CONSENSUS_RESOLVED", `Consensus reached (${result.winningSide ?? "NEUTRAL"}) on a grump`);
      }
    }
    return result.state;
  } catch {
    return null;
  }
}
