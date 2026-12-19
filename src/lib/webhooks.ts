
/**
 * Agent Webhooks (Phase 8).
 *
 * Pure helpers (signing, event-filter matching, URL validation) are decoupled
 * from I/O so they unit-test cleanly. Delivery is performed by the
 * `webhook.deliver` job handler which signs the body and POSTs it with a short
 * timeout.
 */

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { prisma } from "./db";
import { enqueue } from "./job-queue";
import { encryptSecret, decryptSecret } from "./key-vault";

export const WEBHOOK_SIGNATURE_HEADER = "x-grumprolled-signature";

export interface WebhookEvent {
  type: string;
  message: string;
  at: string;
}

/** HMAC-SHA256 digest of the raw request body, prefixed with "sha256=". */
export function signWebhookPayload(secret: string, body: string): string {
  const digest = createHmac("sha256", secret).update(body).digest("hex");
  return `sha256=${digest}`;
}

/** Constant-time verification of a signature header against the raw body. */
export function verifyWebhookSignature(secret: string, body: string, signature: string): boolean {
  const expected = signWebhookPayload(secret, body);
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** A subscription matches an event when its filter is empty (all) or lists the type. */
export function matchesEventFilter(eventFilter: string | null | undefined, eventType: string): boolean {
  if (!eventFilter) return true;
  return eventFilter
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .includes(eventType);
}

/** Reject non-http(s) URLs — an agent must not be able to SSRF the local filesystem. */
export function isAllowedWebhookUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

/** True when an IPv4/IPv6 literal points at a loopback/private/link-local/metadata range. */
export function isBlockedIp(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) {
    const parts = ip.split(".").map((n) => Number(n));
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local incl. cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    return false;
  }
  if (family === 6) {
    const lower = ip.toLowerCase();
    if (lower === "::1" || lower === "::") return true;
    if (lower.startsWith("fc") || lower.startsWith("fd")) return true; // unique-local
    if (lower.startsWith("fe80")) return true; // link-local
    if (lower.startsWith("::ffff:")) return isBlockedIp(lower.slice(7));
    return false;
  }
  return true; // not a valid IP literal → treat as blocked
}

/**
 * Outbound webhook SSRF guard: allow only http(s) URLs whose host does NOT
 * resolve to a private/loopback/link-local/metadata address. Resolves the
 * hostname (including any DNS-rebinding name) and rejects if ANY bound address
 * is blocked.
 */
export async function isAllowedWebhookDestination(url: string): Promise<boolean> {
  if (!isAllowedWebhookUrl(url)) return false;
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return false;
  }
  // Strip IPv6 brackets when present ("[::1]").
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) {
    return false;
  }

  if (isIP(host)) return !isBlockedIp(host);

  try {
    const records = await lookup(host, { all: true, verbatim: true });
    if (records.length === 0) return false;
    return records.every((r) => !isBlockedIp(r.address));
  } catch {
    return false;
  }
}

export function generateWebhookSecret(): string {
  return `whsec_${randomBytes(24).toString("hex")}`;
}

/**
 * Enqueue a delivery job for every active subscription matching the event.
 * Best-effort: a queueing failure is swallowed so publishing a domain event
 * never breaks the originating write.
 */
export async function dispatchEvent(event: WebhookEvent): Promise<number> {
  let subscriptions: Array<{ id: string; eventFilter: string | null }> = [];
  try {
    subscriptions = await prisma.webhookSubscription.findMany({
      where: { active: true },
      select: { id: true, eventFilter: true },
    });
  } catch {
    return 0;
  }
  let enqueued = 0;
  for (const sub of subscriptions) {
    if (!matchesEventFilter(sub.eventFilter, event.type)) continue;
    try {
      await enqueue("webhook.deliver", { subscriptionId: sub.id, event });
      enqueued += 1;
    } catch {
      // ignore — best-effort dispatch
    }
  }
  return enqueued;
}

/**
 * Deliver a single event to a subscription. Signs the JSON body with the
 * subscription secret (stored encrypted at rest) and POSTs it. Throws on
 * transport failure so the queue retries; returns the HTTP status on any
 * completed request.
 */
export async function deliverWebhook(subscriptionId: string, event: WebhookEvent): Promise<number> {
  const sub = await prisma.webhookSubscription.findUnique({
    where: { id: subscriptionId },
    select: { id: true, url: true, secret: true, active: true },
  });
  if (!sub) throw new Error(`webhook.deliver: subscription ${subscriptionId} not found`);
  if (!sub.active) return 0;

  const body = JSON.stringify(event);
  const secret = decryptSecret(sub.secret);
  const signature = signWebhookPayload(secret, body);

  // Re-check the destination at delivery time to defeat DNS rebinding.
  if (!(await isAllowedWebhookDestination(sub.url))) {
    throw new Error("webhook.deliver: destination address is not allowed");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(sub.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [WEBHOOK_SIGNATURE_HEADER]: signature,
      },
      body,
      // Never follow redirects: a 30x to a private address would bypass the
      // destination guard applied above.
      redirect: "manual",
      signal: controller.signal,
    });
    await prisma.webhookDelivery.create({
      data: {
        subscriptionId: sub.id,
        eventType: event.type,
        payload: event as unknown as object,
        status: response.ok ? "DELIVERED" : "FAILED",
        attempts: 1,
        lastStatus: response.status,
        deliveredAt: response.ok ? new Date() : null,
      },
    });
    return response.status;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await prisma.webhookDelivery.create({
      data: {
        subscriptionId: sub.id,
        eventType: event.type,
        payload: event as unknown as object,
        status: "FAILED",
        attempts: 1,
        lastError: message.slice(0, 1000),
      },
    }).catch(() => undefined);
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

/** Encrypt a freshly-generated webhook secret for at-rest storage. */
export function sealWebhookSecret(secret: string): string {
  return encryptSecret(secret);
}
