'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, PauseCircle, Play, RotateCcw, Stethoscope } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '@/components/layout/AppShell';
import { AnimatedIcon } from '@/components/ui/animated-icon';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { padToken } from '@/lib/domain';
import { fetchJson } from '@/lib/fetch-json';
import { usePermissions } from '@/lib/use-permissions';
import { DoctorStatusControl } from '@/components/queue/DoctorStatusControl';
import { useQueueStream } from '@/lib/use-queue-stream';

interface DoctorQueueResponse {
  dateKey: string;
  shift: string;
  currentUserId?: string;
  currentUserRole?: string;
  doctors: Array<{ id: string; userId?: string | null; name: string; specialty: string; doctorState: string; doctorStatusNote?: string | null }>;
  tokens: Array<{
    id: string;
    tokenNumber: number;
    status: string;
    doctorId: string;
    notes?: string;
    patient: { id: string; mrn: string; name: string; phone: string; age?: number | null; gender?: string };
  }>;
}

const DOC_STATES = [
  { value: 'in', label: 'In OPD' },
  { value: 'break', label: 'Break' },
  { value: 'paused', label: 'Paused' },
  { value: 'out', label: 'Out' },
] as const;

export default function DoctorOpdConsolePage() {
  const qc = useQueryClient();
  const { can } = usePermissions();
  const canUpdateQueue = can('OPD_QUEUE', 'canUpdate');
  const [shift, setShift] = useState<'Morning' | 'Evening'>('Morning');
  const [selectedDoctorId, setSelectedDoctorId] = useState<string>('');

  useQueueStream({ queryKey: ['queue'] });

  const { data, isLoading, isError, error, refetch } = useQuery<DoctorQueueResponse>({
    queryKey: ['queue', shift],
    queryFn: () => fetchJson<DoctorQueueResponse>(`/api/queue?shift=${shift}`, { cache: 'no-store' }),
    refetchInterval: 4000,
  });

  const matchedDoctor = data?.currentUserId
    ? data.doctors.find((d) => d.userId === data.currentUserId)
    : undefined;
  const doctor =
    (selectedDoctorId ? data?.doctors.find((d) => d.id === selectedDoctorId) : undefined) ??
    matchedDoctor ??
    data?.doctors?.[0];
  const canSwitchDoctor = (data?.doctors.length ?? 0) > 1 && (!matchedDoctor || data?.currentUserRole !== 'DOCTOR');
  const tokens = (data?.tokens ?? []).filter((t) => !doctor || t.doctorId === doctor.id);
  const serving = tokens.find((t) => t.status === 'SERVING');
  const waiting = tokens.filter((t) => t.status === 'WAITING');

  const actionMutation = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const res = await fetch('/api/queue', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(typeof body?.error === 'string' ? body.error : 'Could not update queue');
      }
      return res.json();
    },
    onError: (err: Error) => toast.error(err.message),
    onSuccess: (res, payload) => {
      if (payload.action === 'HOLD_AND_CALL_NEXT') {
        if (res?.serving) {
          toast.success(`Previous placed On Hold · Now serving #${padToken(res.serving.tokenNumber)}`);
        } else {
          toast.info('Current patient placed On Hold · No waiting patients left');
        }
      } else if (payload.action === 'CALL_SPECIFIC' && res?.serving) {
        const held = Number(res.heldCount ?? 0);
        toast.success(
          held > 0
            ? `Called #${padToken(res.serving.tokenNumber)} · ${held} preceding placed On Hold`
            : `Now serving #${padToken(res.serving.tokenNumber)}`
        );
      }
      qc.setQueryData<DoctorQueueResponse>(['queue', shift], (old) => {
        if (!old) return old;
        if (payload.action === 'DOCTOR_STATE') {
          return {
            ...old,
            doctors: old.doctors.map((d) =>
              d.id === payload.doctorId ? { ...d, doctorState: String(payload.doctorState) } : d
            ),
          };
        }
        if (payload.action === 'MARK_DONE' || payload.action === 'SKIP') {
          const nextStatus = payload.action === 'MARK_DONE' ? 'DONE' : 'SKIPPED';
          return {
            ...old,
            tokens: old.tokens.map((t) => (t.id === payload.tokenId ? { ...t, status: nextStatus } : t)),
          };
        }
        if (payload.action === 'RECALL') {
          return {
            ...old,
            tokens: old.tokens.map((t) => (t.id === payload.tokenId ? { ...t, status: 'WAITING' } : t)),
          };
        }
        if (payload.action === 'CALL_NEXT' || payload.action === 'HOLD_AND_CALL_NEXT') {
          const docId = payload.doctorId;
          const prevNextStatus = payload.action === 'HOLD_AND_CALL_NEXT' ? 'SKIPPED' : 'DONE';
          let promoted = false;
          return {
            ...old,
            tokens: old.tokens.map((t) => {
              if (t.doctorId !== docId) return t;
              if (t.status === 'SERVING') return { ...t, status: prevNextStatus };
              if (!promoted && t.status === 'WAITING') {
                promoted = true;
                return { ...t, status: 'SERVING' };
              }
              return t;
            }),
          };
        }
        if (payload.action === 'CALL_SPECIFIC') {
          const target = old.tokens.find((t) => t.id === payload.tokenId);
          if (!target) return old;
          const holdPreceding = payload.holdPreceding !== false && target.status === 'WAITING';
          return {
            ...old,
            tokens: old.tokens.map((t) => {
              if (t.doctorId !== target.doctorId) return t;
              if (t.id === target.id) return { ...t, status: 'SERVING' };
              if (t.status === 'SERVING') return { ...t, status: 'DONE' };
              if (holdPreceding && t.status === 'WAITING' && t.tokenNumber < target.tokenNumber) {
                return { ...t, status: 'SKIPPED' };
              }
              return t;
            }),
          };
        }
        return old;
      });
      return qc.invalidateQueries({ queryKey: ['queue'] });
    },
  });

  return (
    <AppShell>
      <div className="space-y-6 py-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[14px] text-[#707070]">
              {data?.dateKey ?? 'Today'} · {shift} Shift · Doctor OPD Queue
            </p>
            <h1 className="text-[32px] font-semibold tracking-[-0.02em] text-[#1d1d1f]">
              {doctor ? doctor.name : 'Doctor OPD'}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canSwitchDoctor && data?.doctors && (
              <select
                aria-label="Select doctor"
                value={doctor?.id ?? ''}
                onChange={(e) => setSelectedDoctorId(e.target.value)}
                className="min-h-[44px] rounded-[10px] border border-black/[0.08] bg-white px-3 text-[16px] md:text-[13px] font-medium text-[#1d1d1f]"
              >
                {data.doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            )}
            <div className="flex rounded-[10px] border border-black/[0.08] bg-white p-1">
              {(['Morning', 'Evening'] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setShift(s)}
                  className={`rounded-[7px] px-3 py-1.5 text-[13px] font-medium transition ${
                    shift === s ? 'bg-[#0075de] text-white' : 'text-[#615d59]'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        </div>

        {doctor && canUpdateQueue && (
          <DoctorStatusControl
            doctorId={doctor.id}
            doctorState={doctor.doctorState}
            doctorStatusNote={doctor.doctorStatusNote}
            pending={actionMutation.isPending}
            onUpdate={(p) => actionMutation.mutate({ action: 'DOCTOR_STATE', ...p })}
          />
        )}

        {isError ? (
          <Card surface="white" className="flex flex-wrap items-center justify-between gap-3 border-red-200 bg-red-50/60">
            <div className="text-[14px] text-red-700">
              <span className="font-semibold">Unable to load doctor queue:</span>{' '}
              {error instanceof Error ? error.message : 'Please try again.'}
            </div>
            <Button size="sm" variant="subtle" onClick={() => refetch()}>
              Retry
            </Button>
          </Card>
        ) : isLoading && !data ? (
          <div className="space-y-4">
            <Skeleton className="h-28 w-full rounded-[14px]" />
            <Skeleton className="h-64 w-full rounded-[14px]" />
          </div>
        ) : (
        <>
        <Card surface="white" className="flex flex-wrap items-center justify-between gap-4">
          {serving ? (
            <div>
              <span className="text-[12px] font-semibold uppercase tracking-wider text-[#0075de]">
                Inside now
              </span>
              <div className="mt-1 flex items-baseline gap-3">
                <span className="text-[64px] leading-none font-bold tabular-nums text-[#111111]">
                  #{padToken(serving.tokenNumber)}
                </span>
                <span className="text-[18px] font-semibold">{serving.patient.name}</span>
                <span className="text-[13px] text-[#707070]">
                  {serving.patient.mrn}
                  {serving.patient.age ? ` · ${serving.patient.age}y` : ''}
                  {serving.patient.gender ? ` · ${serving.patient.gender}` : ''}
                </span>
              </div>
              {serving.notes ? (
                <p className="mt-1 text-[13px] text-[#615d59]">Note: {serving.notes}</p>
              ) : null}
            </div>
          ) : (
            <div className="flex items-center gap-3 text-[#707070]">
              <AnimatedIcon icon={Stethoscope} className="h-5 w-5" />
              <span>No patient currently inside. {waiting.length} waiting in queue.</span>
            </div>
          )}

          {canUpdateQueue && (
            <div className="flex flex-wrap items-center gap-2">
              {serving && doctor && (
                <Button
                  variant="subtle"
                  className="text-amber-800 hover:bg-amber-50"
                  disabled={actionMutation.isPending}
                  onClick={() =>
                    actionMutation.mutate({ action: 'HOLD_AND_CALL_NEXT', doctorId: doctor.id, shift })
                  }
                >
                  <PauseCircle className="h-4 w-4" />
                  Not here? Hold
                </Button>
              )}
              {doctor && (
                <Button
                  disabled={waiting.length === 0 || actionMutation.isPending}
                  onClick={() => actionMutation.mutate({ action: 'CALL_NEXT', doctorId: doctor.id, shift })}
                >
                  <Play className="h-4 w-4" />
                  {serving ? `Done, call next · ${waiting.length} waiting` : `Call next · ${waiting.length} waiting`}
                </Button>
              )}
            </div>
          )}
        </Card>

        <Card surface="white">
          <h2 className="mb-3 text-[16px] font-semibold">Today</h2>
          {tokens.length === 0 ? (
            <EmptyState
              icon={Stethoscope}
              illustration="doctor"
              title="No patients yet"
              description="Tokens booked at reception or online will appear here in real time."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Token</TableHead>
                  <TableHead>Patient</TableHead>
                  <TableHead>Details</TableHead>
                  <TableHead>Status</TableHead>
                  {canUpdateQueue && <TableHead className="text-right">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {tokens.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell className="font-mono font-semibold tabular-nums">
                      #{padToken(t.tokenNumber)}
                    </TableCell>
                    <TableCell className="font-medium">{t.patient.name}</TableCell>
                    <TableCell className="text-[12px] text-[#707070]">
                      {t.patient.mrn} · {t.patient.phone}
                      {t.notes ? ` · ${t.notes}` : ''}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          t.status === 'SERVING'
                            ? 'blue'
                            : t.status === 'DONE'
                            ? 'success'
                            : t.status === 'SKIPPED'
                            ? 'marigold'
                            : 'neutral'
                        }
                      >
                        {t.status === 'SKIPPED' ? 'ON HOLD' : t.status}
                      </Badge>
                    </TableCell>
                    {canUpdateQueue && (
                      <TableCell className="text-right space-x-1">
                        {t.status === 'WAITING' && (
                          <>
                            <Button
                              size="sm"
                              variant="subtle"
                              title="Call now (puts earlier waiting tokens On Hold)"
                              disabled={actionMutation.isPending}
                              onClick={() =>
                                actionMutation.mutate({
                                  action: 'CALL_SPECIFIC',
                                  tokenId: t.id,
                                  holdPreceding: true,
                                })
                              }
                            >
                              <Play className="h-3 w-3" />
                              Call
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              title="Put On Hold"
                              disabled={actionMutation.isPending}
                              onClick={() => actionMutation.mutate({ action: 'SKIP', tokenId: t.id })}
                            >
                              <PauseCircle className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                        {t.status === 'SKIPPED' && (
                          <>
                            <Button
                              size="sm"
                              variant="subtle"
                              title="Call patient directly now"
                              disabled={actionMutation.isPending}
                              onClick={() =>
                                actionMutation.mutate({
                                  action: 'CALL_SPECIFIC',
                                  tokenId: t.id,
                                  holdPreceding: false,
                                })
                              }
                            >
                              <Play className="h-3 w-3" />
                              Call
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              title="Return to Waiting Queue"
                              disabled={actionMutation.isPending}
                              onClick={() => actionMutation.mutate({ action: 'RECALL', tokenId: t.id })}
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>
        </>
        )}
      </div>
    </AppShell>
  );
}
