'use client';

import React from 'react';
import { User, ShieldCheck, AlertCircle, Phone, Check, X, Users, CreditCard } from 'lucide-react';
import { CustomerCandidate, CustomerMatchResponse } from '@/lib/dal/customers';

interface CandidateMatchingCardProps {
  matchData: CustomerMatchResponse | null;
  loading?: boolean;
  matchedCustomer: CustomerCandidate | null;
  onSelectCandidate: (candidate: CustomerCandidate | null) => void;
  onDismissSuggestion?: () => void;
  isSuggestionDismissed?: boolean;
}

export function CandidateMatchingCard({
  matchData,
  loading,
  matchedCustomer,
  onSelectCandidate,
  onDismissSuggestion,
  isSuggestionDismissed = false,
}: CandidateMatchingCardProps) {
  if (loading) {
    return (
      <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center gap-2.5 text-xs text-slate-500 animate-pulse">
        <div className="w-4 h-4 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" />
        <span>Checking member registry for identity matches...</span>
      </div>
    );
  }

  if (!matchData) return null;

  const { cnicMatch, phoneMatch, nameMatches } = matchData;

  // 1. Exact CNIC Match (Hard Identity Lock)
  // CNIC is the unique identity. Two people may never share a CNIC. "New person" is forbidden.
  if (cnicMatch) {
    return (
      <div className="p-3.5 bg-indigo-50/90 border-2 border-indigo-500/80 rounded-2xl space-y-2.5 shadow-xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-indigo-950 font-bold text-xs">
            <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0" />
            <span>Registered Member Found (Exact CNIC Match)</span>
          </div>
          <span className="text-[10px] font-mono font-bold bg-indigo-200/80 text-indigo-900 px-2 py-0.5 rounded-full">
            Identity Match
          </span>
        </div>

        <div className="bg-white border border-indigo-200 rounded-xl p-2.5 flex items-start justify-between gap-3 shadow-2xs">
          <div className="min-w-0">
            <div className="font-bold text-sm text-slate-900 flex items-center gap-2">
              <span>{cnicMatch.fullName}</span>
              {cnicMatch.membershipNo && (
                <span className="text-[10px] font-mono bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded border border-slate-300">
                  {cnicMatch.membershipNo}
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 font-mono">
              <span>CNIC: <strong>{cnicMatch.cnic}</strong></span>
              {cnicMatch.phone && <span>Phone: {cnicMatch.phone}</span>}
              {cnicMatch.city && <span>City: {cnicMatch.city}</span>}
            </div>
          </div>
          <div className="text-right shrink-0">
            <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-300 px-2 py-1 rounded-lg inline-flex items-center gap-1">
              <Check className="w-3 h-3 text-emerald-600" />
              Attached
            </span>
          </div>
        </div>

        <p className="text-[11px] text-indigo-900 leading-snug">
          This CNIC is already registered to <strong>{cnicMatch.fullName}</strong>. Booking will be automatically attached to this member. <em>&quot;New person&quot; is not permitted for an existing CNIC.</em>
        </p>
      </div>
    );
  }

  // If user already dismissed suggestions or made explicit selection, respect that
  if (isSuggestionDismissed && !matchedCustomer) {
    return null;
  }

  // 2. Suggestions: Phone Match or Name Match
  // Name & phone matches are SUGGESTIONS ONLY. Admin must explicitly confirm.
  const hasPhoneMatch = Boolean(phoneMatch);
  const hasNameMatches = Array.isArray(nameMatches) && nameMatches.length > 0;

  if (!hasPhoneMatch && !hasNameMatches) {
    return null;
  }

  return (
    <div className="p-3.5 bg-amber-50/80 border border-amber-300 rounded-2xl space-y-3 shadow-xs">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-amber-950 font-bold text-xs">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>Possible Match Suggestions</span>
        </div>
        <span className="text-[10px] font-semibold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
          Confirmation Required
        </span>
      </div>

      <p className="text-[11px] text-amber-900 leading-snug">
        Found existing records sharing this phone or name. Confirm if this booking belongs to an existing member or is for a new person:
      </p>

      {/* Phone Match Card */}
      {phoneMatch && (
        <div className="bg-white border border-amber-200 rounded-xl p-3 space-y-2 shadow-2xs">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[10px] uppercase font-bold tracking-wider text-amber-700 flex items-center gap-1">
                <Phone className="w-3 h-3" />
                <span>Shared Phone Match</span>
              </div>
              <div className="font-bold text-xs text-slate-900 mt-0.5">
                {phoneMatch.fullName} {phoneMatch.membershipNo ? `(${phoneMatch.membershipNo})` : ''}
              </div>
              <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                CNIC: {phoneMatch.cnic || 'None'} • City: {phoneMatch.city || 'N/A'}
              </div>
            </div>
            {matchedCustomer?.id === phoneMatch.id ? (
              <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2 py-1 rounded-lg flex items-center gap-1">
                <Check className="w-3 h-3 text-emerald-600" />
                Selected
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => onSelectCandidate(phoneMatch)}
              className="flex-1 py-1.5 px-2 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold rounded-lg transition shadow-xs cursor-pointer flex items-center justify-center gap-1"
            >
              <Check className="w-3 h-3" />
              <span>Yes, same person</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectCandidate(null);
                onDismissSuggestion?.();
              }}
              className="py-1.5 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold rounded-lg transition cursor-pointer"
            >
              New person
            </button>
          </div>
        </div>
      )}

      {/* Name Match Cards */}
      {nameMatches && nameMatches.map((cand) => (
        <div key={cand.id} className="bg-white border border-amber-200 rounded-xl p-3 space-y-2 shadow-2xs">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[10px] uppercase font-bold tracking-wider text-amber-700 flex items-center gap-1">
                <Users className="w-3 h-3" />
                <span>Possible match by name</span>
              </div>
              <div className="font-bold text-xs text-slate-900 mt-0.5">
                {cand.fullName} {cand.membershipNo ? `(${cand.membershipNo})` : ''}
              </div>
              <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                CNIC: {cand.cnic || 'None'} • Phone: {cand.phone || 'N/A'} • City: {cand.city || 'N/A'}
              </div>
            </div>
            {matchedCustomer?.id === cand.id ? (
              <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2 py-1 rounded-lg flex items-center gap-1">
                <Check className="w-3 h-3 text-emerald-600" />
                Selected
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => onSelectCandidate(cand)}
              className="flex-1 py-1.5 px-2 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold rounded-lg transition shadow-xs cursor-pointer flex items-center justify-center gap-1"
            >
              <Check className="w-3 h-3" />
              <span>Yes, same person</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectCandidate(null);
                onDismissSuggestion?.();
              }}
              className="py-1.5 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold rounded-lg transition cursor-pointer"
            >
              New person
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
