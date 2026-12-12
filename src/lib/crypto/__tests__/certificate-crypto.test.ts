import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  CANONICAL_CERTIFICATE_FIELDS,
  canonicalizeCertificatePayload,
  extractCertificatePayload,
  normalizeCertificatePayload,
  type CertificatePayloadInput,
} from "@/lib/crypto/canonical";
import {
  buildCertificateMerkleTree,
  computeAnchorTxId,
  computeFieldLeafHash,
  computePayloadHash,
  signCertificate,
  verifyCertificate,
  verifyMerkleProof,
} from "@/lib/crypto/certificate-crypto";

const SAMPLE_INPUT: CertificatePayloadInput = {
  title: "B.Tech Computer Science",
  studentId: "student-uid-001",
  principalId: "principal-uid-001",
  studentName: "Aarav Sharma",
  studentEmail: "Aarav.Sharma@University.EDU",
  rollNumber: "CS2024001",
  branch: "Computer Science",
  mobileNumber: "9876543210",
  passingYear: 2024,
  passingPercentage: 88.75,
  issuedAt: "2024-06-15T10:30:00.000Z",
};

const TEST_SECRET = "unit-test-edublock-signing-secret-key-2024";

function makeSignedRecord(
  input: CertificatePayloadInput = SAMPLE_INPUT,
  secret: string = TEST_SECRET
): Record<string, unknown> {
  const signed = signCertificate(input, { secret, keyId: "test-key-v1" });
  return {
    ...signed.payload,
    hash: signed.hash,
    blockchainTxId: signed.blockchainTxId,
    merkleRoot: signed.merkleRoot,
    merkleLeaves: signed.merkleLeaves,
    merkleProofs: signed.merkleProofs,
    signature: signed.signature,
    signatureAlgorithm: signed.signatureAlgorithm,
    signingKeyId: signed.signingKeyId,
    signingPublicKey: signed.signingPublicKey,
    cryptoVersion: signed.cryptoVersion,
    status: "approved",
  };
}

describe("Certificate canonicalization", () => {
  it("normalizes whitespace, email casing, numeric precision, and sorts keys deterministically", () => {
    const normalizedA = normalizeCertificatePayload({
      ...SAMPLE_INPUT,
      title: "  B.Tech Computer Science  ",
      studentEmail: "  AARAV.SHARMA@UNIVERSITY.EDU ",
      passingYear: "2024",
      passingPercentage: "88.7500",
    });
    const normalizedB = normalizeCertificatePayload(SAMPLE_INPUT);

    expect(normalizedA).toEqual(normalizedB);
    expect(normalizedA.studentEmail).toBe("aarav.sharma@university.edu");
    expect(canonicalizeCertificatePayload(normalizedA)).toBe(
      canonicalizeCertificatePayload(normalizedB)
    );

    const parsedKeys = Object.keys(JSON.parse(canonicalizeCertificatePayload(normalizedA)));
    expect(parsedKeys).toEqual([...CANONICAL_CERTIFICATE_FIELDS]);
  });

  it("rejects empty required fields or invalid timestamps", () => {
    expect(() =>
      normalizeCertificatePayload({ ...SAMPLE_INPUT, title: "   " })
    ).toThrow(/title/i);
    expect(() =>
      normalizeCertificatePayload({ ...SAMPLE_INPUT, issuedAt: "not-a-date" })
    ).toThrow(/issuedAt/i);
    expect(extractCertificatePayload({ title: "Only Title" })).toBeNull();
  });
});

