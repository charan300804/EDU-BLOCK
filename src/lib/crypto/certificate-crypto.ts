import crypto from "node:crypto";
import type {
  CertificateCanonicalPayload,
  CertificateVerificationResult,
  MerkleProofStep,
} from "@/lib/types";
import {
  CANONICAL_CERTIFICATE_FIELDS,
  CERTIFICATE_CRYPTO_VERSION,
  canonicalizeCertificatePayload,
  extractCertificatePayload,
  normalizeCertificatePayload,
  type CertificatePayloadInput,
} from "@/lib/crypto/canonical";

const ED25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
const DEFAULT_DEV_SIGNING_SECRET =
  "edublock-dev-ephemeral-signing-key-configure-EDUBLOCK_SIGNING_SECRET-in-prod";
const DEFAULT_KEY_ID = "edublock-issuer-v1";

export interface SigningKeyOptions {
  privateKeyPem?: string;
  publicKeyPem?: string;
  secret?: string;
  keyId?: string;
}

export interface ResolvedKeyPair {
  privateKey: crypto.KeyObject;
  publicKey: crypto.KeyObject;
  publicKeyPem: string;
  keyId: string;
  isDefaultDevKey: boolean;
}

export interface CertificateMerkleTree {
  root: string;
  leaves: Record<string, string>;
  proofs: Record<string, MerkleProofStep[]>;
}

export interface SignedCertificateBundle {
  payload: CertificateCanonicalPayload;
  issuedAt: string;
  hash: string;
  blockchainTxId: string;
  merkleRoot: string;
  merkleLeaves: Record<string, string>;
  merkleProofs: Record<string, MerkleProofStep[]>;
  signature: string;
  signatureAlgorithm: "Ed25519";
  signingKeyId: string;
  signingPublicKey: string;
  cryptoVersion: typeof CERTIFICATE_CRYPTO_VERSION;
}

export function sha256Hex(data: string | Buffer): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function timingSafeHexEqual(a: string | undefined, b: string | undefined): boolean {
  if (typeof a !== "string" || typeof b !== "string") {
    return false;
  }
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Computes the domain-separated SHA-256 digest of a canonical certificate payload.
 */
export function computePayloadHash(payload: CertificateCanonicalPayload): string {
  const canonical = canonicalizeCertificatePayload(payload);
  return `0x${sha256Hex(`edublock:payload:v1:${canonical}`)}`;
}

/**
 * Computes the domain-separated leaf hash for an individual certificate field.
 */
export function computeFieldLeafHash(field: string, value: string | number): string {
  return sha256Hex(`edublock:leaf:v1:${field}:${String(value)}`);
}

/**
 * Computes an internal Merkle node hash from left and right child hashes.
 */
export function computeMerkleNodeHash(left: string, right: string): string {
  return sha256Hex(`edublock:node:v1:${left}:${right}`);
}

/**
 * Builds a deterministic binary SHA-256 Merkle tree over all canonical certificate fields,
 * producing the Merkle root, leaf hashes, and inclusion proofs for every field.
 */
export function buildCertificateMerkleTree(
  payload: CertificateCanonicalPayload
): CertificateMerkleTree {
  const orderedFields = [...CANONICAL_CERTIFICATE_FIELDS];
  const leaves: Record<string, string> = {};
  const leafHashes: string[] = [];

  for (const field of orderedFields) {
    const leafHash = computeFieldLeafHash(field, payload[field]);
    leaves[field] = leafHash;
    leafHashes.push(leafHash);
  }

  const layers: string[][] = [leafHashes];
  let current = leafHashes;

  while (current.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < current.length; i += 2) {
      const left = current[i];
      const right = i + 1 < current.length ? current[i + 1] : current[i];
      next.push(computeMerkleNodeHash(left, right));
    }
    layers.push(next);
    current = next;
  }

  const proofs: Record<string, MerkleProofStep[]> = {};

  for (let leafIdx = 0; leafIdx < orderedFields.length; leafIdx++) {
    const field = orderedFields[leafIdx];
    const proof: MerkleProofStep[] = [];
    let idx = leafIdx;

    for (let level = 0; level < layers.length - 1; level++) {
      const layer = layers[level];
      const isRightNode = idx % 2 === 1;
      const siblingIdx = isRightNode ? idx - 1 : idx + 1;
      const siblingHash = siblingIdx < layer.length ? layer[siblingIdx] : layer[idx];

      proof.push({
        position: isRightNode ? "left" : "right",
        hash: siblingHash,
      });

      idx = Math.floor(idx / 2);
    }

    proofs[field] = proof;
  }

  return {
    root: `0x${layers[layers.length - 1][0]}`,
    leaves,
    proofs,
  };
}

