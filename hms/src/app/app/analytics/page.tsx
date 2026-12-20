'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, BarChart3, Clock, CreditCard, TrendingUp } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { useQueueStream } from '@/lib/use-queue-stream';

interface AnalyticsResponse {
  clinicName: string;
  days: number;
  summary: {
    totalTokens: number;
    completedTokens: number;
    completionRate: number;
    avgWaitMins: number;
    totalRevenue: number;
  };
  dailyTrend: Array<{ dateKey: string; label: string; total: number; done: number; revenue: number }>;
  shiftSplit: { Morning: number; Evening: number };
  sourceSplit: { DESK: number; QR: number; WHATSAPP: number };
  paymentSplit: { UPI: number; CASH: number; CARD: number };
  doctorBreakdown: Array<{
    id: string;
    name: string;
    specialty: string;
    totalTokens: number;
    completedTokens: number;
  }>;
}

export default function AnalyticsPage() {
  const [days, setDays] = useState<7 | 14 | 30>(7);
  useQueueStream({ queryKey: ['clinic-analytics'] });

  const { data, isLoading, isError, error, refetch } = useQuery<AnalyticsResponse>({
    queryKey: ['clinic-analytics', days],
    queryFn: async () => {
      const res = await fetch(`/api/analytics?days=${days}`);
      if (!res.ok) throw new Error('Failed to load analytics');
      return res.json();
    },
    refetchInterval: 10_000,
  });

  const maxDaily = Math.max(1, ...(data?.dailyTrend ?? []).map((d) => d.total));
  const totalShift = Math.max(1, (data?.shiftSplit.Morning ?? 0) + (data?.shiftSplit.Evening ?? 0));
  const totalSource = Math.max(
    1,
    (data?.sourceSplit.DESK ?? 0) + (data?.sourceSplit.QR ?? 0) + (data?.sourceSplit.WHATSAPP ?? 0)
  );
  const totalPay = Math.max(
    1,
    (data?.paymentSplit.UPI ?? 0) + (data?.paymentSplit.CASH ?? 0) + (data?.paymentSplit.CARD ?? 0)
  );

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[13px] text-[var(--color-stone)]">
              {data?.clinicName ?? 'Clinic'} · OPD Queue &amp; Revenue Patterns
            </p>
            <h1 className="mt-1 text-[32px] font-bold tracking-[-0.02em] text-[var(--color-ink-black)]">
              Analytics &amp; Patterns
            </h1>
          </div>

          <div className="flex rounded-[10px] border border-black/[0.08] bg-[var(--color-pure-white)] p-1">
            {([7, 14, 30] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`min-h-[44px] rounded-[7px] px-3.5 py-2 text-[13px] font-medium transition-colors cursor-pointer ${
                  days === d
                    ? 'bg-[var(--color-notion-blue)] text-white'
                    : 'text-[var(--color-graphite)] hover:text-[var(--color-ink-black)]'
                }`}
              >
                Last {d}d
              </button>
            ))}
          </div>
        </div>

        {/* Summary KPI Row */}
        {isError ? (
          <Card surface="white" className="flex flex-wrap items-center justify-between gap-3 border-red-200 bg-red-50/60">
            <p className="text-[14px] text-red-700">
              {error instanceof Error ? error.message : 'Unable to load analytics.'}
            </p>
            <Button size="sm" variant="subtle" onClick={() => refetch()}>
              Retry
            </Button>
          </Card>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {isLoading ? (
            Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-[12px]" />)
          ) : (
            <>
              <Card surface="sky">
                <div className="flex items-center justify-between text-[13px] font-medium text-[var(--color-graphite)]">
                  <span>Total Tokens ({days}d)</span>
                  <Activity className="h-4 w-4 text-[var(--color-notion-blue)]" />
                </div>
                <div className="mt-3 text-[34px] font-bold leading-none text-[var(--color-ink-black)] tabular-nums">
                  {data?.summary.totalTokens ?? 0}
                </div>
              </Card>

              <Card surface="white">
                <div className="flex items-center justify-between text-[13px] font-medium text-[var(--color-graphite)]">
                  <span>Completion Rate</span>
                  <TrendingUp className="h-4 w-4 text-emerald-600" />
                </div>
                <div className="mt-3 text-[34px] font-bold leading-none text-[var(--color-ink-black)] tabular-nums">
                  {data?.summary.completionRate ?? 0}%
                </div>
              </Card>

              <Card surface="white">
                <div className="flex items-center justify-between text-[13px] font-medium text-[var(--color-graphite)]">
                  <span>Avg Consult Time</span>
                  <Clock className="h-4 w-4 text-[var(--color-notion-blue)]" />
                </div>
                <div className="mt-3 text-[34px] font-bold leading-none text-[var(--color-ink-black)] tabular-nums">
                  {data?.summary.avgWaitMins ?? 10}m
                </div>
              </Card>

              <Card surface="white">
                <div className="flex items-center justify-between text-[13px] font-medium text-[var(--color-graphite)]">
                  <span>Collected Revenue</span>
                  <CreditCard className="h-4 w-4 text-emerald-600" />
                </div>
                <div className="mt-3 text-[34px] font-bold leading-none text-[var(--color-ink-black)] tabular-nums">
                  ₹{data?.summary.totalRevenue ?? 0}
                </div>
              </Card>
            </>
          )}
        </div>

        {!isLoading && (data?.summary.totalTokens ?? 0) === 0 ? (
          <Card surface="white">
            <EmptyState
              icon={BarChart3}
              mood="calm"
              title="No OPD pattern data yet"
              description={`Once patients book tokens via Desk, QR, or WhatsApp over the next ${days} days, daily trends and shift patterns will appear here automatically.`}
            />
          </Card>
        ) : (
          <>
            {/* Daily Token Volume Bar Chart */}
            <Card surface="white" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[18px] font-semibold text-[var(--color-ink-black)]">
                    Daily Token Volume Pattern
                  </h2>
                  <p className="text-[13px] text-[var(--color-graphite)]">
                    Total issued vs completed consultations per day
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[12px] text-[var(--color-graphite)]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-[var(--color-sky-tint)] border border-[var(--color-notion-blue)]/40" />
                    Issued
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-[var(--color-notion-blue)]" />
                    Completed
                  </span>
                </div>
              </div>

              <div className="flex h-48 items-end gap-2 pt-4 overflow-x-auto">
                {(data?.dailyTrend ?? []).map((day) => {
                  const totalPct = Math.round((day.total / maxDaily) * 100);
                  const donePct = day.total > 0 ? Math.round((day.done / day.total) * 100) : 0;
                  return (
                    <div
                      key={day.dateKey}
                      className="flex min-w-[28px] flex-1 flex-col items-center gap-1.5"
                      title={`${day.dateKey}: ${day.total} issued, ${day.done} done, ₹${day.revenue}`}
                    >
                      <span className="text-[11px] font-medium text-[var(--color-stone)] tabular-nums">
                        {day.total > 0 ? day.total : ''}
                      </span>
                      <div className="relative flex h-32 w-full max-w-[34px] items-end overflow-hidden rounded-t-[6px] bg-[var(--color-paper-warmth)]">
                        <div
                          className="relative w-full rounded-t-[6px] bg-[var(--color-sky-tint)] transition-[height] duration-300"
                          style={{ height: `${Math.max(day.total > 0 ? 8 : 0, totalPct)}%` }}
                        >
                          <div
                            className="absolute bottom-0 left-0 right-0 rounded-t-[4px] bg-[var(--color-notion-blue)] transition-[height] duration-300"
                            style={{ height: `${donePct}%` }}
                          />
                        </div>
                      </div>
                      <span className="text-[11px] text-[var(--color-stone)] tabular-nums">
                        {day.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </Card>

            {/* Shift, Source & Payment Patterns */}
            <div className="grid gap-4 lg:grid-cols-3">
              {/* Shift Pattern */}
              <Card surface="white" className="space-y-4">
                <h2 className="text-[16px] font-semibold text-[var(--color-ink-black)]">
                  Shift Distribution
                </h2>
                <div className="space-y-3">
                  {(['Morning', 'Evening'] as const).map((shift) => {
                    const count = data?.shiftSplit[shift] ?? 0;
                    const pct = Math.round((count / totalShift) * 100);
                    return (
                      <div key={shift} className="space-y-1">
                        <div className="flex justify-between text-[13px]">
                          <span className="font-medium text-[var(--color-charcoal)]">{shift} Shift</span>
                          <span className="text-[var(--color-graphite)] tabular-nums">
                            {count} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2.5 overflow-hidden rounded-full bg-[var(--color-paper-warmth)]">
                          <div
                            className="h-full rounded-full bg-[var(--color-notion-blue)]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>

              {/* Booking Source Pattern */}
              <Card surface="white" className="space-y-4">
                <h2 className="text-[16px] font-semibold text-[var(--color-ink-black)]">
                  Booking Channels
                </h2>
                <div className="space-y-3">
                  {[
                    { key: 'DESK' as const, label: 'Reception Desk', color: 'bg-[var(--color-notion-blue)]' },
                    { key: 'QR' as const, label: 'QR Self-Booking', color: 'bg-[var(--color-marigold)]' },
                    { key: 'WHATSAPP' as const, label: 'WhatsApp Bot', color: 'bg-emerald-600' },
                  ].map((ch) => {
                    const count = data?.sourceSplit[ch.key] ?? 0;
                    const pct = Math.round((count / totalSource) * 100);
                    return (
                      <div key={ch.key} className="space-y-1">
                        <div className="flex justify-between text-[13px]">
                          <span className="font-medium text-[var(--color-charcoal)]">{ch.label}</span>
                          <span className="text-[var(--color-graphite)] tabular-nums">
                            {count} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2.5 overflow-hidden rounded-full bg-[var(--color-paper-warmth)]">
                          <div className={`h-full rounded-full ${ch.color}`} style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>

              {/* Payment Method Mix */}
              <Card surface="white" className="space-y-4">
                <h2 className="text-[16px] font-semibold text-[var(--color-ink-black)]">
                  Revenue by Payment Mode
                </h2>
                <div className="space-y-3">
                  {(['UPI', 'CASH', 'CARD'] as const).map((method) => {
                    const amt = data?.paymentSplit[method] ?? 0;
                    const pct = Math.round((amt / totalPay) * 100);
                    return (
                      <div key={method} className="space-y-1">
                        <div className="flex justify-between text-[13px]">
                          <span className="font-medium text-[var(--color-charcoal)]">{method}</span>
                          <span className="text-[var(--color-graphite)] tabular-nums">
                            ₹{amt} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2.5 overflow-hidden rounded-full bg-[var(--color-paper-warmth)]">
                          <div
                            className="h-full rounded-full bg-emerald-600"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>
            </div>

            {/* Doctor Workload Breakdown */}
            <Card surface="white" className="space-y-3">
              <h2 className="text-[16px] font-semibold text-[var(--color-ink-black)]">
                Doctor Workload ({days}d)
              </h2>
              <div className="divide-y divide-black/[0.06]">
                {(data?.doctorBreakdown ?? []).map((doc) => (
                  <div key={doc.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <div>
                      <div className="text-[14px] font-semibold text-[var(--color-ink-black)]">
                        {doc.name}
                      </div>
                      <div className="text-[12px] text-[var(--color-stone)]">{doc.specialty}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="blue">{doc.totalTokens} tokens</Badge>
                      <Badge variant="success">{doc.completedTokens} done</Badge>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </>
        )}
      </div>
    </AppShell>
  );
}
