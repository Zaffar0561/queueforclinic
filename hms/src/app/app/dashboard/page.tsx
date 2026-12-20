'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { AnimatedIcon } from '@/components/ui/animated-icon';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { MODULE_CATALOG } from '@/lib/domain';
import { usePermissions } from '@/lib/use-permissions';
import { useQueueStream } from '@/lib/use-queue-stream';

interface DashboardResponse {
  user: { name: string; role: string };
  clinic: { name: string; slug: string; plan: string };
  dateKey: string;
  metrics: Array<{ label: string; value: string | number; href: string }>;
  permissions: Array<{ moduleKey: string; canRead: boolean }>;
  recentLogs: Array<{ id: string; action: string; entityType: string; createdAt: string }>;
}

export default function RoleDashboardPage() {
  useQueueStream({ queryKey: ['role-dashboard'] });

  const { data, isLoading, isError, error, refetch } = useQuery<DashboardResponse>({
    queryKey: ['role-dashboard'],
    queryFn: async () => {
      const res = await fetch('/api/dashboard');
      if (!res.ok) throw new Error('Failed to load workspace');
      return res.json();
    },
    refetchInterval: 4000,
  });

  const { isDoctor, canAccessPage } = usePermissions();

  const shortcuts = MODULE_CATALOG.filter((m) => m.v1Implemented)
    .map((m) => {
      if (m.key === 'OPD_QUEUE' && isDoctor) {
        return {
          ...m,
          label: 'Doctor OPD Console',
          description: 'Your live consultation queue, doctor status, and next-patient calling.',
          href: '/app/doctor',
        };
      }
      return m;
    })
    .filter((m) => canAccessPage(m.href));

  return (
    <AppShell>
      <div className="space-y-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[13px] text-[#757575] tabular-nums">
              {data?.clinic.name ?? 'Workspace'} · {data?.dateKey ?? ''}
            </p>
            <h1 className="mt-1 text-[36px] font-bold leading-[1.1] tracking-[-0.025em] text-[#000000]">
              {data ? `Welcome, ${data.user.name.split(' ')[0]}.` : 'Workspace'}
            </h1>
          </div>
          {data?.user.role && (
            <Badge variant="dark" className="px-3.5 py-1.5">
              {data.user.role.replace('_', ' ')}
            </Badge>
          )}
        </div>

        {/* Calm KPI Row */}
        {isError ? (
          <Card surface="white" className="flex flex-wrap items-center justify-between gap-3 border-red-200 bg-red-50/60">
            <p className="text-[14px] text-red-700">
              {error instanceof Error ? error.message : 'Unable to load workspace metrics.'}
            </p>
            <Button size="sm" variant="subtle" onClick={() => refetch()}>
              Retry
            </Button>
          </Card>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {isLoading
            ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-32 rounded-[12px]" />)
            : (data?.metrics ?? []).map((m, idx) => (
                <Link key={m.label} href={m.href} className="group block">
                  <Card
                    surface={idx === 0 ? 'sky' : 'white'}
                    style={{ animationDelay: `${idx * 45}ms` }}
                    className="animate-reveal-mask flex h-full flex-col justify-between transition-colors hover:border-[#0075de]/40"
                  >
                    <span className="text-[13px] font-medium text-[#615d59]">{m.label}</span>
                    <div className="mt-5 flex items-baseline justify-between">
                      <span className="text-[36px] font-bold leading-none tracking-[-0.02em] text-[#000000] tabular-nums">
                        {m.value}
                      </span>
                      <AnimatedIcon
                        icon={ArrowRight}
                        motion="hover-nudge"
                        className="h-4 w-4 text-[#0075de]"
                      />
                    </div>
                  </Card>
                </Link>
              ))}
        </div>

        {/* Role-Permitted ERP Modules */}
        <div>
          <h2 className="mb-4 text-[20px] font-semibold tracking-[-0.015em] text-[#000000]">
            Your Modules
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {shortcuts.map((mod) => (
              <Link key={mod.key} href={mod.href} className="group block">
                <Card surface="white" className="flex h-full flex-col justify-between transition-colors hover:border-black/20">
                  <div>
                    <h3 className="text-[18px] font-semibold text-[#000000]">{mod.label}</h3>
                    <p className="mt-1.5 text-[14px] leading-[1.45] text-[#615d59]">
                      {mod.description}
                    </p>
                  </div>
                  <span className="mt-4 inline-flex items-center gap-1 text-[14px] font-medium text-[#0075de] group-hover:underline">
                    Open module →
                  </span>
                </Card>
              </Link>
            ))}
          </div>
        </div>

        {/* Clinic Admin Activity */}
        {data && data.recentLogs.length > 0 && (
          <Card surface="white">
            <h2 className="mb-3 text-[16px] font-semibold text-[#000000]">Recent Activity</h2>
            <div className="divide-y divide-black/[0.06]">
              {data.recentLogs.map((log) => (
                <div key={log.id} className="flex items-center justify-between py-2.5 text-[14px]">
                  <span className="font-medium text-[#111111]">{log.action.replaceAll('_', ' ')}</span>
                  <span className="text-[#757575] tabular-nums">
                    {new Date(log.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>
    </AppShell>
  );
}
