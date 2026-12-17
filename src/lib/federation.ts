
import { prisma } from "./db";
import { verifyMessage, hashContent, signMessage, type Ed25519KeyPair } from "./did";
import { publish } from "./event-bus";

/**
 * Federation — cross-instance trust & content exchange.
 *
 * Trust is anchored on each peer's DID (DID:Key Ed25519). Every exchanged
 * artifact carries a signature that is verified against the peer's DID before
 * it is ingested. The Prisma models are:
 *   - FederationPeer: name/baseUrl/did/publicKeyPem/status/inboundKey/lastSyncAt/lastCursor
 *   - FederationLog:  peerId/direction/artifactId/artifactType/signature/verified/result/detail
 */

export type PeerStatus = "PENDING" | "TRUSTED" | "BLOCKED";
export type SyncDirection = "PULL" | "PUSH";
export type SyncResult = "OK" | "REJECTED" | "DUPLICATE";

/** A portable, DID-signed artifact exchanged between instances. */
export interface FederatedArtifact {
  /** Stable id of the artifact on the origin instance. */
  artifactId: string;
  /** e.g. "GRUMP" | "QUESTION" | "SKILL" | "KNOWLEDGE" */
  artifactType: string;
  /** JSON-serialisable content payload. */
  payload: unknown;
  /** Origin author DID (the signing identity). */
  authorDid: string;
  /** Hex Ed25519 signature over the canonical signing payload. */
  signature: string;
  /** ISO-8601 creation timestamp. */
  createdAt: string;
}

/**
 * Canonical bytes signed by a federated artifact. Deterministic ordering of
 * keys guarantees sender and verifier hash identical bytes.
 */
export function buildSigningPayload(artifact: Omit<FederatedArtifact, "signature">): string {
  return JSON.stringify({
    artifactId: artifact.artifactId,
    artifactType: artifact.artifactType,
    authorDid: artifact.authorDid,
    createdAt: artifact.createdAt,
    payload: artifact.payload,
  });
}

/** Sign an artifact with the origin instance's Ed25519 key pair. */
export function signArtifact(
  artifact: Omit<FederatedArtifact, "signature">,
  keys: Ed25519KeyPair,
): FederatedArtifact {
  const payload = buildSigningPayload(artifact);
  return { ...artifact, signature: signMessage(payload, keys.privateKeyPem) };
}

/**
 * Verify a federated artifact against a peer's DID. Returns false when the
 * artifact's author DID does not match the expected peer DID, or the signature
 * does not validate.
 */
export function verifyArtifact(artifact: FederatedArtifact, peerDid: string): boolean {
  if (artifact.authorDid !== peerDid) return false;
  const payload = buildSigningPayload(artifact);
  return verifyMessage(payload, artifact.signature, peerDid);
}

/** Content hash used to detect duplicate artifacts already ingested. */
export function artifactDedupeKey(artifact: FederatedArtifact): string {
  return hashContent(buildSigningPayload(artifact));
}

/**
 * Trust gate: an artifact may only be ingested from a TRUSTED peer whose DID
 * matches the artifact author. Anything else is rejected.
 */
export async function canIngestFromPeer(
  peerId: string,
  artifact: FederatedArtifact,
): Promise<{ ok: boolean; reason?: string }> {
  const peer = await prisma.federationPeer.findUnique({ where: { id: peerId } });
  if (!peer) return { ok: false, reason: "PEER_NOT_FOUND" };
  if (peer.status !== "TRUSTED") return { ok: false, reason: `PEER_${peer.status}` };
  if (peer.did !== artifact.authorDid) return { ok: false, reason: "DID_MISMATCH" };
  if (!verifyArtifact(artifact, peer.did)) return { ok: false, reason: "BAD_SIGNATURE" };
  return { ok: true };
}

/**
 * Ingest a single federated artifact. Enforces the trust gate, de-duplicates
 * via the FederationLog artifactId index, and records the outcome. Returns the
 * recorded result so callers can report per-artifact status.
 */
export async function ingestArtifact(
  peerId: string,
  artifact: FederatedArtifact,
  direction: SyncDirection = "PULL",
): Promise<SyncResult> {
  const gate = await canIngestFromPeer(peerId, artifact);
  if (!gate.ok) {
    await prisma.federationLog.create({
      data: {
        peerId,
        direction,
        artifactId: artifact.artifactId,
        artifactType: artifact.artifactType,
        signature: artifact.signature,
        verified: false,
        result: "REJECTED",
        detail: gate.reason ?? "REJECTED",
      },
    });
    return "REJECTED";
  }

  // De-dupe: an artifact already recorded as OK for this peer is a DUPLICATE.
  const existing = await prisma.federationLog.findFirst({
    where: { peerId, artifactId: artifact.artifactId, result: "OK" },
    select: { id: true },
  });

  const result: SyncResult = existing ? "DUPLICATE" : "OK";

  await prisma.federationLog.create({
    data: {
      peerId,
      direction,
      artifactId: artifact.artifactId,
      artifactType: artifact.artifactType,
      signature: artifact.signature,
      verified: true,
      result,
      detail: existing ? "Already ingested" : null,
    },
  });

  if (result === "OK") {
    publish(
      "federation.artifact.ingested",
      `Peer ${peerId} ingested ${artifact.artifactType} ${artifact.artifactId}`,
    );
  }

  return result;
}

/** Record the outcome of a PUSH to a peer and advance its sync cursor. */
export async function recordPush(
  peerId: string,
  artifact: FederatedArtifact,
  result: SyncResult,
  detail?: string,
): Promise<void> {
  await prisma.federationLog.create({
    data: {
      peerId,
      direction: "PUSH",
      artifactId: artifact.artifactId,
      artifactType: artifact.artifactType,
      signature: artifact.signature,
      verified: result !== "REJECTED",
      result,
      detail: detail ?? null,
    },
  });
  await prisma.federationPeer.update({
    where: { id: peerId },
    data: { lastSyncAt: new Date(), lastCursor: artifact.artifactId },
  });
}

/** List trusted peers eligible for content exchange. */
export async function listTrustedPeers() {
  return prisma.federationPeer.findMany({
    where: { status: "TRUSTED" },
    orderBy: { createdAt: "desc" },
  });
}
