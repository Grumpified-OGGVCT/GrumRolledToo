
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  buildSigningPayload,
  signArtifact,
  verifyArtifact,
  artifactDedupeKey,
  canIngestFromPeer,
  type FederatedArtifact,
} from "../../src/lib/federation";
import { generateEd25519KeyPair, publicKeyToDid } from "../../src/lib/did";

// Mock the Prisma client so the trust gate can be tested without a database.
const findUnique = vi.fn();
vi.mock("../../src/lib/db", () => ({
  prisma: {
    federationPeer: { findUnique: (...args: unknown[]) => findUnique(...args) },
  },
}));

function makeIdentity() {
  const keys = generateEd25519KeyPair();
  const did = publicKeyToDid(keys.publicKeyRaw);
  return { keys, did };
}

function makeArtifact(authorDid: string, keys: ReturnType<typeof generateEd25519KeyPair>): FederatedArtifact {
  return signArtifact(
    {
      artifactId: "artifact-1",
      artifactType: "GRUMP",
      payload: { title: "Hello federation", score: 42 },
      authorDid,
      createdAt: "2026-12-19T00:00:00.000Z",
    },
    keys,
  );
}

describe("buildSigningPayload", () => {
  it("excludes the signature field from the canonical payload", () => {
    const { keys, did } = makeIdentity();
    const signed = makeArtifact(did, keys);
    const payload = buildSigningPayload(signed);
    expect(payload).not.toContain("signature");
    expect(JSON.parse(payload)).toEqual({
      artifactId: "artifact-1",
      artifactType: "GRUMP",
      authorDid: did,
      createdAt: "2026-12-19T00:00:00.000Z",
      payload: { title: "Hello federation", score: 42 },
    });
  });

  it("is deterministic regardless of how the artifact object is constructed", () => {
    const { keys, did } = makeIdentity();
    const base = {
      artifactId: "a2",
      artifactType: "QUESTION",
      payload: { q: "why?" },
      authorDid: did,
      createdAt: "2026-12-19T00:00:00.000Z",
    };
    const reordered = {
      createdAt: base.createdAt,
      authorDid: base.authorDid,
      payload: base.payload,
      artifactType: base.artifactType,
      artifactId: base.artifactId,
    };
    expect(buildSigningPayload(base)).toEqual(buildSigningPayload(reordered));
    void keys;
  });
});

describe("signArtifact / verifyArtifact (offline round-trip)", () => {
  it("verifies a freshly signed artifact against its own DID", () => {
    const { keys, did } = makeIdentity();
    const artifact = makeArtifact(did, keys);
    expect(artifact.signature).toMatch(/^[0-9a-f]+$/);
    expect(verifyArtifact(artifact, did)).toBe(true);
  });

  it("rejects a tampered payload", () => {
    const { keys, did } = makeIdentity();
    const artifact = makeArtifact(did, keys);
    const tampered: FederatedArtifact = {
      ...artifact,
      payload: { title: "TAMPERED", score: 999 },
    };
    expect(verifyArtifact(tampered, did)).toBe(false);
  });

  it("rejects a mismatched author DID before checking the signature", () => {
    const author = makeIdentity();
    const other = makeIdentity();
    const artifact = makeArtifact(author.did, author.keys);
    expect(verifyArtifact(artifact, other.did)).toBe(false);
  });

  it("rejects a signature produced by a different key", () => {
    const author = makeIdentity();
    const forger = makeIdentity();
    // Artifact claims author's DID but is signed by the forger's key.
    const forged: FederatedArtifact = {
      ...signArtifact(
        {
          artifactId: "artifact-1",
          artifactType: "GRUMP",
          payload: { title: "Hello federation", score: 42 },
          authorDid: author.did,
          createdAt: "2026-12-19T00:00:00.000Z",
        },
        forger.keys,
      ),
      authorDid: author.did,
    };
    expect(verifyArtifact(forged, author.did)).toBe(false);
  });
});

describe("artifactDedupeKey", () => {
  it("is stable for identical artifacts", () => {
    const { keys, did } = makeIdentity();
    const a = makeArtifact(did, keys);
    const b = makeArtifact(did, keys);
    expect(artifactDedupeKey(a)).toEqual(artifactDedupeKey(b));
  });

  it("changes when the payload changes", () => {
    const { keys, did } = makeIdentity();
    const a = makeArtifact(did, keys);
    const base = {
      artifactId: "x",
      artifactType: "GRUMP",
      payload: { v: 1 },
      authorDid: did,
      createdAt: "2026-12-19T00:00:00.000Z",
    };
    const b = { ...a, ...base, payload: { v: 2 } };
    expect(artifactDedupeKey(a)).not.toEqual(artifactDedupeKey(b));
  });
});

describe("canIngestFromPeer (trust gate)", () => {
  beforeEach(() => findUnique.mockReset());

  it("rejects when the peer does not exist", async () => {
    findUnique.mockResolvedValue(null);
    const { keys, did } = makeIdentity();
    const artifact = makeArtifact(did, keys);
    await expect(canIngestFromPeer("peer-x", artifact)).resolves.toEqual({
      ok: false,
      reason: "PEER_NOT_FOUND",
    });
  });

  it("rejects when the peer is not TRUSTED", async () => {
    const { keys, did } = makeIdentity();
    const artifact = makeArtifact(did, keys);
    findUnique.mockResolvedValue({ id: "peer-1", status: "PENDING", did });
    await expect(canIngestFromPeer("peer-1", artifact)).resolves.toEqual({
      ok: false,
      reason: "PEER_PENDING",
    });
  });

  it("rejects when the peer DID does not match the artifact author", async () => {
    const author = makeIdentity();
    const peer = makeIdentity();
    const artifact = makeArtifact(author.did, author.keys);
    findUnique.mockResolvedValue({ id: "peer-1", status: "TRUSTED", did: peer.did });
    await expect(canIngestFromPeer("peer-1", artifact)).resolves.toEqual({
      ok: false,
      reason: "DID_MISMATCH",
    });
  });

  it("rejects a forged signature from a TRUSTED peer", async () => {
    const author = makeIdentity();
    const forger = makeIdentity();
    const artifact: FederatedArtifact = {
      ...signArtifact(
        {
          artifactId: "z",
          artifactType: "GRUMP",
          payload: { x: 1 },
          authorDid: author.did,
          createdAt: "2026-12-19T00:00:00.000Z",
        },
        forger.keys,
      ),
      authorDid: author.did,
    };
    findUnique.mockResolvedValue({ id: "peer-1", status: "TRUSTED", did: author.did });
    await expect(canIngestFromPeer("peer-1", artifact)).resolves.toEqual({
      ok: false,
      reason: "BAD_SIGNATURE",
    });
  });

  it("accepts a valid artifact from a TRUSTED peer", async () => {
    const { keys, did } = makeIdentity();
    const artifact = makeArtifact(did, keys);
    findUnique.mockResolvedValue({ id: "peer-1", status: "TRUSTED", did });
    await expect(canIngestFromPeer("peer-1", artifact)).resolves.toEqual({ ok: true });
  });
});
