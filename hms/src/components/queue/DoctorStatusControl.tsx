'use client';

import { useEffect, useState } from 'react';
import { CalendarOff, Check, Coffee, MessageSquare, Scissors, Stethoscope } from 'lucide-react';
import { AnimatedIcon } from '@/components/ui/animated-icon';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export const DOCTOR_STATUS_OPTIONS = [
  { value: 'in', label: 'In OPD', icon: Stethoscope },
  { value: 'break', label: 'On Break', icon: Coffee },
  { value: 'surgery', label: 'Surgery / Laser', icon: Scissors },
  { value: 'week_off', label: 'Week Off', icon: CalendarOff },
  { value: 'no_consultation', label: 'No Consultation', icon: CalendarOff },
] as const;

export const DOCTOR_STATUS_SUGGESTIONS = [
  'Week off today — OPD resumes tomorrow',
  'In laser / surgery — no OPD consultation today',
  'No consultation today — emergency only',
  'On short break — back in 15 mins',
] as const;

interface DoctorStatusControlProps {
  doctorId: string;
  doctorState: string;
  doctorStatusNote?: string | null;
  pending?: boolean;
  onUpdate: (payload: {
    doctorId: string;
    doctorState: string;
    doctorStatusNote?: string;
  }) => void;
}

export function DoctorStatusControl({
  doctorId,
  doctorState,
  doctorStatusNote,
  pending = false,
  onUpdate,
}: DoctorStatusControlProps) {
  const [note, setNote] = useState(doctorStatusNote ?? '');

  useEffect(() => {
    setNote(doctorStatusNote ?? '');
  }, [doctorId, doctorStatusNote]);

  return (
    <div className="space-y-3 rounded-[14px] border border-black/[0.08] bg-[var(--color-pure-white)] p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] font-semibold uppercase tracking-wider text-[var(--color-stone)]">
          Doctor Availability Status
        </p>
        <div className="flex flex-wrap gap-1.5">
          {DOCTOR_STATUS_OPTIONS.map((opt) => {
            const active = doctorState === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                disabled={pending}
                onClick={() =>
                  onUpdate({
                    doctorId,
                    doctorState: opt.value,
                    doctorStatusNote: opt.value === 'in' ? '' : note,
                  })
                }
                className={cn(
                  'inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium transition-[transform,color,background-color,border-color] duration-150 active:scale-[0.97]',
                  active
                    ? 'border-[var(--color-notion-blue)] bg-[var(--color-sky-tint)] text-[#005fb8] font-semibold'
                    : 'border-black/[0.08] bg-[var(--color-paper-warmth)] text-[var(--color-graphite)] hover:bg-black/[0.04]'
                )}
              >
                <AnimatedIcon icon={opt.icon} className="h-3.5 w-3.5" />
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Patient-facing description + suggestion box */}
      <div className="space-y-2 border-t border-black/[0.06] pt-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--color-stone)]">
            <MessageSquare className="h-3 w-3" />
            Suggestions:
          </span>
          {DOCTOR_STATUS_SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              disabled={pending}
              onClick={() => {
                setNote(s);
                onUpdate({
                  doctorId,
                  doctorState: doctorState === 'in' ? 'no_consultation' : doctorState,
                  doctorStatusNote: s,
                });
              }}
              className="min-h-[36px] rounded-full border border-black/[0.08] bg-[var(--color-paper-warmth)] px-3 py-1.5 text-[12px] text-[var(--color-graphite)] transition-colors hover:border-[var(--color-notion-blue)]/40 hover:text-[var(--color-ink-black)]"
            >
              {s}
            </button>
          ))}
        </div>

        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            onUpdate({
              doctorId,
              doctorState,
              doctorStatusNote: note,
            });
          }}
        >
          <Input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={180}
            placeholder="Optional patient-facing note (e.g. Week off today, Surgery until 4 PM)..."
            className="flex-1"
          />
          <Button type="submit" size="sm" variant="outline" disabled={pending} className="shrink-0 px-3.5">
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            Save Note
          </Button>
        </form>
      </div>
    </div>
  );
}
