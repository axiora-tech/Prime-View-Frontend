'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { verifySlipPublic, PublicSlipVerification } from '@/lib/dal/receipts';
import { ReceiptStatus } from '@/lib/mock/types';
import {
  ShieldCheck,
  ShieldAlert,
  ShieldX,
  CheckCircle2,
  Clock,
  XCircle,
  Lock,
  Building2,
  Calendar,
  Hash,
  ArrowLeft,
  ExternalLink,
  User,
  CreditCard,
  Printer,
} from 'lucide-react';
import {
  OfficialReceiptCopy,
  formatAmountInWords,
  getSlipVerifyUrl,
  SlipRenderModel,
  buildSlipDataFromSubmission,
  stripRoleFromOfficerName,
} from '@/components/receipts/OfficialA4PaymentSlip';

export default function VerifySlipPage() {
  const params = useParams();
  const rawSlipNumber = (params?.slipNumber as string) || '';
  const slipNumber = decodeURIComponent(rawSlipNumber).trim().replace(/[.,;:/\\]+$/, '');

  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState(false);
  const [submission, setSubmission] = useState<PublicSlipVerification | null>(null);

  useEffect(() => {
    async function fetchVerify() {
      setIsLoading(true);
      setFetchError(false);
      try {
        const data = await verifySlipPublic(slipNumber);
        setSubmission(data);
      } catch {
        console.error('request failed');
        setFetchError(true);
      } finally {
        setIsLoading(false);
      }
    }
    fetchVerify();
  }, [slipNumber]);

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 flex flex-col justify-between selection:bg-emerald-500/30 selection:text-emerald-200">
      {/* Background ambient glow */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[700px] h-[350px] bg-emerald-600/10 blur-[130px] rounded-full" />
        <div className="absolute bottom-0 right-10 w-[500px] h-[300px] bg-blue-600/10 blur-[120px] rounded-full" />
      </div>

      {/* Top Header */}
      <header className="relative z-10 border-b border-slate-800/80 bg-slate-950/70 backdrop-blur-md no-print">
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center justify-between">
          <Link
            href="/"
            className="flex items-center gap-3 text-slate-300 hover:text-white transition-colors group"
          >
            <div className="w-9 h-9 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 group-hover:bg-emerald-500/20 transition-all">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <div className="font-bold tracking-tight text-white flex items-center gap-1.5 text-base">
                Prime View Housing Society
              </div>
              <p className="text-[11px] text-slate-400 font-mono tracking-wide">
                Govt Reg # 411/Abbottabad &bull; Public Verification Registry
              </p>
            </div>
          </Link>

          <Link
            href="/society-members/login"
            className="text-xs font-medium px-3.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800/80 text-slate-300 hover:text-white hover:border-slate-600 transition-all flex items-center gap-1.5"
          >
            <Lock className="w-3.5 h-3.5 text-emerald-400" />
            Member Portal
          </Link>
        </div>
      </header>

      {/* Main Verification Section */}
      <main className={`relative z-10 ${submission?.status === 'verified' ? 'max-w-4xl' : 'max-w-xl'} w-full mx-auto px-2 sm:px-4 py-8 sm:py-12 flex-1 flex flex-col justify-center print:p-0 print:max-w-none`}>
        {isLoading ? (
          <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-8 space-y-4 backdrop-blur-xl shadow-2xl animate-pulse select-none">
            <div className="h-6 w-48 bg-slate-800 rounded-md mx-auto" />
            <div className="h-3 w-64 bg-slate-800/60 rounded-md mx-auto" />
            <div className="pt-4 space-y-3">
              <div className="h-12 w-full bg-slate-900 rounded-xl border border-slate-800/60" />
              <div className="h-12 w-full bg-slate-900 rounded-xl border border-slate-800/60" />
              <div className="h-12 w-full bg-slate-900 rounded-xl border border-slate-800/60" />
            </div>
          </div>
        ) : fetchError ? (
          /* Request Error */
          <div className="bg-slate-950/90 border border-rose-500/30 rounded-2xl overflow-hidden backdrop-blur-xl shadow-2xl animate-in fade-in zoom-in-95 duration-200">
            <div className="bg-gradient-to-r from-rose-700 to-rose-800 px-6 py-4 text-white flex items-center justify-between shadow-inner">
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="w-6 h-6 text-white shrink-0" />
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-rose-100 block">
                    Service Unavailable
                  </span>
                  <h1 className="text-base font-bold tracking-tight">Verification Service Unavailable</h1>
                </div>
              </div>
            </div>
            <div className="p-6 md:p-8 space-y-4">
              <p className="text-sm text-slate-300">
                The verification registry service is temporarily unavailable. Please try again or contact the society office.
              </p>
              <Link
                href="/"
                className="py-2.5 px-4 rounded-xl border border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-slate-300 text-xs font-medium transition-colors flex items-center justify-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Return to Home
              </Link>
            </div>
          </div>
        ) : submission?.status === 'integrity_mismatch' ? (
          /* ── STATE: INTEGRITY MISMATCH ──────────────────────────────────── */
          <div className="bg-slate-950/90 border border-rose-500/40 rounded-2xl overflow-hidden backdrop-blur-xl shadow-2xl animate-in fade-in zoom-in-95 duration-200">
            <div className="bg-gradient-to-r from-rose-700 to-rose-800 px-6 py-4 text-white flex items-center justify-between shadow-inner">
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="w-6 h-6 text-white shrink-0" />
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-rose-100 block">
                    Security Warning
                  </span>
                  <h1 className="text-base font-bold tracking-tight">RECORD INTEGRITY ERROR</h1>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 bg-white/15 px-2.5 py-1 rounded-full text-xs font-mono font-medium backdrop-blur-sm">
                INTEGRITY MISMATCH
              </span>
            </div>
            <div className="p-6 md:p-8 space-y-6">
              <div className="bg-slate-900/90 border border-slate-800/90 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                    <Hash className="w-4 h-4 text-rose-400" />
                    Slip Reference
                  </span>
                  <span className="font-mono font-bold text-white text-sm tracking-wider break-all">{submission.slipNumber || slipNumber}</span>
                </div>
                {submission.memberDisplayName && (
                  <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                    <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                      <User className="w-4 h-4 text-rose-400" />
                      Member Name
                    </span>
                    <span className="font-semibold text-sm text-slate-200">{submission.memberDisplayName}</span>
                  </div>
                )}
                <p className="text-xs text-rose-300 leading-relaxed pt-1">
                  Cryptographic verification failed: This receipt record does not match its official cryptographic fingerprint. The record may have been altered or tampered with.
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-xs text-slate-400 space-y-2">
                <p className="font-semibold text-slate-300">Official Notice</p>
                <p className="text-[11px] leading-relaxed">
                  This record failed cryptographic HMAC integrity verification. Please contact the Prime View Main Secretariat, Supply Road, Abbottabad, or email the audit team.
                </p>
              </div>
              <div className="pt-2 flex flex-col sm:flex-row gap-3">
                <Link
                  href="/"
                  className="flex-1 py-2.5 px-4 rounded-xl border border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-slate-300 text-xs font-medium transition-colors flex items-center justify-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Return to Home
                </Link>
              </div>
            </div>
          </div>
        ) : submission?.status === 'verified' ? (
          /* ── STATE 1: VERIFIED OFFICIAL CASH RECEIPT ────────────────────── */
          (() => {
            const isSigned = submission.hashKeyVersion !== null && submission.hashKeyVersion !== undefined;

            if (isSigned) {
              return (
                <div className="w-full max-w-xl mx-auto space-y-4 print:space-y-0">
                  {/* Verified Header & Controls */}
                  <div className="no-print bg-emerald-950/85 border border-emerald-500/40 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4 backdrop-blur-md shadow-2xl">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0 shadow-inner">
                        <ShieldCheck className="w-6 h-6" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold uppercase tracking-wider text-emerald-400 font-mono">
                            Official Certification
                          </span>
                          <span className="bg-emerald-500/20 text-emerald-300 text-[10px] font-bold px-2 py-0.5 rounded-full border border-emerald-500/30">
                            GENUINE &amp; VERIFIED
                          </span>
                          {submission.receiptType === 'manual' && (
                            <span className="bg-amber-500/20 text-amber-300 text-[10px] font-bold px-2 py-0.5 rounded-full border border-amber-500/30">
                              Manual receipt
                            </span>
                          )}
                        </div>
                        <h1 className="text-sm sm:text-base font-bold text-white tracking-tight mt-0.5">
                          Protected Official Receipt &bull; {submission.slipNumber || slipNumber}
                        </h1>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 w-full sm:w-auto">
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-950/50 cursor-pointer transition-all"
                      >
                        <Printer className="w-4 h-4" />
                        <span>Print</span>
                      </button>
                      <Link
                        href="/"
                        className="px-3.5 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 font-medium text-xs flex items-center justify-center gap-1.5 transition-all"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Home</span>
                      </Link>
                    </div>
                  </div>

                  {/* Signed Fields Card */}
                  <div className="bg-slate-950/90 border border-emerald-500/40 rounded-2xl overflow-hidden backdrop-blur-xl shadow-2xl p-6 md:p-8 space-y-6">
                    <div className="bg-slate-900/90 border border-slate-800/90 rounded-xl p-5 space-y-3.5">
                      {/* Slip Reference */}
                      <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                        <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                          <Hash className="w-4 h-4 text-emerald-400" />
                          Slip Reference
                        </span>
                        <span className="font-mono font-bold text-white text-sm tracking-wider">{submission.slipNumber || slipNumber}</span>
                      </div>

                      {/* Member */}
                      {submission.memberDisplayName && (
                        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                          <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                            <User className="w-4 h-4 text-emerald-400" />
                            Member Name
                          </span>
                          <span className="font-semibold text-sm text-slate-200">{submission.memberDisplayName}</span>
                        </div>
                      )}

                      {/* Masked CNIC */}
                      {submission.cnic && (
                        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                          <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                            <CreditCard className="w-4 h-4 text-emerald-400" />
                            CNIC No.
                          </span>
                          <span className="font-mono text-sm text-slate-200">{submission.cnic}</span>
                        </div>
                      )}

                      {/* Membership Number */}
                      {submission.membershipNo && (
                        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                          <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                            <Building2 className="w-4 h-4 text-emerald-400" />
                            Membership No.
                          </span>
                          <span className="font-mono font-semibold text-sm text-slate-200">{submission.membershipNo}</span>
                        </div>
                      )}

                      {/* Plot Number */}
                      {submission.plotNumber && (
                        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                          <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                            <Building2 className="w-4 h-4 text-emerald-400" />
                            Plot No.
                          </span>
                          <span className="font-mono font-bold text-sm text-emerald-300">{submission.plotNumber}</span>
                        </div>
                      )}

                      {/* Amount */}
                      {submission.amount !== undefined && submission.amount !== null && (
                        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                          <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                            <CreditCard className="w-4 h-4 text-emerald-400" />
                            Amount
                          </span>
                          <span className="font-mono font-bold text-base text-emerald-400">
                            PKR {Number(submission.amount).toLocaleString()}
                          </span>
                        </div>
                      )}

                      {/* Payment Date */}
                      {submission.paymentDate && (
                        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                          <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                            <Calendar className="w-4 h-4 text-emerald-400" />
                            Payment Date
                          </span>
                          <span className="font-mono text-xs text-slate-200">
                            {submission.paymentDate}
                          </span>
                        </div>
                      )}

                      {/* Issuer */}
                      {submission.issuer && (
                        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                          <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                            <Lock className="w-4 h-4 text-emerald-400" />
                            Issued By
                          </span>
                          <span className="font-medium text-xs text-slate-300">
                            {stripRoleFromOfficerName(submission.issuer)}
                          </span>
                        </div>
                      )}

                      {/* 16-character code */}
                      {submission.securityHashDisplay && (
                        <div className="flex items-center justify-between pt-1">
                          <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                            <Lock className="w-4 h-4 text-emerald-400" />
                            Security Hash
                          </span>
                          <span className="font-mono font-bold text-xs text-emerald-300 bg-emerald-950/60 px-2.5 py-1 rounded border border-emerald-800/60">
                            {submission.securityHashDisplay}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="rounded-xl border border-emerald-800/40 bg-emerald-950/30 p-4 text-xs text-emerald-200 space-y-1.5">
                      <p className="font-semibold text-emerald-100 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        Cryptographically Protected Record
                      </p>
                      <p className="text-[11px] text-emerald-300/80 leading-relaxed">
                        This receipt has been validated against its immutable cryptographic fingerprint stored at the time of issuance.
                      </p>
                    </div>

                    <div className="pt-2 flex flex-col sm:flex-row gap-3">
                      <Link
                        href="/"
                        className="flex-1 py-2.5 px-4 rounded-xl border border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-slate-300 text-xs font-medium transition-colors flex items-center justify-center gap-1.5"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        Return to Home
                      </Link>
                    </div>
                  </div>
                </div>
              );
            }

            // Old / Unsigned receipt (e.g. PV-SLIP-2026-9264): keep current full page, including block and installment
            const currentVerifyUrl = (slipNumber && !slipNumber.startsWith('PV-SLIP-'))
              ? `${typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000'}/verify/${slipNumber}`
              : undefined;

            const slipModel = buildSlipDataFromSubmission(submission as any, {
              customerName: submission.customerName || submission.memberDisplayName,
              fatherOrHusbandName: submission.fatherOrHusbandName || '',
              cnic: submission.customerCnic || submission.cnic || '',
              membershipNo: submission.membershipNo || '',
              plotNumber: submission.plotNumber || '',
              blockName: submission.blockName || '',
              plotSize: submission.plotSize || '',
              plotCategory: submission.plotCategory || '',
            });

            if (currentVerifyUrl) {
              slipModel.qrPayload = currentVerifyUrl;
            }

            return (
              <div className="w-full max-w-4xl mx-auto space-y-4 print:space-y-0">
                {/* Verified Header & Controls */}
                <div className="no-print bg-emerald-950/85 border border-emerald-500/40 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4 backdrop-blur-md shadow-2xl">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0 shadow-inner">
                      <ShieldCheck className="w-6 h-6" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-emerald-400 font-mono">
                          Official Certification
                        </span>
                        <span className="bg-emerald-500/20 text-emerald-300 text-[10px] font-bold px-2 py-0.5 rounded-full border border-emerald-500/30">
                          GENUINE &amp; VERIFIED
                        </span>
                        {submission.receiptType === 'manual' && (
                          <span className="bg-amber-500/20 text-amber-300 text-[10px] font-bold px-2 py-0.5 rounded-full border border-amber-500/30">
                            Manual receipt
                          </span>
                        )}
                      </div>
                      <h1 className="text-sm sm:text-base font-bold text-white tracking-tight mt-0.5">
                        Society Official Payment Receipt &bull; {slipModel.slipNumber}
                      </h1>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-950/50 cursor-pointer transition-all"
                    >
                      <Printer className="w-4 h-4" />
                      <span>Print Receipt</span>
                    </button>
                    <Link
                      href="/"
                      className="px-3.5 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 font-medium text-xs flex items-center justify-center gap-1.5 transition-all"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Home</span>
                    </Link>
                  </div>
                </div>

                {/* Exact Filled Official Cash Receipt Paper (Read-only) */}
                <div
                  id="pv-official-slip-printable"
                  className="bg-white rounded-2xl shadow-2xl p-2 sm:p-6 print:p-0 print:shadow-none print:rounded-none print:border-none print:bg-transparent overflow-hidden text-slate-900 border border-slate-800/40"
                >
                  <OfficialReceiptCopy
                    slip={slipModel}
                    copyBadgeTitle="MEMBER COPY"
                    isReadOnly={true}
                    receiptType={submission.receiptType || undefined}
                  />
                </div>
              </div>
            );
          })()
        ) : submission?.status === 'cancelled' ? (
          /* ── STATE: CANCELLED RECEIPT ──────────────────────────────────── */
          <div className="bg-slate-950/90 border border-slate-700/60 rounded-2xl overflow-hidden backdrop-blur-xl shadow-2xl animate-in fade-in zoom-in-95 duration-200">
            <div className="bg-gradient-to-r from-slate-700 to-slate-800 px-6 py-4 text-white flex items-center justify-between shadow-inner">
              <div className="flex items-center gap-2.5">
                <ShieldX className="w-6 h-6 text-slate-300 shrink-0" />
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-300 block">
                    Void Record
                  </span>
                  <h1 className="text-base font-bold tracking-tight">Receipt Cancelled</h1>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 bg-white/15 px-2.5 py-1 rounded-full text-xs font-mono font-medium backdrop-blur-sm">
                <XCircle className="w-3.5 h-3.5 text-rose-300" />
                CANCELLED
              </span>
            </div>
            <div className="p-6 md:p-8 space-y-6">
              <div className="bg-slate-900/90 border border-slate-800/90 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                    <Hash className="w-4 h-4 text-slate-400" />
                    Slip Reference
                  </span>
                  <span className="font-mono font-bold text-white text-sm tracking-wider break-all">{submission.slipNumber || slipNumber}</span>
                </div>
                {submission.cancelledAt && (
                  <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                    <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                      <Calendar className="w-4 h-4 text-slate-400" />
                      Cancelled Date
                    </span>
                    <span className="font-mono text-xs text-slate-200">
                      {new Date(submission.cancelledAt).toLocaleDateString('en-PK', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                      })}
                    </span>
                  </div>
                )}
                <p className="text-xs text-rose-300 leading-relaxed pt-1">
                  This official payment receipt has been <strong className="text-white">CANCELLED</strong> and voided. It is no longer valid as proof of payment.
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-xs text-slate-400 space-y-2">
                <p className="font-semibold text-slate-300">Need Assistance?</p>
                <p className="text-[11px] leading-relaxed">
                  Please visit the Prime View Main Secretariat, Supply Road, Abbottabad, or contact the finance department at <span className="text-emerald-400 font-mono">+92-992-385000</span> for inquiries regarding cancelled receipts.
                </p>
              </div>
              <div className="pt-2 flex flex-col sm:flex-row gap-3">
                <Link
                  href="/"
                  className="flex-1 py-2.5 px-4 rounded-xl border border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-slate-300 text-xs font-medium transition-colors flex items-center justify-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Return to Home
                </Link>
                <Link
                  href="/society-members/login"
                  className="py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors flex items-center justify-center gap-1.5"
                >
                  Member Login
                  <ExternalLink className="w-3 h-3 text-slate-400" />
                </Link>
              </div>
            </div>
          </div>
        ) : submission?.status === 'replaced' ? (
          /* ── STATE: REPLACED RECEIPT ──────────────────────────────────── */
          <div className="bg-slate-950/90 border border-amber-500/40 rounded-2xl overflow-hidden backdrop-blur-xl shadow-2xl animate-in fade-in zoom-in-95 duration-200">
            <div className="bg-gradient-to-r from-amber-700 to-amber-800 px-6 py-4 text-white flex items-center justify-between shadow-inner">
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="w-6 h-6 text-amber-200 shrink-0" />
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-amber-200 block">
                    Superseded Record
                  </span>
                  <h1 className="text-base font-bold tracking-tight">REPLACED RECEIPT</h1>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 bg-white/15 px-2.5 py-1 rounded-full text-xs font-mono font-medium backdrop-blur-sm">
                REPLACED
              </span>
            </div>
            <div className="p-6 md:p-8 space-y-6">
              <div className="bg-slate-900/90 border border-slate-800/90 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                    <Hash className="w-4 h-4 text-amber-400" />
                    Original Slip
                  </span>
                  <span className="font-mono font-bold text-white text-sm tracking-wider break-all">{submission.slipNumber || slipNumber}</span>
                </div>
                {submission.replacedBySlipNumber && (
                  <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                    <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                      <Hash className="w-4 h-4 text-emerald-400" />
                      Replacement Slip
                    </span>
                    <Link
                      href={submission.currentVerificationUrl || `/verify/${submission.replacedBySlipNumber}`}
                      className="font-mono font-bold text-emerald-400 hover:text-emerald-300 text-sm tracking-wider flex items-center gap-1 hover:underline"
                    >
                      {submission.replacedBySlipNumber}
                      <ExternalLink className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                )}
                <p className="text-xs text-amber-300 leading-relaxed pt-1">
                  This payment receipt has been replaced by an administrative correction. Please refer to replacement slip <strong className="text-white font-mono">{submission.replacedBySlipNumber}</strong> for the current verified record.
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-xs text-slate-400 space-y-2">
                <p className="font-semibold text-slate-300">Notice of Replacement</p>
                <p className="text-[11px] leading-relaxed">
                  The original slip has been superseded and is no longer the active receipt. The payment remains credited under the new replacement slip number.
                </p>
              </div>
              <div className="pt-2 flex flex-col sm:flex-row gap-3">
                {submission.replacedBySlipNumber && (
                  <Link
                    href={submission.currentVerificationUrl || `/verify/${submission.replacedBySlipNumber}`}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-950/40"
                  >
                    View Replacement Receipt
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Link>
                )}
                <Link
                  href="/"
                  className="py-2.5 px-4 rounded-xl border border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-slate-300 text-xs font-medium transition-colors flex items-center justify-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Return to Home
                </Link>
              </div>
            </div>
          </div>
        ) : submission?.status === 'pending' ? (
          /* ── STATE 2: PENDING ──────────────────────────────────────────── */
          <div className="bg-slate-950/90 border border-amber-500/30 rounded-2xl overflow-hidden backdrop-blur-xl shadow-2xl animate-in fade-in zoom-in-95 duration-200">
            <div className="bg-gradient-to-r from-amber-600 to-amber-700 px-6 py-4 text-white flex items-center justify-between shadow-inner">
              <div className="flex items-center gap-2.5">
                <Clock className="w-6 h-6 text-white shrink-0" />
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-amber-100 block">
                    Awaiting Clearance
                  </span>
                  <h1 className="text-base font-bold tracking-tight">Submitted — Awaiting Clearance</h1>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 bg-white/15 px-2.5 py-1 rounded-full text-xs font-mono font-medium backdrop-blur-sm">
                PENDING
              </span>
            </div>
            <div className="p-6 md:p-8 space-y-6">
              <div className="bg-slate-900/90 border border-slate-800/90 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                    <Hash className="w-4 h-4 text-amber-400" />
                    Slip Reference
                  </span>
                  <span className="font-mono font-bold text-white text-sm tracking-wider break-all">{submission.slipNumber || slipNumber}</span>
                </div>
                {submission.memberDisplayName && (
                  <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                    <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                      <User className="w-4 h-4 text-amber-400" />
                      Member Name
                    </span>
                    <span className="font-semibold text-sm text-slate-200">{submission.memberDisplayName}</span>
                  </div>
                )}
                {submission.paymentDetails && (
                  <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                    <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                      <CreditCard className="w-4 h-4 text-amber-400" />
                      Payment
                    </span>
                    <span className="font-semibold text-sm text-slate-200">
                      {submission.paymentDetails}
                    </span>
                  </div>
                )}
                {submission.amount !== undefined && submission.amount !== null && (
                  <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                    <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                      <CreditCard className="w-4 h-4 text-amber-400" />
                      Amount
                    </span>
                    <span className="font-mono font-bold text-sm text-amber-300">
                      PKR {Number(submission.amount).toLocaleString()}
                    </span>
                  </div>
                )}
                {submission.paymentDate && (
                  <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                    <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                      <Calendar className="w-4 h-4 text-amber-400" />
                      Payment Date
                    </span>
                    <span className="font-mono text-xs text-slate-200">
                      {new Date(submission.paymentDate).toLocaleDateString('en-PK', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                      })}
                    </span>
                  </div>
                )}
                <p className="text-xs text-slate-400 leading-relaxed pt-1">
                  This payment submission has been received and is awaiting review by the finance desk. It has{' '}
                  <strong className="text-amber-300">not yet been cleared or d</strong>. Do not treat this as an
                  d payment.
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-xs text-slate-400 space-y-2">
                <p className="font-semibold text-slate-300">Need Assistance?</p>
                <p className="text-[11px] leading-relaxed">
                  Please visit the Prime View Main Secretariat, Supply Road, Abbottabad, or contact the finance
                  department at <span className="text-emerald-400 font-mono">+92-992-385000</span> for status updates.
                </p>
              </div>
              <div className="pt-2 flex flex-col sm:flex-row gap-3">
                <Link
                  href="/"
                  className="flex-1 py-2.5 px-4 rounded-xl border border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-slate-300 text-xs font-medium transition-colors flex items-center justify-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Return to Home
                </Link>
                <Link
                  href="/society-members/login"
                  className="py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors flex items-center justify-center gap-1.5"
                >
                  Member Login
                  <ExternalLink className="w-3 h-3 text-slate-400" />
                </Link>
              </div>
            </div>
          </div>
        ) : submission?.status === 'rejected' ? (
          /* ── STATE 3: REJECTED ─────────────────────────────────────────── */
          <div className="bg-slate-950/90 border border-rose-500/30 rounded-2xl overflow-hidden backdrop-blur-xl shadow-2xl animate-in fade-in zoom-in-95 duration-200">
            <div className="bg-gradient-to-r from-rose-700 to-rose-800 px-6 py-4 text-white flex items-center justify-between shadow-inner">
              <div className="flex items-center gap-2.5">
                <ShieldX className="w-6 h-6 text-white shrink-0" />
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-rose-100 block">
                    Record Not Accepted
                  </span>
                  <h1 className="text-base font-bold tracking-tight">Not Accepted as a Society Record</h1>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 bg-white/15 px-2.5 py-1 rounded-full text-xs font-mono font-medium backdrop-blur-sm">
                <XCircle className="w-3.5 h-3.5 text-rose-300" />
                REJECTED
              </span>
            </div>
            <div className="p-6 md:p-8 space-y-6">
              <div className="bg-slate-900/90 border border-slate-800/90 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                    <Hash className="w-4 h-4 text-rose-400" />
                    Slip Reference
                  </span>
                  <span className="font-mono font-bold text-white text-sm tracking-wider break-all">{submission.slipNumber || slipNumber}</span>
                </div>
                {submission.memberDisplayName && (
                  <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                    <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                      <User className="w-4 h-4 text-rose-400" />
                      Member Name
                    </span>
                    <span className="font-semibold text-sm text-slate-200">{submission.memberDisplayName}</span>
                  </div>
                )}
                {submission.paymentDetails && (
                  <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                    <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                      <CreditCard className="w-4 h-4 text-rose-400" />
                      Payment
                    </span>
                    <span className="font-semibold text-sm text-slate-200">
                      {submission.paymentDetails}
                    </span>
                  </div>
                )}
                {submission.amount !== undefined && submission.amount !== null && (
                  <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                    <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                      <CreditCard className="w-4 h-4 text-rose-400" />
                      Amount
                    </span>
                    <span className="font-mono font-bold text-sm text-rose-300">
                      PKR {Number(submission.amount).toLocaleString()}
                    </span>
                  </div>
                )}
                {submission.paymentDate && (
                  <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                    <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                      <Calendar className="w-4 h-4 text-rose-400" />
                      Payment Date
                    </span>
                    <span className="font-mono text-xs text-slate-200">
                      {new Date(submission.paymentDate).toLocaleDateString('en-PK', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                      })}
                    </span>
                  </div>
                )}
                <p className="text-xs text-slate-400 leading-relaxed pt-1">
                  This payment submission was reviewed and{' '}
                  <strong className="text-rose-300">not accepted</strong> as a valid society payment record. If you
                  believe this is in error, contact the finance desk with your original deposit evidence.
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-xs text-slate-400 space-y-2">
                <p className="font-semibold text-slate-300">Need Assistance?</p>
                <p className="text-[11px] leading-relaxed">
                  Please visit the Prime View Main Secretariat, Supply Road, Abbottabad, or contact the finance
                  department at <span className="text-emerald-400 font-mono">+92-992-385000</span> for manual
                  verification.
                </p>
              </div>
              <div className="pt-2 flex flex-col sm:flex-row gap-3">
                <Link
                  href="/"
                  className="flex-1 py-2.5 px-4 rounded-xl border border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-slate-300 text-xs font-medium transition-colors flex items-center justify-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Return to Home
                </Link>
                <Link
                  href="/society-members/login"
                  className="py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors flex items-center justify-center gap-1.5"
                >
                  Member Login
                  <ExternalLink className="w-3 h-3 text-slate-400" />
                </Link>
              </div>
            </div>
          </div>

        ) : (
          /* ── STATE 4: NOT FOUND / UNRECOGNIZED ─────────────────────────── */
          <div className="bg-slate-950/90 border border-amber-500/30 rounded-2xl overflow-hidden backdrop-blur-xl shadow-2xl animate-in fade-in zoom-in-95 duration-200">
            <div className="bg-gradient-to-r from-amber-600 to-amber-700 px-6 py-4 text-white flex items-center justify-between shadow-inner">
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="w-6 h-6 text-white shrink-0" />
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-amber-100 block">
                    Security Advisory
                  </span>
                  <h1 className="text-base font-bold tracking-tight">Unrecognized Slip Number</h1>
                </div>
              </div>
            </div>
            <div className="p-6 md:p-8 space-y-6">
              <div className="text-center py-4">
                <p className="text-sm text-slate-300 mb-2">
                  Requested Reference:{' '}
                  <span className="font-mono font-bold text-amber-300 break-all">{slipNumber || 'N/A'}</span>
                </p>
                <p className="text-xs text-slate-400 max-w-sm mx-auto leading-relaxed">
                  This slip number does not match any receipt in the Prime View Housing Society registry. Physical
                  slips with unrecognized reference numbers may be invalid.
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-xs text-slate-400 space-y-2">
                <p className="font-semibold text-slate-300">Need Assistance?</p>
                <p className="text-[11px] leading-relaxed">
                  Please visit the Prime View Main Secretariat, Supply Road, Abbottabad, or contact the finance
                  department at <span className="text-emerald-400 font-mono">+92-992-385000</span> for manual
                  verification.
                </p>
              </div>
              <div className="pt-2 flex flex-col sm:flex-row gap-3">
                <Link
                  href="/"
                  className="flex-1 py-2.5 px-4 rounded-xl border border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-slate-300 text-xs font-medium transition-colors flex items-center justify-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Return to Home
                </Link>
                <Link
                  href="/society-members/login"
                  className="py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors flex items-center justify-center gap-1.5"
                >
                  Member Login
                  <ExternalLink className="w-3 h-3 text-slate-400" />
                </Link>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-slate-800/80 py-4 text-center text-xs text-slate-500 font-mono no-print">
        &copy; {new Date().getFullYear()} Prime View Housing Society &bull; All Rights Reserved
      </footer>

      {/* Global print style */}
      <style jsx global>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 0;
          }
          body {
            background: #ffffff !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          .no-print {
            display: none !important;
          }
        }
      `}</style>
    </div>
  );
}
