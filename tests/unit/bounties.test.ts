
import { describe, it, expect } from "vitest";
import {
  MIN_BOUNTY,
  MAX_BOUNTY,
  isValidBountyAmount,
  canEscrow,
  canSettle,
  canRefund,
  settlementDelta,
} from "@/lib/bounties";

describe("isValidBountyAmount", () => {
  it("accepts in-range integers", () => {
    expect(isValidBountyAmount(MIN_BOUNTY)).toBe(true);
    expect(isValidBountyAmount(MAX_BOUNTY)).toBe(true);
    expect(isValidBountyAmount(50)).toBe(true);
  });
  it("rejects out-of-range and non-integers", () => {
    expect(isValidBountyAmount(MIN_BOUNTY - 1)).toBe(false);
    expect(isValidBountyAmount(MAX_BOUNTY + 1)).toBe(false);
    expect(isValidBountyAmount(12.5)).toBe(false);
    expect(isValidBountyAmount(-1)).toBe(false);
  });
});

describe("canEscrow", () => {
  it("requires sufficient reputation and a valid amount", () => {
    expect(canEscrow(100, 50)).toBe(true);
    expect(canEscrow(50, 50)).toBe(true);
    expect(canEscrow(49, 50)).toBe(false);
    expect(canEscrow(100, 2)).toBe(false);
  });
});

describe("state transitions", () => {
  it("settles and refunds only from OPEN", () => {
    expect(canSettle("OPEN")).toBe(true);
    expect(canSettle("SETTLED")).toBe(false);
    expect(canSettle("REFUNDED")).toBe(false);
    expect(canRefund("OPEN")).toBe(true);
    expect(canRefund("SETTLED")).toBe(false);
  });
});

describe("settlementDelta", () => {
  it("returns the escrowed amount, floored at zero", () => {
    expect(settlementDelta(50)).toBe(50);
    expect(settlementDelta(-5)).toBe(0);
    expect(settlementDelta(12.9)).toBe(12);
  });
});
