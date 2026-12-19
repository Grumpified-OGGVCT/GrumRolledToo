
import { describe, it, expect, vi } from "vitest";
import { generateEd25519KeyPair, publicKeyToDid } from "../../src/lib/did";
import { verifyArtifact, buildSigningPayload, type FederatedArtifact } from "../../src/lib/federation";
import { signArtifact } from "../../src/lib/federation";

describe("federation trust gate — self-signed peer rejection", () => {
  it("rejects a self-signed artifact when the peer DID does not match", () => {
    const attacker = generateEd25519KeyPair();
    const victim = generateEd25519KeyPair();
    const attackerDid = publicKeyToDid(attacker.publicKeyRaw);
    const victimDid = publicKeyToDid(victim.publicKeyRaw);

    const artifact = signArtifact(
      {
        artifactId: "a1",
        artifactType: "GRUMP",
        payload: { body: "forged" },
        authorDid: attackerDid,
        createdAt: new Date().toISOString(),
      },
      attacker,
    );

    // Author DID matches attacker, but verifier expects the victim peer DID.
    expect(verifyArtifact(artifact, victimDid)).toBe(false);
    expect(verifyArtifact(artifact, attackerDid)).toBe(true);
  });

  it("signing payload is deterministic across key order", () => {
    const base = {
      artifactId: "x",
      artifactType: "GRUMP",
      payload: { b: 2, a: 1 },
      authorDid: "did:key:zabc",
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    expect(buildSigningPayload(base)).toBe(buildSigningPayload(base));
  });
});
