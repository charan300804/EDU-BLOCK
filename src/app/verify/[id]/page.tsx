'use client';

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  CheckCircle,
  XCircle,
  AlertTriangle,
  Fingerprint,
  Loader2,
  Calendar,
  GraduationCap,
  Percent,
  Phone,
  Building,
  ShieldCheck,
  ShieldAlert,
  KeyRound,
  GitBranch,
  Link2,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Logo } from "@/components/icons/logo";
import { Button } from "@/components/ui/button";
import { useDoc, useFirestore } from "@/firebase";
import { doc, getDoc } from "firebase/firestore";
import { useEffect, useMemo, useState } from "react";
import type { CertificateVerificationResult } from "@/lib/types";

type EffectiveStatus =
  | "approved"
  | "pending"
  | "rejected"
  | "tampered"
  | "invalid_signature"
  | "unsigned"
  | "Not Found";

const statusConfig: Record<
  EffectiveStatus,
  {
    icon: React.ReactNode;
    title: string;
    description: string;
    variant: "default" | "secondary" | "destructive";
    badgeText: string;
  }
> = {
  approved: {
    icon: <CheckCircle className="h-16 w-16 text-green-500" />,
    title: "Certificate is Valid",
    description:
      "The certificate is approved and its cryptographic signature, SHA-256 hash, and Merkle root are verified.",
    variant: "default",
    badgeText: "Cryptographically Verified",
  },
  tampered: {
    icon: <ShieldAlert className="h-16 w-16 text-red-500" />,
    title: "Tampered Certificate Detected",
    description:
      "Cryptographic verification failed: one or more certificate fields do not match the signed SHA-256 hash or Merkle root.",
    variant: "destructive",
    badgeText: "Tampered",
  },
  invalid_signature: {
    icon: <ShieldAlert className="h-16 w-16 text-red-500" />,
    title: "Invalid Cryptographic Signature",
    description:
      "The Ed25519 signature or issuer public key failed verification. This certificate cannot be trusted.",
    variant: "destructive",
    badgeText: "Invalid Signature",
  },
  unsigned: {
    icon: <AlertTriangle className="h-16 w-16 text-yellow-500" />,
    title: "Unsigned Legacy Certificate",
    description:
      "This certificate exists in Firestore but lacks cryptographic signature and Merkle proof fields.",
    variant: "secondary",
    badgeText: "Unverified (Legacy)",
  },
  pending: {
    icon: <AlertTriangle className="h-16 w-16 text-yellow-500" />,
    title: "Verification Pending",
    description: "This certificate has been issued but is awaiting admin approval.",
    variant: "secondary",
    badgeText: "Pending Approval",
  },
  rejected: {
    icon: <XCircle className="h-16 w-16 text-red-500" />,
    title: "Certificate Rejected",
    description: "This certificate was rejected by an administrator and is not valid.",
    variant: "destructive",
    badgeText: "Rejected",
  },
  "Not Found": {
    icon: <XCircle className="h-16 w-16 text-red-500" />,
    title: "Certificate Not Found",
    description: "No certificate with this ID could be found in our records.",
    variant: "destructive",
    badgeText: "Not Found",
  },
};

function ProofCheckBadge({ label, ok }: { label: string; ok: boolean }) {
  return (
    <div className="flex items-center justify-between text-xs py-1">
      <span className="text-muted-foreground">{label}</span>
      <Badge variant={ok ? "default" : "destructive"} className="text-[11px] px-2 py-0">
        {ok ? "Pass" : "Fail"}
      </Badge>
    </div>
  );
}

