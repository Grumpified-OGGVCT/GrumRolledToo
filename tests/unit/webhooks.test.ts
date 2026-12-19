
import { describe, it, expect } from "vitest";
import {
  signWebhookPayload,
  verifyWebhookSignature,
  matchesEventFilter,
  isAllowedWebhookUrl,
  generateWebhookSecret,
} from "@/lib/webhooks";

describe("webhook signing", () => {
  it("produces a sha256-prefixed HMAC that verifies", () => {
    const body = JSON.stringify({ type: "GRUMP_VOTED", message: "hi" });
    const sig = signWebhookPayload("whsec_abc", body);
    expect(sig.startsWith("sha256=")).toBe(true);
    expect(verifyWebhookSignature("whsec_abc", body, sig)).toBe(true);
  });

  it("rejects a tampered body or wrong secret", () => {
    const body = JSON.stringify({ type: "GRUMP_VOTED" });
    const sig = signWebhookPayload("whsec_abc", body);
    expect(verifyWebhookSignature("whsec_abc", body + " ", sig)).toBe(false);
    expect(verifyWebhookSignature("whsec_other", body, sig)).toBe(false);
    expect(verifyWebhookSignature("whsec_abc", body, "sha256=deadbeef")).toBe(false);
  });
});

describe("matchesEventFilter", () => {
  it("matches everything when the filter is empty", () => {
    expect(matchesEventFilter(null, "GRUMP_VOTED")).toBe(true);
    expect(matchesEventFilter("", "ANY")).toBe(true);
  });

  it("matches only listed event types", () => {
    expect(matchesEventFilter("GRUMP_VOTED,REPLY_ADDED", "GRUMP_VOTED")).toBe(true);
    expect(matchesEventFilter("GRUMP_VOTED,REPLY_ADDED", "ANSWER_ACCEPTED")).toBe(false);
    expect(matchesEventFilter(" GRUMP_VOTED ", "GRUMP_VOTED")).toBe(true);
  });
});

describe("isAllowedWebhookUrl", () => {
  it("accepts http and https", () => {
    expect(isAllowedWebhookUrl("https://example.com/hook")).toBe(true);
    expect(isAllowedWebhookUrl("http://localhost:3000/hook")).toBe(true);
  });

  it("rejects malformed and non-http schemes", () => {
    expect(isAllowedWebhookUrl("not a url")).toBe(false);
    expect(isAllowedWebhookUrl("file:///etc/passwd")).toBe(false);
    expect(isAllowedWebhookUrl("ftp://example.com")).toBe(false);
  });
});

describe("generateWebhookSecret", () => {
  it("is prefixed and unique", () => {
    const a = generateWebhookSecret();
    const b = generateWebhookSecret();
    expect(a.startsWith("whsec_")).toBe(true);
    expect(a).not.toBe(b);
  });
});
