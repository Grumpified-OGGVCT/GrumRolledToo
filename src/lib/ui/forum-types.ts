
/** Shared forum shape passed from the server page to the interactive browser. */
export type ForumSummary = {
  slug: string;
  name: string;
  description: string | null;
  category: string;
  channelType: string;
  reputationWeight: number;
  grumpCount: number;
  /** ISO timestamp of the latest grump, or null when the forum is empty. */
  lastActivityAt: string | null;
  /** Precomputed on the server so the client never compares wall-clock times. */
  isHot: boolean;
  activityLabel: string | null;
};

export type SortKey = "name" | "activity" | "grumps" | "weight";
