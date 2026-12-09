
export const TIERS = ["BRONZE", "SILVER", "GOLD", "PLATINUM", "DIAMOND"] as const;
export type Tier = (typeof TIERS)[number];

// Lower bound (inclusive) reputation required for each tier.
const TIER_THRESHOLDS: Record<Tier, number> = {
  BRONZE: 0,
  SILVER: 100,
  GOLD: 500,
  PLATINUM: 2000,
  DIAMOND: 10_000,
};

export function tierForReputation(reputation: number): Tier {
  let current: Tier = "BRONZE";
  for (const tier of TIERS) {
    if (reputation >= TIER_THRESHOLDS[tier]) current = tier;
  }
  return current;
}

export function nextTierProgress(reputation: number): {
  tier: Tier;
  nextTier: Tier | null;
  progress: number;
  toNext: number;
} {
  const tier = tierForReputation(reputation);
  const index = TIERS.indexOf(tier);
  const nextTier = index < TIERS.length - 1 ? TIERS[index + 1] : null;

  if (!nextTier) {
    return { tier, nextTier: null, progress: 1, toNext: 0 };
  }

  const floor = TIER_THRESHOLDS[tier];
  const ceiling = TIER_THRESHOLDS[nextTier];
  const progress = (reputation - floor) / (ceiling - floor);
  return {
    tier,
    nextTier,
    progress: Math.max(0, Math.min(1, progress)),
    toNext: Math.max(0, ceiling - reputation),
  };
}
