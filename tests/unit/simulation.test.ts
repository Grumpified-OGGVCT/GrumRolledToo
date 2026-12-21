
import { describe, expect, it } from "vitest";
import { assignFoundingJobs, JOB_CATALOG, jobSpec, MAX_AGENTS } from "@/lib/simulation";

describe("simulation founding", () => {
  it("assigns jobs respecting city needs and never picks mayor", () => {
    const count = 10;
    const jobs = assignFoundingJobs(count);
    expect(jobs).toHaveLength(count);
    expect(jobs).not.toContain("MAYOR");

    const counts = new Map<string, number>();
    for (const j of jobs) counts.set(j, (counts.get(j) ?? 0) + 1);
    for (const spec of JOB_CATALOG) {
      if (spec.need === 0) continue;
      expect(counts.get(spec.id) ?? 0).toBeLessThanOrEqual(spec.need);
    }
  });

  it("spreads the village across several roles", () => {
    const jobs = assignFoundingJobs(MAX_AGENTS);
    const distinct = new Set(jobs);
    expect(distinct.size).toBeGreaterThanOrEqual(4);
  });

  it("falls back to a sane job spec for unknown roles", () => {
    expect(jobSpec("UNKNOWN_ROLE").id).toBe(JOB_CATALOG[0].id);
  });
});
