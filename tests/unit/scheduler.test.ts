
import { describe, it, expect } from "vitest";
import {
  nextPatrols,
  readSchedulerConfig,
  DEFAULT_INTERVAL_MS,
} from "@/lib/scheduler";

describe("nextPatrols", () => {
  it("always runs health and consensus", () => {
    const plan = nextPatrols({ pendingJobs: 0, runningJobs: 0 });
    expect(plan).toContain("health");
    expect(plan).toContain("consensus");
  });

  it("adds job-drain only when there are pending jobs", () => {
    expect(nextPatrols({ pendingJobs: 0, runningJobs: 0 })).not.toContain("job-drain");
    expect(nextPatrols({ pendingJobs: 3, runningJobs: 0 })).toContain("job-drain");
  });

  it("adds stale-jobs only when jobs are running", () => {
    expect(nextPatrols({ pendingJobs: 0, runningJobs: 0 })).not.toContain("stale-jobs");
    expect(nextPatrols({ pendingJobs: 0, runningJobs: 1 })).toContain("stale-jobs");
  });

  it("plans all patrols under load", () => {
    const plan = nextPatrols({ pendingJobs: 5, runningJobs: 2 });
    expect(plan).toEqual(expect.arrayContaining(["health", "stale-jobs", "job-drain", "consensus"]));
  });
});

describe("readSchedulerConfig", () => {
  it("defaults to disabled with the default interval", () => {
    const cfg = readSchedulerConfig({});
    expect(cfg.enabled).toBe(false);
    expect(cfg.intervalMs).toBe(DEFAULT_INTERVAL_MS);
  });

  it("enables when SCHEDULER_ENABLED=true", () => {
    const cfg = readSchedulerConfig({ SCHEDULER_ENABLED: "true" });
    expect(cfg.enabled).toBe(true);
  });

  it("honours a valid interval and rejects a too-small one", () => {
    const ok = readSchedulerConfig({ SCHEDULER_INTERVAL_MS: "5000" });
    expect(ok.intervalMs).toBe(5000);
    const tiny = readSchedulerConfig({ SCHEDULER_INTERVAL_MS: "10" });
    expect(tiny.intervalMs).toBe(DEFAULT_INTERVAL_MS);
  });
});