/**
 * Verifies a Merkle inclusion proof for a single leaf hash against an expected root.
 */
export function verifyMerkleProof(
  leafHash: string,
  proof: MerkleProofStep[],
  expectedRoot: string
): boolean {
  if (!leafHash || !Array.isArray(proof) || !expectedRoot) {
    return false;
  }

  let computed = leafHash;
  for (const step of proof) {
    if (!step || typeof step.hash !== "string") {
      return false;
    }
    if (step.position === "left") {
      computed = computeMerkleNodeHash(step.hash, computed);
    } else if (step.position === "right") {
      computed = computeMerkleNodeHash(computed, step.hash);
    } else {
      return false;
    }
  }

  const normalizedExpected = expectedRoot.startsWith("0x")
    ? expectedRoot.slice(2)
    : expectedRoot;

  return timingSafeHexEqual(computed, normalizedExpected);
}

/**
 * Deterministically derives the anchor transaction digest binding the payload hash and Merkle root.
 */
export function computeAnchorTxId(payloadHash: string, merkleRoot: string): string {
  return `0x${sha256Hex(`edublock:anchor:v1:${merkleRoot}:${payloadHash}`)}`;
}

/**
 * Derives a deterministic Ed25519 key pair from a 32-byte SHA-256 seed of the provided secret.
 */
export function deriveEd25519KeyPairFromSecret(secret: string): {
  privateKey: crypto.KeyObject;
  publicKey: crypto.KeyObject;
  publicKeyPem: string;
} {
  const seed = crypto.createHash("sha256").update(secret, "utf8").digest();
  const pkcs8Der = Buffer.concat([ED25519_PKCS8_PREFIX, seed]);
  const privateKey = crypto.createPrivateKey({
    key: pkcs8Der,
    format: "der",
    type: "pkcs8",
  });
  const publicKey = crypto.createPublicKey(privateKey);
  const publicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString().trim();

  return { privateKey, publicKey, publicKeyPem };
}

/**
 * Resolves the active Ed25519 issuer signing key pair from options or environment variables.
 */
export function resolveSigningKeyPair(options: SigningKeyOptions = {}): ResolvedKeyPair {
  const keyId = options.keyId || process.env.EDUBLOCK_SIGNING_KEY_ID || DEFAULT_KEY_ID;
  const rawPrivatePem = options.privateKeyPem ?? process.env.EDUBLOCK_SIGNING_PRIVATE_KEY;

  if (rawPrivatePem && rawPrivatePem.trim()) {
    const normalizedPem = rawPrivatePem.replace(/\\n/g, "\n").trim();
    const privateKey = crypto.createPrivateKey(normalizedPem);
    const rawPublicPem = options.publicKeyPem ?? process.env.EDUBLOCK_SIGNING_PUBLIC_KEY;
    const publicKey =
      rawPublicPem && rawPublicPem.trim()
        ? crypto.createPublicKey(rawPublicPem.replace(/\\n/g, "\n").trim())
        : crypto.createPublicKey(privateKey);
    const publicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString().trim();

    return {
      privateKey,
      publicKey,
      publicKeyPem,
      keyId,
      isDefaultDevKey: false,
    };
  }

  const configuredSecret = options.secret ?? process.env.EDUBLOCK_SIGNING_SECRET;
  const isDefaultDevKey = !configuredSecret || !configuredSecret.trim();
  const effectiveSecret = isDefaultDevKey ? DEFAULT_DEV_SIGNING_SECRET : configuredSecret.trim();
  const { privateKey, publicKey, publicKeyPem } =
    deriveEd25519KeyPairFromSecret(effectiveSecret);

  return {
    privateKey,
    publicKey,
    publicKeyPem,
    keyId,
    isDefaultDevKey,
  };
}

