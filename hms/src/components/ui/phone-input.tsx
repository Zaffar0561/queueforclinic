'use client';

import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Phone, UserCheck } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { isValidPhone10, normalizePhone10 } from '@/lib/domain';
import { cn } from '@/lib/utils';

export interface LookedUpPatient {
  id: string;
  mrn: string;
  name: string;
  phone: string;
  gender: string;
  age: number | null;
  bloodGroup: string;
  allergies: string;
  preferredLang: string;
  _count: { queueTokens: number; invoices?: number };
}

interface PhoneInputProps {
  value: string;
  onChange: (digits: string) => void;
  onPatientFound?: (patient: LookedUpPatient | null) => void;
  enableLookup?: boolean;
  autoFocus?: boolean;
  placeholder?: string;
}

export function PhoneInput({
  value,
  onChange,
  onPatientFound,
  enableLookup = true,
  autoFocus = false,
  placeholder = 'Mobile (starts 6-9)',
}: PhoneInputProps) {
  const [lookingUp, setLookingUp] = useState(false);
  const [matched, setMatched] = useState<LookedUpPatient | null>(null);

  const digits = value.replace(/\D/g, '').slice(0, 10);
  const isTenDigits = digits.length === 10;
  const isComplete = isTenDigits && isValidPhone10(digits);
  const isInvalidTen = isTenDigits && !isComplete;
  const isUnderTen = digits.length > 0 && digits.length < 10;

  useEffect(() => {
    if (!enableLookup || !isComplete) {
      setMatched(null);
      onPatientFound?.(null);
      return;
    }

    let cancelled = false;
    setLookingUp(true);
    fetch(`/api/patients/lookup?phone=${digits}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled) return;
        const p = data?.found ? (data.patient as LookedUpPatient) : null;
        setMatched(p);
        onPatientFound?.(p);
      })
      .catch(() => {
        if (!cancelled) setMatched(null);
      })
      .finally(() => {
        if (!cancelled) setLookingUp(false);
      });

    return () => {
      cancelled = true;
    };
  }, [digits, isComplete, enableLookup]);

  return (
    <div className="space-y-2">
      <div className="relative">
        <Phone className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-[#757575]" />
        <Input
          type="tel"
          inputMode="numeric"
          pattern="[0-9]{10}"
          maxLength={10}
          autoFocus={autoFocus}
          value={digits}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 10))}
          placeholder={placeholder}
          aria-label="10-digit mobile number"
          className={cn(
            'pl-10 pr-16 tabular-nums tracking-wider',
            digits.length > 0 && !isTenDigits && 'border-[#e89d01] focus:border-[#e89d01]',
            isInvalidTen && 'border-[var(--color-vermillion)] focus:border-[var(--color-vermillion)]',
            isComplete && 'border-emerald-600/60 focus:border-emerald-600'
          )}
          required
        />
        <span
          className={cn(
            'absolute right-3.5 top-3 text-[12px] font-medium tabular-nums',
            isComplete ? 'text-emerald-700' : isInvalidTen ? 'text-[var(--color-vermillion)]' : 'text-[var(--color-stone)]'
          )}
        >
          {digits.length}/10{' '}
          {isComplete && <CheckCircle2 className="inline h-3.5 w-3.5" />}
          {isInvalidTen && <AlertCircle className="inline h-3.5 w-3.5" />}
        </span>
      </div>

      {digits.length > 0 && !isTenDigits && (
        <p className="text-[12px] text-[var(--color-graphite)]">
          Enter all 10 digits ({10 - digits.length} remaining)
        </p>
      )}

      {isInvalidTen && (
        <p className="text-[12px] font-medium text-[var(--color-vermillion)]">
          Enter a valid Indian mobile number (10 digits starting 6, 7, 8 or 9).
        </p>
      )}

      {lookingUp && (
        <p className="text-[12px] text-[#0075de]">Checking past patient records…</p>
      )}

      {matched && (
        <div className="flex items-start gap-2.5 rounded-[8px] border border-[#0075de]/25 bg-[#e6f3fe] px-3 py-2.5 text-[13px] text-[#111111]">
          <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0075de]" />
          <div>
            <div className="font-semibold">
              Returning Patient · {matched.name} ({matched.mrn})
            </div>
            <div className="text-[12px] text-[#615d59] tabular-nums">
              {matched._count.queueTokens} past {matched._count.queueTokens === 1 ? 'visit' : 'visits'} ·{' '}
              {matched._count.invoices ?? 0} {(matched._count.invoices ?? 0) === 1 ? 'invoice' : 'invoices'}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
