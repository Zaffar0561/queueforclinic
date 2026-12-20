'use client';

import { useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Activity, BellRing, CalendarDays, ChevronDown, Clock, Phone, SearchX } from 'lucide-react';
import { AnimatedIcon } from '@/components/ui/animated-icon';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { NumberOdometer } from '@/components/ui/number-odometer';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { padToken } from '@/lib/domain';
import { useQueueStream } from '@/lib/use-queue-stream';

interface PublicQueueData {
  clinic: { slug: string; name: string; phone: string; opdHours: string; logoUrl?: string; brandColor?: string };
  doctors: Array<{ id: string; name: string; specialty: string; doctorState: string; doctorStatusNote?: string | null }>;
  activeDoctor: { id: string; name: string; specialty: string; doctorState: string; doctorStatusNote?: string | null } | null;
  dateKey: string;
  servingToken: number | null;
  waitingCount: number;
  seenToday: number;
  avgWaitMin: number;
  tokens: Array<{ t: number; s: string }>;
}

const DOCTOR_STATE_LABELS: Record<string, string> = {
  break: 'Doctor is on a short break',
  surgery: 'Doctor is in surgery / procedure',
  week_off: 'Doctor is on week off today',
  no_consultation: 'No consultation today',
  paused: 'OPD is temporarily paused',
  away: 'Doctor is currently away',
  out: 'Doctor is currently out of OPD',
};

