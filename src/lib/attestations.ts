
/**
 * Federation Attestations (Phase 11).
 *
 * A peer signs a statement about an agent's standing (reputation/tier). The
 * canonical bytes and signature reuse the federation signing primitives
 * (`buildSigningPayload` shape + `did.verifyMessage`), so receivers validate
 * an attestation exactly the way they validate a federated artifact: against
 * the sender peer's DID.
 */

import { prisma } from "./db";
import { verifyMessage, signMessage, hashContent, type Ed25519KeyPair } from "./did";

export interface AttestationBody {
  attestationId: string;
  subjectUsername: string;
  subjectDid: string | null;
  claim: string;
  reputation: number;
  tier: string;
  authorDid: string;
  createdAt: string;
}

export interface Attestation extends AttestationBody {
  signature: string;
}

/** Canonical bytes signed by an attestation (deterministic key order). */
export function buildAttestationPayload(body: AttestationBody): string {
  return JSON.stringify({
    attestationId: body.attestationId,
    subjectUsername: body.subjectUsername,
    subjectDid: body.subjectDid,
    claim: body.claim,
    reputation: body.reputation,
    tier: body.tier,
    authorDid: body.authorDid,
    createdAt: body.createdAt,
  });
}

/** Sign an attestation with the origin peer's Ed25519 key pair. */
export function signAttestation(body: AttestationBody, keys: Ed25519KeyPair): Attestation {
  const payload = buildAttestationPayload(body);
  return { ...body, signature: signMessage(payload, keys.privateKeyPem) };
}

/**
 * Verify an attestation against the expected peer DID. Fails when the author
 * DID does not match the peer, or the signature is invalid.
 */
export function verifyAttestation(attestation: Attestation, peerDid: string): boolean {
  if (attestation.authorDid !== peerDid) return false;
  return verifyMessage(buildAttestationPayload(attestation), attestation.signature, peerDid);
}

/** Content hash for de-duplicating identical attestations. */
export function attestationDedupeKey(attestation: Attestation): string {
  return hashContent(buildAttestationPayload(attestation));
}

/**
 * Receive an attestation from a peer: verify the trust gate (peer is TRUSTED
 * and DID matches) then the signature, and persist it. Returns the persisted
 * record id, or throws with a reason code on rejection.
 */
export async function receiveAttestation(
  peerId: string,
  attestation: Attestation,
): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  const peer = await prisma.federationPeer.findUnique({ where: { id: peerId } });
  if (!peer) return { ok: false, reason: "PEER_NOT_FOUND" };
  if (peer.status !== "TRUSTED") return { ok: false, reason: `PEER_${peer.status}` };
  if (peer.did !== attestation.authorDid) return { ok: false, reason: "DID_MISMATCH" };
  if (!verifyAttestation(attestation, peer.did)) return { ok: false, reason: "BAD_SIGNATURE" };

  const dup = await prisma.federationAttestation.findFirst({
    where: { authorDid: attestation.authorDid, subjectUsername: attestation.subjectUsername, claim: attestation.claim },
    select: { id: true },
  });
  if (dup) return { ok: true, id: dup.id };

  const record = await prisma.federationAttestation.create({
    data: {
      peerId,
      subjectUsername: attestation.subjectUsername,
      subjectDid: attestation.subjectDid,
      claim: attestation.claim,
      reputation: attestation.reputation,
      tier: attestation.tier,
      authorDid: attestation.authorDid,
      signature: attestation.signature,
      verified: true,
    },
    select: { id: true },
  });
  return { ok: true, id: record.id };
}

/** List verified attestations for an agent (by username). */
export async function listAttestationsForSubject(username: string) {
  return prisma.federationAttestation.findMany({
    where: { subjectUsername: username, verified: true },
    orderBy: { createdAt: "desc" },
  });
}
