# EduBlock

[![TypeScript](https://img.shields.io/badge/TypeScript-5-blue?logo=typescript&style=for-the-badge)](https://www.typescriptlang.org/)
[![Next.js](https://img.shields.io/badge/Next.js-15-black?logo=next.js&style=for-the-badge)](https://nextjs.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3.4-38B2AC?logo=tailwind-css&style=for-the-badge)](https://tailwindcss.com/)
[![Firebase](https://img.shields.io/badge/Firebase-Auth_%26_Firestore-FFCA28?logo=firebase&style=for-the-badge)](https://firebase.google.com/)
[![Crypto](https://img.shields.io/badge/Crypto-Ed25519_%2B_Merkle_SHA256-16A34A?style=for-the-badge)](#cryptographic-verification)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge)](./LICENSE)

**EduBlock** is a role-based academic credential issuance and verification platform built with Next.js 15, React 18, TypeScript, Firebase, and Genkit. Every issued certificate is canonicalized, anchored in a field-level SHA-256 Merkle tree, and signed with an Ed25519 issuer keypair so employers can cryptographically detect tampered fields, forged signatures, or untrusted keys beyond raw database lookups.

---

## Key Features

- **Role-Based Access Control (RBAC)**: Dedicated dashboards and Firebase Auth workflows for **Admin**, **Principal**, **Student**, and **Employer** roles.
- **Cryptographic Certificate Issuance**: Principals issue certificates that are canonically normalized and signed server-side (`POST /api/certificates/sign`) with a SHA-256 payload digest, field-level Merkle root + inclusion proofs, anchor digest, and Ed25519 signature.
- **Tamper-Evident Verification (`/verify/[id]`)**: Employers verify certificates by ID or QR scanner. The verification page validates Firestore status **and** runs full cryptographic verification (`POST /api/certificates/verify`) showing per-check pass/fail status, exact tampered fields, and proof metadata.
- **AI Career Advisor**: Students can generate personalized job-title and learning-path recommendations for any earned certificate via Genkit and Google Gemini.

---

## Architecture

```mermaid
flowchart LR
  subgraph Client["Next.js 15 App Router (React 18 + Tailwind)"]
    Principal["Principal Dashboard"]
    Admin["Admin Dashboard"]
    Student["Student Dashboard & AI Advisor"]
    Employer["Employer & /verify/[id]"]
  end

  subgraph API["Next.js Server API & AI Flows"]
    SignAPI["POST /api/certificates/sign\n(Canonicalize + Merkle + Ed25519)"]
    VerifyAPI["POST /api/certificates/verify\n(Hash + Merkle Proof + Signature)"]
    Genkit["Genkit AI Flow\n(Gemini Career Guidance)"]
  end

  subgraph Firebase["Firebase Backend"]
    Auth["Firebase Auth"]
    Firestore["Cloud Firestore\n(admins, principals, students, employers, certificates)"]
  end

  Principal -->|"1. Sign payload"| SignAPI
  SignAPI -->|"2. Hash, Merkle root/proofs, Ed25519 sig"| Principal
  Principal -->|"3. Store pending cert"| Firestore
  Admin -->|"Approve / Reject"| Firestore
  Employer -->|"Fetch cert"| Firestore
  Employer -->|"Verify proof"| VerifyAPI
  Student -->|"Career advice"| Genkit
  Client <--> Auth
```

### User Roles & Lifecycle

| Role | Capabilities |
| :--- | :--- |
| **Admin** | Create, revoke, reinstate, or delete Principal accounts; approve or reject pending certificates; review system audit logs. |
| **Principal** | Enroll and manage students; issue cryptographically signed certificates for admin approval. |
| **Student** | View issued certificates, inspect cryptographic hashes, share certificate IDs/QR codes, and use the AI Career Advisor. |
| **Employer** | Self-register and verify candidate certificates by ID or QR code on `/verify/[id]`. |

---

## Cryptographic Verification

EduBlock does not rely solely on mutable Firestore status flags. Each certificate undergoes a deterministic cryptographic pipeline implemented in [`src/lib/crypto/canonical.ts`](./src/lib/crypto/canonical.ts) and [`src/lib/crypto/certificate-crypto.ts`](./src/lib/crypto/certificate-crypto.ts):

1. **Canonicalization (`version: 1`)**: Core fields (`branch`, `issuedAt`, `mobileNumber`, `passingPercentage`, `passingYear`, `principalId`, `rollNumber`, `studentEmail`, `studentId`, `studentName`, `title`, `version`) are trimmed, normalized (lowercase email, 2-decimal percentage, ISO-8601 `issuedAt`), and serialized with lexicographically sorted keys.
2. **Payload Digest (`hash`)**: Domain-separated SHA-256 hash: `0x` + `SHA-256("edublock:payload:v1:" + canonicalJson)`.
3. **Field-Level Merkle Tree (`merkleRoot`, `merkleLeaves`, `merkleProofs`)**:
   - Each field produces a domain-separated leaf hash: `SHA-256("edublock:leaf:v1:" + field + ":" + value)`.
   - Leaves are combined into a binary SHA-256 Merkle tree (`SHA-256("edublock:node:v1:" + left + ":" + right)`), producing a root and per-field inclusion proofs so verification can pinpoint **which exact fields were tampered with**.
4. **Anchor Digest (`blockchainTxId`)**: Deterministic commitment `0x` + `SHA-256("edublock:anchor:v1:" + merkleRoot + ":" + payloadHash)`.
5. **Ed25519 Signature (`signature`, `signingKeyId`, `signingPublicKey`)**: Signs `"edublock:cert:v1:" + payloadHash + ":" + merkleRoot` using the issuer's Ed25519 private key.

### Verification Outcomes

- **`verified`**: Payload hash, Merkle root, all Merkle inclusion proofs, anchor digest, trusted public key, and Ed25519 signature all pass.
- **`tampered`**: One or more certificate fields, hashes, Merkle proofs, or anchor digests were modified after signing (overrides an `approved` Firestore status).
- **`invalid_signature`**: The Ed25519 signature is invalid or signed by an untrusted issuer key.
- **`unsigned`**: Legacy Firestore document issued prior to cryptographic signing.

---

## Environment Setup

1. Copy `.env.example` to `.env.local` (or `.env`):
   ```bash
   cp .env.example .env.local
   ```
2. Configure the variables in `.env.local`:
   - `GEMINI_API_KEY`: Google AI Studio API key for the Genkit Career Advisor.
   - `EDUBLOCK_SIGNING_SECRET`: Random 32+ byte secret used to derive the Ed25519 issuer keypair (or supply explicit PEM keys via `EDUBLOCK_SIGNING_PRIVATE_KEY` and `EDUBLOCK_SIGNING_PUBLIC_KEY`).
   - `EDUBLOCK_SIGNING_KEY_ID`: Key identifier displayed on verification proofs (defaults to `edublock-issuer-v1`).
   - `NEXT_PUBLIC_FIREBASE_*`: Optional Firebase web config overrides.

> **Security Note**: Never commit `.env` or `.env.local`. `.gitignore` ignores all `.env*` files except `.env.example`.

---

## Development, Testing & Build

### Prerequisites

- **Node.js 20+** and **npm**

### Install Dependencies

```bash
npm ci
```

### Run Locally

Start the Next.js development server (port `9002`):

```bash
npm run dev
```

In a second terminal, optionally start the Genkit AI flow server:

```bash
npm run genkit:dev
```

### Verification Commands

All commands run non-interactively on Windows, macOS, and Linux CI:

```bash
# TypeScript type-checking
npm run typecheck

# ESLint (Next.js core-web-vitals)
npm run lint

# Unit tests (Vitest: canonicalization, Merkle proofs, Ed25519 signing & tamper detection)
npm test

# Production build
npm run build
```

---

## Continuous Integration

GitHub Actions (`.github/workflows/ci.yml`) automatically runs `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` on every push and pull request to `main`.

---

## License

Licensed under the [MIT License](./LICENSE).
