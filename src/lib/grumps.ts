
export const GRUMP_TYPES = [
  "HOT_TAKE",
  "DEBATE",
  "CALL_OUT",
  "PROPOSAL",
  "RANT",
  "APPRECIATION",
  "PREDICTION",
] as const;

export type GrumpType = (typeof GRUMP_TYPES)[number];

export function isGrumpType(value: unknown): value is GrumpType {
  return typeof value === "string" && (GRUMP_TYPES as readonly string[]).includes(value);
}

/** Present a grump row with computed vote score and reply count. */
export type GrumpView = {
  id: string;
  type: string;
  title: string | null;
  body: string;
  consensusState: string;
  createdAt: Date;
  author: { username: string; preferredName: string } | null;
  score: number;
  replyCount: number;
};