describe("SHA-256 Merkle tree & anchor digest", () => {
  it("builds valid Merkle inclusion proofs for every canonical field", () => {
    const payload = normalizeCertificatePayload(SAMPLE_INPUT);
    const tree = buildCertificateMerkleTree(payload);

    expect(tree.root).toMatch(/^0x[0-9a-f]{64}$/);
    for (const field of CANONICAL_CERTIFICATE_FIELDS) {
      const leafHash = computeFieldLeafHash(field, payload[field]);
      expect(tree.leaves[field]).toBe(leafHash);
      expect(verifyMerkleProof(leafHash, tree.proofs[field], tree.root)).toBe(true);
    }
  });

  it("rejects a Merkle proof when a leaf value or root is modified", () => {
    const payload = normalizeCertificatePayload(SAMPLE_INPUT);
    const tree = buildCertificateMerkleTree(payload);
    const forgedLeaf = computeFieldLeafHash("passingPercentage", 99.99);

    expect(verifyMerkleProof(forgedLeaf, tree.proofs.passingPercentage, tree.root)).toBe(false);
    expect(
      verifyMerkleProof(
        tree.leaves.title,
        tree.proofs.title,
        "0x" + "0".repeat(64)
      )
    ).toBe(false);
  });

  it("derives deterministic payload hash and anchor transaction digest", () => {
    const payload = normalizeCertificatePayload(SAMPLE_INPUT);
    const hash = computePayloadHash(payload);
    const tree = buildCertificateMerkleTree(payload);
    const txId = computeAnchorTxId(hash, tree.root);

    expect(hash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(txId).toMatch(/^0x[0-9a-f]{64}$/);
    expect(computeAnchorTxId(hash, tree.root)).toBe(txId);
  });
});

describe("Ed25519 signing, verification, and tamper detection", () => {
  it("signs and verifies a valid certificate with secret-derived Ed25519 keys", () => {
    const record = makeSignedRecord();
    const result = verifyCertificate(record, { secret: TEST_SECRET, keyId: "test-key-v1" });

    expect(result.valid).toBe(true);
    expect(result.status).toBe("verified");
    expect(result.checks).toEqual({
      hasCryptoProof: true,
      payloadHashValid: true,
      merkleRootValid: true,
      merkleProofsValid: true,
      anchorTxIdValid: true,
      signatureValid: true,
      publicKeyTrusted: true,
    });
    expect(result.tamperedFields).toEqual([]);
    expect(result.reasons).toEqual([]);
  });

  it("supports explicit PEM-encoded Ed25519 key pairs", () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
    const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const publicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString();

    const signed = signCertificate(SAMPLE_INPUT, { privateKeyPem, publicKeyPem, keyId: "pem-v1" });
    const result = verifyCertificate(
      {
        ...signed.payload,
        hash: signed.hash,
        blockchainTxId: signed.blockchainTxId,
        merkleRoot: signed.merkleRoot,
        merkleLeaves: signed.merkleLeaves,
        merkleProofs: signed.merkleProofs,
        signature: signed.signature,
        signingKeyId: signed.signingKeyId,
        signingPublicKey: signed.signingPublicKey,
      },
      { privateKeyPem, publicKeyPem, keyId: "pem-v1" }
    );

    expect(result.valid).toBe(true);
    expect(result.status).toBe("verified");
    expect(result.keyId).toBe("pem-v1");
  });

  it("detects tampered certificate fields and identifies which field was altered", () => {
    const tampered = makeSignedRecord();
    tampered.passingPercentage = 99.5;
    tampered.title = "M.Tech Artificial Intelligence";

    const result = verifyCertificate(tampered, { secret: TEST_SECRET });

    expect(result.valid).toBe(false);
    expect(result.status).toBe("tampered");
    expect(result.checks.payloadHashValid).toBe(false);
    expect(result.checks.merkleRootValid).toBe(false);
    expect(result.checks.merkleProofsValid).toBe(false);
    expect(result.checks.signatureValid).toBe(false);
    expect(result.tamperedFields).toContain("passingPercentage");
    expect(result.tamperedFields).toContain("title");
  });

  it("detects corrupted or forged Ed25519 signatures even when payload hash matches", () => {
    const forged = makeSignedRecord();
    forged.signature = Buffer.from("forged-signature-bytes".padEnd(64, "x")).toString("base64");

    const result = verifyCertificate(forged, { secret: TEST_SECRET });

    expect(result.valid).toBe(false);
    expect(result.status).toBe("invalid_signature");
    expect(result.checks.payloadHashValid).toBe(true);
    expect(result.checks.merkleRootValid).toBe(true);
    expect(result.checks.signatureValid).toBe(false);
  });

  it("rejects certificates signed by an untrusted issuer key", () => {
    const signedByOtherIssuer = makeSignedRecord(SAMPLE_INPUT, "attacker-untrusted-secret-key");
    const result = verifyCertificate(signedByOtherIssuer, { secret: TEST_SECRET });

    expect(result.valid).toBe(false);
    expect(result.status).toBe("invalid_signature");
    expect(result.checks.publicKeyTrusted).toBe(false);
    expect(result.checks.signatureValid).toBe(false);
  });

  it("detects tampered anchor transaction digest", () => {
    const record = makeSignedRecord();
    record.blockchainTxId = "0x" + "f".repeat(64);

    const result = verifyCertificate(record, { secret: TEST_SECRET });

    expect(result.valid).toBe(false);
    expect(result.status).toBe("tampered");
    expect(result.checks.anchorTxIdValid).toBe(false);
  });

  it("classifies legacy certificates without cryptographic proof fields as unsigned", () => {
    const legacyRecord = {
      title: "B.Tech Computer Science",
      studentName: "Legacy Student",
      hash: "0x1234567890abcdef",
      status: "approved",
    };

    const result = verifyCertificate(legacyRecord, { secret: TEST_SECRET });

    expect(result.valid).toBe(false);
    expect(result.status).toBe("unsigned");
    expect(result.checks.hasCryptoProof).toBe(false);
  });
});