export default function PublicTrackPage() {
  const { slug } = useParams<{ slug: string }>();
  const search = useSearchParams();
  const myToken = Number(search.get('token') || search.get('t') || 0);
  const dt = search.get('dt') || '';
  const initialShift = search.get('shift') === 'Evening' ? 'Evening' : 'Morning';
  const [shift, setShift] = useState<'Morning' | 'Evening'>(initialShift);
  const [showCompleted, setShowCompleted] = useState(false);

  useQueueStream({ slug, queryKey: ['public-queue'] });

  const { data, isLoading, error } = useQuery<PublicQueueData>({
    queryKey: ['public-queue', slug, dt, shift],
    queryFn: async () => {
      const res = await fetch(
        `/api/public/queue?slug=${encodeURIComponent(slug)}&dt=${encodeURIComponent(dt)}&shift=${encodeURIComponent(shift)}`
      );
      if (!res.ok) throw new Error('Queue unavailable');
      return res.json();
    },
    retry: false,
    refetchInterval: (query) => (query.state.error ? false : 4000),
  });

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[var(--color-paper-warmth)] px-4 py-10">
        <div className="mx-auto max-w-xl space-y-4">
          <Skeleton className="h-16 rounded-[12px]" />
          <Skeleton className="h-56 rounded-[16px]" />
          <Skeleton className="h-36 rounded-[16px]" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--color-paper-warmth)] px-6 text-center">
        <Card surface="white" className="max-w-md space-y-3 p-8">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[12px] border border-black/[0.08] bg-[var(--color-paper-warmth)]">
            <AnimatedIcon
              icon={SearchX}
              motion="pop"
              className="h-5 w-5 text-[var(--color-notion-blue)]"
              aria-hidden="true"
            />
          </div>
          <h1 className="text-[22px] font-semibold text-[var(--color-ink-black)]">Queue not available</h1>
          <p className="text-[14px] text-[var(--color-graphite)]">
            Please check the QR link or contact the clinic reception desk.
          </p>
        </Card>
      </div>
    );
  }

  const waitingTokens = data.tokens.filter((t) => t.s === 'WAITING');
  const completedTokens = data.tokens.filter((t) => t.s === 'DONE');
  const nextWaiting = waitingTokens[0] ?? null;
  const heroToken = data.servingToken ?? nextWaiting?.t ?? null;
  const heroLabel = data.servingToken
    ? `Now Serving · ${data.activeDoctor?.name ?? 'OPD'}`
    : nextWaiting
    ? `Up Next · ${data.activeDoctor?.name ?? 'OPD'}`
    : `${data.activeDoctor?.name ?? 'OPD'} · Queue Open`;

  return (
    <div className="min-h-screen bg-[var(--color-paper-warmth)] text-[var(--color-charcoal)]">
      {/* Apple-style Sticky Top Bar */}
      <header className="sticky top-0 z-40 border-b border-black/[0.06] bg-[var(--color-pure-white)]/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-xl items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-3">
            {data.clinic.logoUrl ? (
              <img
                src={data.clinic.logoUrl}
                alt={data.clinic.name}
                className="h-9 w-9 shrink-0 rounded-xl border border-black/[0.08] bg-white object-contain p-0.5"
              />
            ) : (
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--color-notion-blue)] text-[12px] font-bold text-white">
                {data.clinic.name.slice(0, 2).toUpperCase()}
              </span>
            )}
            <div className="min-w-0">
              <h1 className="truncate text-[16px] font-semibold tracking-[-0.015em] text-[var(--color-ink-black)]">
                {data.clinic.name}
              </h1>
              <p className="truncate text-[11px] text-[var(--color-stone)]">{data.clinic.opdHours}</p>
            </div>
          </div>

          {data.clinic.phone ? (
            <a href={`tel:${data.clinic.phone.replace(/[^+\d]/g, '')}`} className={buttonVariants({ size: 'sm', className: 'shrink-0' })}>
              <Phone className="h-4 w-4" aria-hidden="true" />
              <span className="sm:hidden">Call</span>
              <span className="hidden sm:inline">Call Reception</span>
            </a>
          ) : null}
        </div>
      </header>

      <main className="mx-auto max-w-xl space-y-4 px-4 py-6">
        {/* Shift Switcher + Live Indicator */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex rounded-[10px] border border-black/[0.08] bg-[var(--color-pure-white)] p-1">
            {(['Morning', 'Evening'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setShift(s)}
                className={`min-h-[44px] rounded-[7px] px-3.5 py-2 text-[13px] font-medium transition-colors cursor-pointer ${
                  shift === s
                    ? 'bg-[var(--color-notion-blue)] text-white'
                    : 'text-[var(--color-graphite)] hover:text-[var(--color-ink-black)]'
                }`}
              >
                {s} Shift
              </button>
            ))}
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse-soft" />
            Live Sync
          </span>
        </div>

        {/* Doctor Availability Notice */}
        {data.activeDoctor && (data.activeDoctor.doctorState !== 'in' || data.activeDoctor.doctorStatusNote) && (
          <Card
            surface="white"
            role="status"
            className="animate-reveal-mask border border-[#e89d01]/35 bg-[#ffb110]/12 px-4 py-3.5"
          >
            <p className="text-[13px] font-semibold text-[var(--color-ink-black)]">
              {DOCTOR_STATE_LABELS[data.activeDoctor.doctorState] ?? 'OPD status update'}
            </p>
            {data.activeDoctor.doctorStatusNote && (
              <p className="mt-0.5 text-[13px] text-[var(--color-graphite)]">
                {data.activeDoctor.doctorStatusNote}
              </p>
            )}
          </Card>
        )}

        {/* Hero Live Queue Card */}
        <Card surface="white" className="animate-reveal-mask overflow-hidden p-0">
          <div className="bg-[var(--color-sky-tint)]/70 px-6 py-7 text-center">
            <div className="inline-flex items-center justify-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider text-[var(--color-notion-blue)]">
              <AnimatedIcon icon={Activity} motion="pulse" className="h-3.5 w-3.5" />
              <span>{heroLabel}</span>
            </div>

            <div className="mt-3 flex min-h-[76px] items-center justify-center">
              {heroToken ? (
                <div className="text-[68px] font-bold leading-none tracking-[-0.04em] text-[var(--color-ink-black)] tabular-nums sm:text-[76px]">
                  <NumberOdometer value={heroToken} digits={3} prefix="#" />
                </div>
              ) : (
                <div className="space-y-1">
                  <p className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--color-ink-black)]">
                    No active wait
                  </p>
                  <p className="text-[13px] text-[var(--color-graphite)]">
                    Call reception to book a token
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Balanced 3-Stat Row */}
          <div className="grid grid-cols-3 divide-x divide-black/[0.06] border-t border-black/[0.06] bg-[var(--color-pure-white)]">
            <div className="px-3 py-3.5 text-center">
              <div className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--color-stone)]">
                <Clock className="h-3 w-3" /> Est. Wait
              </div>
              <div className="mt-0.5 text-[18px] font-semibold text-[var(--color-ink-black)] tabular-nums">
                ~{data.avgWaitMin}m
              </div>
            </div>
            <div className="px-3 py-3.5 text-center">
              <div className="text-[11px] font-medium text-[var(--color-stone)]">Waiting</div>
              <div className="mt-0.5 text-[18px] font-semibold text-[var(--color-ink-black)] tabular-nums">
                {data.waitingCount}
              </div>
            </div>
            <div className="px-3 py-3.5 text-center">
              <div className="text-[11px] font-medium text-[var(--color-stone)]">Seen Today</div>
              <div className="mt-0.5 text-[18px] font-semibold text-[var(--color-ink-black)] tabular-nums">
                {data.seenToday}
              </div>
            </div>
          </div>
        </Card>

        {/* Your Token Spotlight */}
        {myToken > 0 && (() => {
          const myEntry = data.tokens.find((t) => t.t === myToken);
          const isServing = data.servingToken === myToken;
          const isSkipped = myEntry?.s === 'SKIPPED';
          const isDone = myEntry?.s === 'DONE';
          const isCancelled = myEntry?.s === 'CANCELLED';
          const isNext = !isSkipped && !isDone && !isCancelled && data.servingToken && myToken - data.servingToken === 1;
          return (
          <Card
            surface="white"
            className={`animate-reveal-mask flex items-center justify-between gap-3 p-5 ${
              isServing
                ? 'border-2 border-emerald-600 bg-emerald-500/5 animate-pulse-confirm'
                : isNext || isSkipped
                ? 'border-2 border-amber-500 bg-amber-500/5'
                : ''
            }`}
          >
            <div className="flex items-center gap-3">
              {isServing && (
                <div className="flex h-11 w-11 items-center justify-center rounded-[10px] border border-emerald-500/20 bg-emerald-500/10 text-emerald-700">
                  <AnimatedIcon icon={BellRing} motion="pulse" className="h-5 w-5" aria-hidden="true" />
                </div>
              )}
              <div>
                <p className="text-[12px] font-medium text-[var(--color-stone)]">
                  Your Token · {shift} Shift
                </p>
                <p className="text-[28px] font-bold text-[var(--color-notion-blue)] tabular-nums">
                  <NumberOdometer value={myToken} digits={3} prefix="#" />
                </p>
              </div>
            </div>
            <Badge
              variant={
                isServing
                  ? 'success'
                  : isCancelled
                  ? 'ember'
                  : isDone
                  ? 'neutral'
                  : isNext || isSkipped
                  ? 'marigold'
                  : 'blue'
              }
            >
              {isServing
                ? 'Your Turn Now'
                : isDone
                ? 'Completed'
                : isCancelled
                ? 'Cancelled'
                : isSkipped
                ? 'On Hold'
                : isNext
                ? 'You Are Next'
                : data.servingToken && myToken > data.servingToken
                ? `${myToken - data.servingToken} ahead`
                : data.dateKey}
            </Badge>
          </Card>
          );
        })()}

        {/* Privacy-First Queue List (Hick's Law: Waiting Up Front, Completed Collapsed) */}
        <Card surface="white" className="space-y-4 p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[15px] font-semibold text-[var(--color-ink-black)]">
              Queue Lineup
            </h2>
            <div className="flex items-center gap-2">
              {data.tokens.length > 0 && (
                <Sheet>
                  <SheetTrigger asChild>
                    <Button variant="outline" size="sm" className="gap-1.5 text-[13px]">
                      <AnimatedIcon icon={CalendarDays} className="h-3.5 w-3.5" aria-hidden="true" />
                      Token Grid
                    </Button>
                  </SheetTrigger>
                  <SheetContent className="max-h-[75vh] overflow-y-auto rounded-t-[20px]">
                    <SheetHeader className="mx-auto max-w-xl text-left">
                      <SheetTitle className="flex items-center gap-2 text-[17px]">
                        <AnimatedIcon icon={CalendarDays} className="h-4 w-4 text-[var(--color-notion-blue)]" />
                        Live Token Board · {shift} Shift
                      </SheetTitle>
                    </SheetHeader>
                    <div className="mx-auto mt-4 grid max-w-xl grid-cols-4 gap-2.5 pb-4 sm:grid-cols-6">
                      {data.tokens.map((tok) => {
                        const isGone = tok.s === 'DONE' || tok.s === 'SKIPPED';
                        const isServing = tok.s === 'SERVING';
                        return (
                          <div
                            key={tok.t}
                            className={`flex h-12 items-center justify-center rounded-[10px] border text-[14px] font-semibold tabular-nums transition-colors ${
                              isServing
                                ? 'border-[var(--color-notion-blue)] bg-[var(--color-sky-tint)] text-[var(--color-notion-blue)]'
                                : isGone
                                  ? 'border-black/[0.06] bg-[var(--color-paper-warmth)] text-[var(--color-stone)] line-through opacity-40'
                                  : 'border-black/[0.1] bg-white text-[var(--color-ink-black)]'
                            }`}
                          >
                            #{padToken(tok.t)}
                          </div>
                        );
                      })}
                    </div>
                  </SheetContent>
                </Sheet>
              )}
              <span className="text-[12px] text-[var(--color-stone)] tabular-nums">
                {data.dateKey}
              </span>
            </div>
          </div>

          {data.tokens.length === 0 ? (
            <EmptyState
              mood="calm"
              title="Queue is wide open"
              description="No patients are waiting right now. Call reception to book a token."
            />
          ) : (
            <div className="space-y-3">
              {/* Active / Waiting */}
              <div className="flex flex-wrap gap-2">
                {data.servingToken && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-notion-blue)] px-3.5 py-1.5 text-[13px] font-semibold text-white tabular-nums">
                    #{padToken(data.servingToken)} · Serving
                  </span>
                )}
                {waitingTokens.map((t, i) => (
                  <span
                    key={t.t}
                    className={`rounded-full px-3.5 py-1.5 text-[13px] font-medium tabular-nums ${
                      i === 0 && !data.servingToken
                        ? 'bg-[var(--color-sky-tint)] text-[var(--color-notion-blue)] font-semibold'
                        : 'bg-[var(--color-paper-warmth)] text-[var(--color-charcoal)]'
                    }`}
                  >
                    #{padToken(t.t)}
                  </span>
                ))}
                {!data.servingToken && waitingTokens.length === 0 && (
                  <p className="text-[13px] text-[var(--color-graphite)]">
                    All {completedTokens.length} tokens for this shift have been seen.
                  </p>
                )}
              </div>

              {/* Collapsible Completed Tokens */}
              {completedTokens.length > 0 && (
                <div className="border-t border-black/[0.06] pt-2.5">
                  <button
                    type="button"
                    onClick={() => setShowCompleted((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--color-stone)] hover:text-[var(--color-charcoal)] cursor-pointer"
                  >
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform duration-200 ${
                        showCompleted ? 'rotate-180' : ''
                      }`}
                    />
                    {showCompleted ? 'Hide' : 'Show'} {completedTokens.length} completed
                  </button>

                  {showCompleted && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5 animate-reveal-mask">
                      {completedTokens.map((t) => (
                        <span
                          key={t.t}
                          className="rounded-full bg-[var(--color-paper-warmth)] px-3 py-1 text-[12px] text-[var(--color-stone)] line-through tabular-nums"
                        >
                          #{padToken(t.t)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </Card>

        {data.clinic.phone && (
          <div className="pt-1">
            <a
              href={`tel:${data.clinic.phone.replace(/[^+\d]/g, '')}`}
              className={buttonVariants({ size: 'lg', className: 'w-full min-h-[52px] text-[15px]' })}
            >
              <Phone className="h-4 w-4" />
              Call reception to book token or any help · {data.clinic.phone}
            </a>
          </div>
        )}
      </main>
    </div>
  );
}
