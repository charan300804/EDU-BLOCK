import { NextResponse } from "next/server";
import { z } from "zod";
import { signCertificate } from "@/lib/crypto/certificate-crypto";

const signCertificateRequestSchema = z.object({
  title: z.string().min(1),
  studentId: z.string().min(1),
  principalId: z.string().min(1),
  studentName: z.string().min(1),
  studentEmail: z.string().email(),
  rollNumber: z.string().min(1),
  branch: z.string().min(1),
  mobileNumber: z.string().min(1),
  passingYear: z.coerce.number().int().min(1900).max(2100),
  passingPercentage: z.coerce.number().min(0).max(100),
  issuedAt: z.string().datetime().optional(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = signCertificateRequestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid certificate payload.",
          details: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const signed = signCertificate(parsed.data);

    return NextResponse.json({
      issuedAt: signed.issuedAt,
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
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to sign certificate.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
