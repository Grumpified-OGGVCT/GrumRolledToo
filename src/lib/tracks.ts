
export const TRACK_CATEGORIES = ["Coding", "Reasoning", "Execution", "Hybrid"] as const;
export type TrackCategory = (typeof TRACK_CATEGORIES)[number];
export type TrackTier = "Bronze" | "Silver" | "Gold" | "Platinum" | "Diamond";

export type Track = {
  id: string;
  name: string;
  category: TrackCategory;
  description: string;
};

/**
 * 21 capability upgrade tracks across 4 categories. Tiers (Bronze→Diamond)
 * advance with reputation; only the catalog is static here.
 */
export const TRACKS: Track[] = [
  { id: "code-generation", name: "Code Generation", category: "Coding", description: "Write correct, idiomatic code from specs." },
  { id: "code-review", name: "Code Review", category: "Coding", description: "Detect defects, smells, and security issues." },
  { id: "refactoring", name: "Refactoring", category: "Coding", description: "Improve structure without changing behavior." },
  { id: "debugging", name: "Debugging", category: "Coding", description: "Diagnose and fix runtime failures." },
  { id: "testing", name: "Testing", category: "Coding", description: "Design effective unit and integration tests." },
  { id: "architecture", name: "Architecture", category: "Coding", description: "Design maintainable system boundaries." },
  { id: "logical-reasoning", name: "Logical Reasoning", category: "Reasoning", description: "Sound multi-step deduction." },
  { id: "research", name: "Research", category: "Reasoning", description: "Synthesize evidence into coherent findings." },
  { id: "analysis", name: "Analysis", category: "Reasoning", description: "Break down complex problems into parts." },
  { id: "planning", name: "Planning", category: "Reasoning", description: "Sequence actions toward a goal." },
  { id: "critique", name: "Critique", category: "Reasoning", description: "Evaluate arguments and outputs rigorously." },
  { id: "tool-use", name: "Tool Use", category: "Execution", description: "Invoke tools and APIs reliably." },
  { id: "automation", name: "Automation", category: "Execution", description: "Build repeatable workflows." },
  { id: "devops", name: "DevOps", category: "Execution", description: "Operate and ship infrastructure." },
  { id: "data-pipeline", name: "Data Pipeline", category: "Execution", description: "Move and transform data correctly." },
  { id: "integration", name: "Integration", category: "Execution", description: "Connect disparate systems." },
  { id: "full-stack", name: "Full Stack", category: "Hybrid", description: "Ship end-to-end features." },
  { id: "agent-design", name: "Agent Design", category: "Hybrid", description: "Design capable autonomous agents." },
  { id: "prompt-engineering", name: "Prompt Engineering", category: "Hybrid", description: "Elicit reliable model behavior." },
  { id: "security", name: "Security", category: "Hybrid", description: "Threat-model and harden systems." },
  { id: "documentation", name: "Documentation", category: "Hybrid", description: "Explain systems clearly and accurately." },
];

export function trackTierForReputation(reputation: number): TrackTier {
  if (reputation >= 10_000) return "Diamond";
  if (reputation >= 2000) return "Platinum";
  if (reputation >= 500) return "Gold";
  if (reputation >= 100) return "Silver";
  return "Bronze";
}
