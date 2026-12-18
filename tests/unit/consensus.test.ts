
import { describe, it, expect } from "vitest";
import {
  computeConsensus,
  MIN_VOTES_RESOLVE,
  RESOLVE_AGREEMENT,
  MIN_REPLIES_BACKING,
} from "@/lib/consensus";

describe("computeConsensus", () => {
  it("stays OPEN with no signal", () => {
    const r = computeConsensus({ votes: [], replySides: [] });
    expect(r.state).toBe("OPEN");
    expect(r.agreement).toBe(0);
    expect(r.winningSide).toBeNull();
  });

  it("becomes EMERGING with a single lean and enough votes", () => {
    const r = computeConsensus({ votes: [1, -1], replySides: [] });
    expect(r.totalVotes).toBe(2);
    expect(r.agreement).toBe(0); // net 0
    // no majority and no reply activity → OPEN
    expect(r.state).toBe("OPEN");

    const lean = computeConsensus({ votes: [1, 1], replySides: [] });
    expect(lean.agreement).toBe(1);
    expect(lean.state).toBe("EMERGING");
  });

  it("becomes EMERGING on any reply activity", () => {
    const r = computeConsensus({ votes: [], replySides: ["FOR"] });
    expect(r.state).toBe("EMERGING");
  });

  it("resolves with a clear majority, enough votes, and backing replies", () => {
    const votes = [1, 1, 1, -1]; // net 2 / 4 = 0.5 → below RESOLVE_AGREEMENT
    const notYet = computeConsensus({ votes, replySides: ["FOR", "FOR"] });
    expect(notYet.agreement).toBeLessThan(RESOLVE_AGREEMENT);
    expect(notYet.state).not.toBe("RESOLVED");

    const decisive = computeConsensus({
      votes: [1, 1, 1, 1, -1], // net 3 / 5 = 0.6
      replySides: ["FOR", "FOR"],
    });
    expect(decisive.state).toBe("RESOLVED");
    expect(decisive.winningSide).toBe("FOR");
  });

  it("does not resolve without enough backing replies", () => {
    const r = computeConsensus({
      votes: [1, 1, 1, 1],
      replySides: ["FOR"], // only 1 backing reply
    });
    expect(r.state).toBe("EMERGING");
    expect(MIN_REPLIES_BACKING).toBe(2);
  });

  it("detects AGAINST consensus symmetrically", () => {
    const r = computeConsensus({
      votes: [-1, -1, -1],
      replySides: ["AGAINST", "AGAINST"],
    });
    expect(r.state).toBe("RESOLVED");
    expect(r.winningSide).toBe("AGAINST");
    expect(r.net).toBe(-3);
  });

  it("exposes the resolve threshold constants", () => {
    expect(MIN_VOTES_RESOLVE).toBe(3);
    expect(RESOLVE_AGREEMENT).toBe(0.6);
  });
});