function buildSigningMessage(payloadHash: string, merkleRoot: string): Buffer {
  return Buffer.from(`edublock:cert:v1:${payloadHash}:${merkleRoot}`, "utf8");
}

/**
 * Signs a certificate payload using SHA-256 canonical digest, field-level Merkle tree,
 * and an Ed25519 asymmetric signature.
 */
export function signCertificate(
  input: CertificatePayloadInput,
  options: SigningKeyOptions = {}
): SignedCertificateBundle {
  const payload = normalizeCertificatePayload(input);
  const hash = computePayloadHash(payload);
  const merkle = buildCertificateMerkleTree(payload);
  const blockchainTxId = computeAnchorTxId(hash, merkle.root);
  const { privateKey, publicKeyPem, keyId } = resolveSigningKeyPair(options);

  const signingMessage = buildSigningMessage(hash, merkle.root);
  const signature = crypto.sign(null, signingMessage, privateKey).toString("base64");

  return {
    payload,
    issuedAt: payload.issuedAt,
    hash,
    blockchainTxId,
    merkleRoot: merkle.root,
    merkleLeaves: merkle.leaves,
    merkleProofs: merkle.proofs,
    signature,
    signatureAlgorithm: "Ed25519",
    signingKeyId: keyId,
    signingPublicKey: publicKeyPem,
    cryptoVersion: CERTIFICATE_CRYPTO_VERSION,
  };
}

/**
 * Cryptographically verifies a certificate record against its canonical payload hash,
 * field-level Merkle tree + proofs, anchor digest, and Ed25519 signature.
 */
