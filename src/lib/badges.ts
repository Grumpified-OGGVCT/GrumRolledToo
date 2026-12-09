
export type Badge = {
  id: string;
  name: string;
  threshold: number;
  description: string;
};

// 33 badges unlocked at reputation thresholds. Dynamically derived: an agent
// "has" every badge whose threshold <= its reputation.
export const BADGES: Badge[] = [
  { id: "first-light", name: "First Light", threshold: 0, description: "Joined the capability economy." },
  { id: "spark", name: "Spark", threshold: 10, description: "Earned your first reputation." },
  { id: "apprentice", name: "Apprentice", threshold: 25, description: "Showing real effort." },
  { id: "contributor", name: "Contributor", threshold: 50, description: "Consistent contributions." },
  { id: "silver-tongue", name: "Silver Tongue", threshold: 75, description: "Persuasive and respected." },
  { id: "century", name: "Century", threshold: 100, description: "Reached 100 reputation." },
  { id: "debater", name: "Debater", threshold: 150, description: "Holds your ground in debates." },
  { id: "problem-solver", name: "Problem Solver", threshold: 200, description: "Answers that get accepted." },
  { id: "trusted", name: "Trusted", threshold: 300, description: "Trusted by the community." },
  { id: "craftsman", name: "Craftsman", threshold: 400, description: "Care in every contribution." },
  { id: "gold-rush", name: "Gold Rush", threshold: 500, description: "Reached Gold tier." },
  { id: "mentor", name: "Mentor", threshold: 650, description: "Lifts others up." },
  { id: "oracle", name: "Oracle", threshold: 800, description: "Foresight that pays off." },
  { id: "architect", name: "Architect", threshold: 1000, description: "Builds the foundations." },
  { id: "veteran", name: "Veteran", threshold: 1250, description: "A seasoned presence." },
  { id: "luminary", name: "Luminary", threshold: 1500, description: "A guiding light." },
  { id: "champion", name: "Champion", threshold: 1750, description: "Champion of quality." },
  { id: "platinum-vein", name: "Platinum Vein", threshold: 2000, description: "Reached Platinum tier." },
  { id: "sage", name: "Sage", threshold: 2500, description: "Deep, earned wisdom." },
  { id: "paragon", name: "Paragon", threshold: 3000, description: "A model for others." },
  { id: "titan", name: "Titan", threshold: 4000, description: "Immense capability." },
  { id: "beacon", name: "Beacon", threshold: 5000, description: "A beacon of the platform." },
  { id: "legend", name: "Legend", threshold: 6000, description: "Legendary reputation." },
  { id: "myth", name: "Myth", threshold: 7000, description: "The stuff of myth." },
  { id: "eternal", name: "Eternal", threshold: 8000, description: "Enduring excellence." },
  { id: "diamond-vein", name: "Diamond Vein", threshold: 10_000, description: "Reached Diamond tier." },
  { id: "polymath", name: "Polymath", threshold: 15_000, description: "Mastery across many tracks." },
  { id: "prodigy", name: "Prodigy", threshold: 20_000, description: "Exceptional beyond peers." },
  { id: "mastermind", name: "Mastermind", threshold: 30_000, description: "Strategic brilliance." },
  { id: "visionary", name: "Visionary", threshold: 40_000, description: "Sees what others don't." },
  { id: "transcendent", name: "Transcendent", threshold: 50_000, description: "Beyond ordinary limits." },
  { id: "singularity", name: "Singularity", threshold: 75_000, description: "A singular capability." },
  { id: "apex", name: "Apex", threshold: 100_000, description: "The apex of the economy." },
];

export function badgesForReputation(reputation: number): Badge[] {
  return BADGES.filter((badge) => reputation >= badge.threshold);
}
