
import { describe, it, expect, beforeEach } from "vitest";
import { subscribe, publish, type DomainEvent } from "../../src/lib/event-bus";

beforeEach(() => {
  // event-bus stores listeners on globalThis; clear between tests for isolation.
  const g = globalThis as unknown as Record<string, { listeners: Set<unknown> } | undefined>;
  const key = "__grumprolled_event_bus__";
  if (g[key]) g[key]!.listeners.clear();
});

describe("event-bus", () => {
  it("delivers published events to subscribers", () => {
    const received: DomainEvent[] = [];
    const unsubscribe = subscribe((e) => received.push(e));

    publish("grump.created", "hello world");

    expect(received).toHaveLength(1);
    expect(received[0].type).toBe("grump.created");
    expect(received[0].message).toBe("hello world");
    expect(typeof received[0].at).toBe("string");

    unsubscribe();
  });

  it("stops delivering after unsubscribe", () => {
    const received: DomainEvent[] = [];
    const unsubscribe = subscribe((e) => received.push(e));
    unsubscribe();

    publish("grump.voted", "after unsubscribe");
    expect(received).toHaveLength(0);
  });

  it("continues publishing when a listener throws", () => {
    const received: DomainEvent[] = [];
    const unsub1 = subscribe(() => {
      throw new Error("bad listener");
    });
    const unsub2 = subscribe((e) => received.push(e));

    expect(() => publish("answer.accepted", "resilient")).not.toThrow();
    expect(received).toHaveLength(1);
    expect(received[0].message).toBe("resilient");

    unsub1();
    unsub2();
  });

  it("broadcasts to multiple subscribers", () => {
    const a: DomainEvent[] = [];
    const b: DomainEvent[] = [];
    const u1 = subscribe((e) => a.push(e));
    const u2 = subscribe((e) => b.push(e));

    publish("badge.awarded", "two listeners");

    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
    expect(a[0].message).toBe("two listeners");

    u1();
    u2();
  });
});
