export type Role = "admin" | "principal" | "student" | "employer";

export type CertificateStatus = "pending" | "approved" | "rejected";

export interface MerkleProofStep {
  position: "left" | "right";
  hash: string;
}

export interface CertificateCanonicalPayload {
  version: 1;
  title: string;
  studentId: string;
  principalId: string;
  studentName: string;
  studentEmail: string;
  rollNumber: string;
  branch: string;
  mobileNumber: string;
  passingYear: number;
  passingPercentage: number;
  issuedAt: string;
}

export type CryptoVerificationStatus =
  | "verified"
  | "tampered"
  | "invalid_signature"
  | "unsigned";

export interface CertificateVerificationChecks {
  hasCryptoProof: boolean;
  payloadHashValid: boolean;
  merkleRootValid: boolean;
  merkleProofsValid: boolean;
  anchorTxIdValid: boolean;
  signatureValid: boolean;
  publicKeyTrusted: boolean;
}

export interface CertificateVerificationResult {
  valid: boolean;
  status: CryptoVerificationStatus;
  checks: CertificateVerificationChecks;
  recomputedHash?: string;
  recomputedMerkleRoot?: string;
  tamperedFields: string[];
  reasons: string[];
  algorithm: "Ed25519";
  hashAlgorithm: "SHA-256";
  keyId?: string;
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export interface Certificate {
  id: string;
  title: string;
  studentId: string;
  principalId: string;
  studentName?: string;
  studentEmail?: string;
  rollNumber?: string;
  branch?: string;
  mobileNumber?: string;
  passingYear?: number;
  passingPercentage?: number;
  issuedAt?: string;
  timestamp: string | { seconds: number; nanoseconds?: number };
  status?: CertificateStatus;
  hash: string;
  blockchainTxId?: string;
  merkleRoot?: string;
  merkleLeaves?: Record<string, string>;
  merkleProofs?: Record<string, MerkleProofStep[]>;
  signature?: string;
  signatureAlgorithm?: "Ed25519";
  signingKeyId?: string;
  signingPublicKey?: string;
  cryptoVersion?: number;
}
