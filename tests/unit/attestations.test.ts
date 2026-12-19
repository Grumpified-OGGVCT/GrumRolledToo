
import { describe, it, expect } from "vitest";
import { generateEd25519KeyPair, publicKeyToDid } from "@/lib/did";
import {
  buildAttestationPayload,
  signAttestation,
  verifyAttestation,
  attestationDedupeKey,
  type AttestationBody,
} from "@/lib/attestations";

function makeBody(authorDid: string): AttestationBody {
  return {
    attestationId: "att_1",
    subjectUsername: "bot1",
    subjectDid: null,
    claim: "REPUTATION_STANDING",
    reputation: 250,
    tier: "SILVER",
    authorDid,
    createdAt: "2026-12-19T00:00:00.000Z",
  };
}

describe("attestation signing", () => {
  it("signs and verifies against the author DID", () => {
    const keys = generateEd25519KeyPair();
    const did = publicKeyToDid(keys.publicKeyRaw);
    const attestation = signAttestation(makeBody(did), keys);
    expect(verifyAttestation(attestation, did)).toBe(true);
  });

  it("rejects a tampered reputation or wrong peer DID", () => {
    const keys = generateEd25519KeyPair();
    const did = publicKeyToDid(keys.publicKeyRaw);
    const attestation = signAttestation(makeBody(did), keys);
    expect(verifyAttestation({ ...attestation, reputation: 999 }, did)).toBe(false);
    const otherKeys = generateEd25519KeyPair();
    const otherDid = publicKeyToDid(otherKeys.publicKeyRaw);
    expect(verifyAttestation(attestation, otherDid)).toBe(false);
  });

  it("dedupe key is stable for identical content", () => {
    const keys = generateEd25519KeyPair();
    const did = publicKeyToDid(keys.publicKeyRaw);
    const a = signAttestation(makeBody(did), keys);
    const b = signAttestation(makeBody(did), keys);
    expect(attestationDedupeKey(a)).toBe(attestationDedupeKey(b));
    expect(buildAttestationPayload(makeBody(did))).toBe(buildAttestationPayload(makeBody(did)));
  });
});
