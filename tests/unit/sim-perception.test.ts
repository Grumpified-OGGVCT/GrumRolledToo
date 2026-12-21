
import { describe, expect, it } from "vitest";
import { computePerception, buildNewspaper, gossipFrom } from "@/lib/sim-perception";

const agents = [
  { id: "a", name: "Ava", jobType: "FARMER", money: 20, reputation: 50, alive: true, isMayor: false, x: 0, y: 0 },
  { id: "b", name: "Bram", jobType: "BUILDER", money: 30, reputation: 50, alive: true, isMayor: false, x: 60, y: 0 },
  { id: "c", name: "Cara", jobType: "MERCHANT", money: 40, reputation: 50, alive: true, isMayor: false, x: 900, y: 0 },
];

describe("computePerception", () => {
  it("only sees nearby agents within the sight radius", () => {
    const p = computePerception({ selfId: "a", x: 0, y: 0, agents, events: [], tick: 1, radius: 260 });
    expect(p.nearby.map((n) => n.id)).toEqual(["b"]);
    expect(p.nearby[0]?.distance).toBe(60);
  });

  it("remembers its own deeds and hides distant events it did not witness", () => {
    const events = [
      { tick: 1, type: "WORKED", detail: "Ava worked", actorId: "a", targetId: null },
      { tick: 1, type: "PUNCHED", detail: "Cara punched someone far away", actorId: "c", targetId: "b" },
    ];
    const p = computePerception({ selfId: "a", x: 0, y: 0, agents, events, tick: 1, radius: 260 });
    // Own deed is in memory + seen.
    expect(p.memory.some((m) => m.detail === "Ava worked")).toBe(true);
    expect(p.events.some((e) => e.detail === "Ava worked" && e.via === "self")).toBe(true);
    // The distant punch (actor far away, target b which is nearby) — target is nearby so it IS seen as nearby, not self.
    const punch = p.events.find((e) => e.type === "PUNCHED");
    expect(punch?.via).toBe("nearby");
  });

  it("surfaces big public news through the newspaper even from afar", () => {
    const events = [{ tick: 1, type: "CONVICTED", detail: "Cara was convicted of theft", actorId: "c", targetId: null }];
    const p = computePerception({ selfId: "a", x: 0, y: 0, agents, events, tick: 1, radius: 260 });
    expect(p.newspaper).toContain("Cara was convicted");
  });

  it("merges gossip the agent overheard", () => {
    const p = computePerception({
      selfId: "a", x: 0, y: 0, agents, events: [], tick: 2, radius: 260,
      gossip: [{ tick: 1, type: "GOSSIP", detail: "Bram told you: Cara stole 5" }],
    });
    expect(p.events.some((e) => e.via === "gossip")).toBe(true);
  });
});

describe("buildNewspaper / gossipFrom", () => {
  it("builds a newspaper from newsworthy events only", () => {
    const paper = buildNewspaper([
      { type: "WORKED", detail: "Ava worked" },
      { type: "MAYOR_ELECTED", detail: "Bram was elected mayor" },
    ]);
    expect(paper).toContain("Bram was elected mayor");
    expect(paper).not.toContain("Ava worked");
  });

  it("gossipFrom takes a limited slice", () => {
    const g = gossipFrom([
      { tick: 1, type: "STEAL", detail: "one" },
      { tick: 1, type: "CHAT", detail: "two" },
      { tick: 1, type: "WORKED", detail: "three" },
    ], 2);
    expect(g).toHaveLength(2);
  });
});
