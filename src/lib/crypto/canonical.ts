import type { CertificateCanonicalPayload } from "@/lib/types";

export const CERTIFICATE_CRYPTO_VERSION = 1 as const;

export const CANONICAL_CERTIFICATE_FIELDS = [
  "branch",
  "issuedAt",
  "mobileNumber",
  "passingPercentage",
  "passingYear",
  "principalId",
  "rollNumber",
  "studentEmail",
  "studentId",
  "studentName",
  "title",
  "version",
] as const satisfies ReadonlyArray<keyof CertificateCanonicalPayload>;

export interface CertificatePayloadInput {
  title: string;
  studentId: string;
  principalId: string;
  studentName: string;
  studentEmail: string;
  rollNumber: string;
  branch: string;
  mobileNumber: string;
  passingYear: number | string;
  passingPercentage: number | string;
  issuedAt?: string;
}

function normalizeText(value: unknown, fieldName: string): string {
  if (typeof value !== "string") {
    throw new Error(`Certificate field "${fieldName}" must be a string.`);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`Certificate field "${fieldName}" cannot be empty.`);
  }
  return trimmed;
}

function normalizeNumber(value: unknown, fieldName: string): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) {
    throw new Error(`Certificate field "${fieldName}" must be a finite number.`);
  }
  return num;
}

function normalizeIsoTimestamp(value?: string): string {
  const raw = value ? value.trim() : new Date().toISOString();
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Certificate field "issuedAt" must be a valid ISO-8601 timestamp.`);
  }
  return parsed.toISOString();
}

/**
 * Normalizes and validates certificate fields into a deterministic canonical payload.
 */
export function normalizeCertificatePayload(
  input: CertificatePayloadInput
): CertificateCanonicalPayload {
  const passingYear = Math.trunc(normalizeNumber(input.passingYear, "passingYear"));
  const passingPercentage = Number(
    normalizeNumber(input.passingPercentage, "passingPercentage").toFixed(2)
  );

  return {
    version: CERTIFICATE_CRYPTO_VERSION,
    title: normalizeText(input.title, "title"),
    studentId: normalizeText(input.studentId, "studentId"),
    principalId: normalizeText(input.principalId, "principalId"),
    studentName: normalizeText(input.studentName, "studentName"),
    studentEmail: normalizeText(input.studentEmail, "studentEmail").toLowerCase(),
    rollNumber: normalizeText(input.rollNumber, "rollNumber"),
    branch: normalizeText(input.branch, "branch"),
    mobileNumber: normalizeText(input.mobileNumber, "mobileNumber"),
    passingYear,
    passingPercentage,
    issuedAt: normalizeIsoTimestamp(input.issuedAt),
  };
}

/**
 * Produces a deterministic compact JSON string with lexicographically sorted keys.
 */
export function canonicalizeCertificatePayload(
  payload: CertificateCanonicalPayload
): string {
  const ordered: Record<string, string | number> = {};
  for (const key of CANONICAL_CERTIFICATE_FIELDS) {
    ordered[key] = payload[key];
  }
  return JSON.stringify(ordered);
}

/**
 * Extracts a canonical payload from a loosely typed certificate record.
 * Returns null if required fields are missing or invalid.
 */
export function extractCertificatePayload(
  record: Record<string, unknown>
): CertificateCanonicalPayload | null {
  try {
    if (!record || typeof record !== "object") {
      return null;
    }
    if (typeof record.issuedAt !== "string" || !record.issuedAt.trim()) {
      return null;
    }
    return normalizeCertificatePayload({
      title: record.title as string,
      studentId: record.studentId as string,
      principalId: record.principalId as string,
      studentName: record.studentName as string,
      studentEmail: record.studentEmail as string,
      rollNumber: record.rollNumber as string,
      branch: record.branch as string,
      mobileNumber: record.mobileNumber as string,
      passingYear: record.passingYear as number | string,
      passingPercentage: record.passingPercentage as number | string,
      issuedAt: record.issuedAt,
    });
  } catch {
    return null;
  }
}