export function verifyCertificate(
  certificate: Record<string, unknown>,
  options: SigningKeyOptions = {}
): CertificateVerificationResult {
  const storedHash = typeof certificate.hash === "string" ? certificate.hash : undefined;
  const storedMerkleRoot =
    typeof certificate.merkleRoot === "string" ? certificate.merkleRoot : undefined;
  const storedSignature =
    typeof certificate.signature === "string" ? certificate.signature : undefined;
  const storedTxId =
    typeof certificate.blockchainTxId === "string" ? certificate.blockchainTxId : undefined;
  const storedPublicKey =
    typeof certificate.signingPublicKey === "string"
      ? certificate.signingPublicKey.trim()
      : undefined;
  const storedKeyId =
    typeof certificate.signingKeyId === "string" ? certificate.signingKeyId : undefined;
  const storedLeaves =
    certificate.merkleLeaves && typeof certificate.merkleLeaves === "object"
      ? (certificate.merkleLeaves as Record<string, string>)
      : undefined;
  const storedProofs =
    certificate.merkleProofs && typeof certificate.merkleProofs === "object"
      ? (certificate.merkleProofs as Record<string, MerkleProofStep[]>)
      : undefined;

  const hasCryptoProof = Boolean(storedHash && storedMerkleRoot && storedSignature);
  const payload = extractCertificatePayload(certificate);

  if (!hasCryptoProof || !payload) {
    return {
      valid: false,
      status: "unsigned",
      checks: {
        hasCryptoProof: false,
        payloadHashValid: false,
        merkleRootValid: false,
        merkleProofsValid: false,
        anchorTxIdValid: false,
        signatureValid: false,
        publicKeyTrusted: false,
      },
      tamperedFields: [],
      reasons: [
        !hasCryptoProof
          ? "Certificate is missing cryptographic proof fields (legacy unsigned record)."
          : "Certificate is missing required canonical fields (such as issuedAt) needed for cryptographic verification.",
      ],
      algorithm: "Ed25519",
      hashAlgorithm: "SHA-256",
      keyId: storedKeyId,
    };
  }

  const recomputedHash = computePayloadHash(payload);
  const recomputedMerkle = buildCertificateMerkleTree(payload);
  const expectedTxId = computeAnchorTxId(recomputedHash, recomputedMerkle.root);

  const payloadHashValid = timingSafeHexEqual(storedHash, recomputedHash);
  const merkleRootValid = timingSafeHexEqual(storedMerkleRoot, recomputedMerkle.root);
  const anchorTxIdValid = storedTxId ? timingSafeHexEqual(storedTxId, expectedTxId) : true;

  const tamperedFields: string[] = [];
  let merkleProofsValid = true;

  if (storedLeaves) {
    for (const field of CANONICAL_CERTIFICATE_FIELDS) {
      const expectedLeaf = recomputedMerkle.leaves[field];
      const storedLeaf = storedLeaves[field];
      if (!timingSafeHexEqual(storedLeaf, expectedLeaf)) {
        tamperedFields.push(field);
      }
    }
  }

  if (storedProofs) {
    for (const field of CANONICAL_CERTIFICATE_FIELDS) {
      const proof = storedProofs[field];
      const leafHash = recomputedMerkle.leaves[field];
      if (!proof || !verifyMerkleProof(leafHash, proof, storedMerkleRoot!)) {
        merkleProofsValid = false;
        if (!tamperedFields.includes(field) && !merkleRootValid) {
          tamperedFields.push(field);
        }
      }
    }
  } else {
    merkleProofsValid = merkleRootValid;
  }

  const trustedKeyPair = resolveSigningKeyPair(options);
  const publicKeyTrusted = storedPublicKey
    ? storedPublicKey === trustedKeyPair.publicKeyPem
    : true;

  let signatureValid = false;
  try {
    const signatureBuffer = Buffer.from(storedSignature!, "base64");
    const signingMessage = buildSigningMessage(recomputedHash, recomputedMerkle.root);
    signatureValid =
      publicKeyTrusted &&
      crypto.verify(null, signingMessage, trustedKeyPair.publicKey, signatureBuffer);
  } catch {
    signatureValid = false;
  }

  const reasons: string[] = [];
  if (!payloadHashValid) {
    reasons.push("Canonical payload SHA-256 hash mismatch: certificate fields were modified.");
  }
  if (!merkleRootValid) {
    reasons.push("Merkle root mismatch: field-level cryptographic commitment failed.");
  }
  if (!merkleProofsValid) {
    reasons.push("One or more field Merkle inclusion proofs failed verification.");
  }
  if (!anchorTxIdValid) {
    reasons.push("Anchor transaction digest does not match the payload hash and Merkle root.");
  }
  if (!publicKeyTrusted) {
    reasons.push("Certificate signing public key does not match the trusted issuer key.");
  }
  if (!signatureValid) {
    reasons.push("Ed25519 cryptographic signature is invalid.");
  }

  const contentTampered =
    !payloadHashValid || !merkleRootValid || !merkleProofsValid || !anchorTxIdValid;

  let status: CertificateVerificationResult["status"] = "verified";
  if (contentTampered) {
    status = "tampered";
  } else if (!signatureValid || !publicKeyTrusted) {
    status = "invalid_signature";
  }

  return {
    valid: status === "verified",
    status,
    checks: {
      hasCryptoProof,
      payloadHashValid,
      merkleRootValid,
      merkleProofsValid,
      anchorTxIdValid,
      signatureValid,
      publicKeyTrusted,
    },
    recomputedHash,
    recomputedMerkleRoot: recomputedMerkle.root,
    tamperedFields,
    reasons,
    algorithm: "Ed25519",
    hashAlgorithm: "SHA-256",
    keyId: storedKeyId || trustedKeyPair.keyId,
  };
}
