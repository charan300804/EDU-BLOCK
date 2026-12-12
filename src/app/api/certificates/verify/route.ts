import { NextResponse } from "next/server";
import { verifyCertificate } from "@/lib/crypto/certificate-crypto";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Request body must be a certificate JSON object." },
        { status: 400 }
      );
    }

    const certificate =
      "certificate" in body && body.certificate && typeof body.certificate === "object"
        ? (body.certificate as Record<string, unknown>)
        : (body as Record<string, unknown>);

    const result = verifyCertificate(certificate);
    return NextResponse.json(result);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to verify certificate.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
