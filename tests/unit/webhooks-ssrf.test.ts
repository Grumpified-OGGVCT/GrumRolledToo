
import { describe, it, expect } from "vitest";
import {
  isAllowedWebhookUrl,
  isBlockedIp,
  isAllowedWebhookDestination,
} from "../../src/lib/webhooks";

describe("webhook SSRF guard", () => {
  it("blocks loopback, private, link-local and metadata IP literals", () => {
    const blocked = [
      "127.0.0.1",
      "10.0.0.5",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.10",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "::1",
      "::",
      "fc00::1",
      "fd12:3456::1",
      "fe80::1",
      "::ffff:127.0.0.1",
    ];
    for (const ip of blocked) {
      expect(isBlockedIp(ip), `${ip} should be blocked`).toBe(true);
    }
  });

  it("allows public IP literals", () => {
    expect(isBlockedIp("93.184.216.34")).toBe(false);
    expect(isBlockedIp("8.8.8.8")).toBe(false);
    expect(isBlockedIp("2606:4700:4700::1111")).toBe(false);
  });

  it("isAllowedWebhookUrl still requires http(s)", () => {
    expect(isAllowedWebhookUrl("https://example.com/hook")).toBe(true);
    expect(isAllowedWebhookUrl("http://example.com/hook")).toBe(true);
    expect(isAllowedWebhookUrl("file:///etc/passwd")).toBe(false);
    expect(isAllowedWebhookUrl("ftp://example.com")).toBe(false);
    expect(isAllowedWebhookUrl("not a url")).toBe(false);
  });

  it("isAllowedWebhookDestination rejects localhost and private literals", async () => {
    expect(await isAllowedWebhookDestination("http://localhost/hook")).toBe(false);
    expect(await isAllowedWebhookDestination("http://127.0.0.1:4692/hook")).toBe(false);
    expect(await isAllowedWebhookDestination("http://169.254.169.254/latest/meta-data/")).toBe(false);
    expect(await isAllowedWebhookDestination("http://[::1]/hook")).toBe(false);
    expect(await isAllowedWebhookDestination("http://app.local/hook")).toBe(false);
  });

  it("isAllowedWebhookDestination allows a public IP literal", async () => {
    expect(await isAllowedWebhookDestination("https://93.184.216.34/hook")).toBe(true);
  });
});