export default function VerificationPage() {
  const params = useParams<{ id: string }>();
  const certId = typeof params?.id === "string" ? params.id : "";
  const firestore = useFirestore();
  const [principal, setPrincipal] = useState<Record<string, any> | null>(null);
  const [cryptoResult, setCryptoResult] = useState<CertificateVerificationResult | null>(null);
  const [isVerifyingCrypto, setIsVerifyingCrypto] = useState(false);

  const certRef = useMemo(() => {
    if (!firestore || !certId) return null;
    return doc(firestore, "certificates", certId);
  }, [firestore, certId]);

  const { data: certificate, isLoading } = useDoc<Record<string, any>>(certRef);

  useEffect(() => {
    if (certificate && firestore && certificate.principalId) {
      const fetchPrincipal = async () => {
        const principalRef = doc(firestore, "principals", certificate.principalId);
        const principalSnap = await getDoc(principalRef);
        if (principalSnap.exists()) {
          setPrincipal(principalSnap.data());
        }
      };
      fetchPrincipal();
    }
  }, [certificate, firestore]);

  useEffect(() => {
    if (!certificate) {
      setCryptoResult(null);
      return;
    }

    let cancelled = false;
    const runCryptoVerification = async () => {
      setIsVerifyingCrypto(true);
      try {
        const response = await fetch("/api/certificates/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ certificate }),
        });
        if (!response.ok) {
          throw new Error("Cryptographic verification endpoint failed.");
        }
        const data: CertificateVerificationResult = await response.json();
        if (!cancelled) {
          setCryptoResult(data);
        }
      } catch (error) {
        console.error("Cryptographic verification error:", error);
        if (!cancelled) {
          setCryptoResult({
            valid: false,
            status: "invalid_signature",
            checks: {
              hasCryptoProof: Boolean(certificate.signature && certificate.merkleRoot),
              payloadHashValid: false,
              merkleRootValid: false,
              merkleProofsValid: false,
              anchorTxIdValid: false,
              signatureValid: false,
              publicKeyTrusted: false,
            },
            tamperedFields: [],
            reasons: ["Unable to complete cryptographic verification against issuer API."],
            algorithm: "Ed25519",
            hashAlgorithm: "SHA-256",
          });
        }
      } finally {
        if (!cancelled) {
          setIsVerifyingCrypto(false);
        }
      }
    };

    runCryptoVerification();
    return () => {
      cancelled = true;
    };
  }, [certificate]);

  const loading = isLoading || (Boolean(certificate) && isVerifyingCrypto && !cryptoResult);

  const getEffectiveStatus = (): EffectiveStatus | null => {
    if (loading) return null;
    if (!certificate) return "Not Found";

    if (cryptoResult?.status === "tampered") return "tampered";
    if (cryptoResult?.status === "invalid_signature") return "invalid_signature";

    if (certificate.status === "rejected") return "rejected";
    if (certificate.status === "pending") return "pending";

    if (certificate.status === "approved") {
      if (cryptoResult?.status === "unsigned") return "unsigned";
      return "approved";
    }

    return "Not Found";
  };

  const status = getEffectiveStatus();
  const config = status ? statusConfig[status] : null;
  const showCertificateDetails =
    Boolean(certificate) &&
    (status === "approved" ||
      status === "unsigned" ||
      status === "tampered" ||
      status === "invalid_signature");

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background p-4 py-16">
      <div className="mb-6 flex items-center justify-center gap-4">
        <Link href="/" className="flex items-center gap-2">
          <Logo className="h-8 w-8 text-primary" />
          <span className="font-headline text-2xl font-bold text-foreground">EduBlock</span>
        </Link>
      </div>

      <Card className="w-full max-w-xl text-center shadow-2xl">
        <CardHeader>
          <div className="flex justify-center mb-4">
            {loading && <Loader2 className="h-16 w-16 animate-spin text-muted-foreground" />}
            {!loading && config && config.icon}
          </div>
          <CardTitle className="font-headline text-3xl">
            {loading ? "Verifying Cryptographic Proof..." : config?.title}
          </CardTitle>
          <p className="text-muted-foreground">{!loading && config?.description}</p>
        </CardHeader>

        <CardContent className="space-y-6">
          {!loading && config && (
            <div className="flex justify-center">
              <Badge variant={config.variant} className="text-sm">
                {config.badgeText}
              </Badge>
            </div>
          )}

          {!loading && showCertificateDetails && certificate && (
            <div className="text-left p-4 border rounded-lg bg-muted/50 space-y-3">
              <h3 className="font-bold text-lg text-center mb-2">{certificate.title}</h3>
              <p>
                <strong>Student Name:</strong> {certificate.studentName}
              </p>
              <p>
                <strong>Student Email:</strong> {certificate.studentEmail}
              </p>
              <p>
                <strong>Roll Number:</strong> {certificate.rollNumber}
              </p>
              <div className="grid grid-cols-2 gap-x-4 gap-y-3 pt-2 mt-2 border-t">
                <p className="flex items-center gap-2">
                  <GraduationCap className="h-4 w-4 text-muted-foreground" />
                  <strong>Branch:</strong> {certificate.branch}
                </p>
                <p className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-muted-foreground" />
                  <strong>Year:</strong> {certificate.passingYear}
                </p>
                <p className="flex items-center gap-2">
                  <Percent className="h-4 w-4 text-muted-foreground" />
                  <strong>Percentage:</strong> {certificate.passingPercentage}%
                </p>
                <p className="flex items-center gap-2">
                  <Phone className="h-4 w-4 text-muted-foreground" />
                  <strong>Contact:</strong> {certificate.mobileNumber}
                </p>
              </div>
              {principal && (
                <div className="pt-2 mt-2 border-t">
                  <p className="flex items-center gap-2">
                    <Building className="h-4 w-4 text-muted-foreground" />
                    <strong>Issued By:</strong> {principal.schoolName}
                  </p>
                </div>
              )}
            </div>
          )}

          {!loading && cryptoResult && certificate && (
            <div className="text-left p-4 border rounded-lg bg-card space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold text-sm flex items-center gap-2">
                  {cryptoResult.valid ? (
                    <ShieldCheck className="h-4 w-4 text-green-500" />
                  ) : (
                    <ShieldAlert className="h-4 w-4 text-red-500" />
                  )}
                  Cryptographic Proof ({cryptoResult.algorithm} / {cryptoResult.hashAlgorithm})
                </h4>
                {cryptoResult.keyId && (
                  <span className="font-mono text-xs text-muted-foreground">
                    Key: {cryptoResult.keyId}
                  </span>
                )}
              </div>

              <div className="divide-y border-t border-b py-1">
                <ProofCheckBadge
                  label="Canonical Payload SHA-256 Hash"
                  ok={cryptoResult.checks.payloadHashValid}
                />
                <ProofCheckBadge
                  label="Field-Level Merkle Root"
                  ok={cryptoResult.checks.merkleRootValid}
                />
                <ProofCheckBadge
                  label="Merkle Inclusion Proofs"
                  ok={cryptoResult.checks.merkleProofsValid}
                />
                <ProofCheckBadge
                  label="Ed25519 Signature"
                  ok={cryptoResult.checks.signatureValid}
                />
                <ProofCheckBadge
                  label="Trusted Issuer Public Key"
                  ok={cryptoResult.checks.publicKeyTrusted}
                />
              </div>

              {cryptoResult.tamperedFields.length > 0 && (
                <div className="rounded-md bg-destructive/10 p-3 text-xs text-destructive space-y-1">
                  <p className="font-semibold">Tampered Fields Detected:</p>
                  <p className="font-mono">{cryptoResult.tamperedFields.join(", ")}</p>
                </div>
              )}

              {cryptoResult.reasons.length > 0 && (
                <ul className="list-disc pl-5 text-xs text-destructive space-y-1">
                  {cryptoResult.reasons.map((reason, idx) => (
                    <li key={idx}>{reason}</li>
                  ))}
                </ul>
              )}

              <div className="space-y-2 pt-1 text-xs">
                <p className="flex items-center gap-2">
                  <Fingerprint className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <strong className="shrink-0">Payload Hash:</strong>
                  <span className="truncate font-mono">{certificate.hash || "N/A"}</span>
                </p>
                {certificate.merkleRoot && (
                  <p className="flex items-center gap-2">
                    <GitBranch className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <strong className="shrink-0">Merkle Root:</strong>
                    <span className="truncate font-mono">{certificate.merkleRoot}</span>
                  </p>
                )}
                {certificate.blockchainTxId && (
                  <p className="flex items-center gap-2">
                    <Link2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <strong className="shrink-0">Anchor Digest:</strong>
                    <span className="truncate font-mono">{certificate.blockchainTxId}</span>
                  </p>
                )}
                {certificate.signature && (
                  <p className="flex items-center gap-2">
                    <KeyRound className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <strong className="shrink-0">Ed25519 Signature:</strong>
                    <span className="truncate font-mono">{certificate.signature}</span>
                  </p>
                )}
              </div>
            </div>
          )}

          <Button asChild className="w-full bg-accent text-accent-foreground hover:bg-accent/90">
            <Link href="/dashboard/employer">Verify Another Certificate</Link>
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
