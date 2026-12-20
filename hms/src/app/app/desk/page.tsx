'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  Loader2,
  MessageCircle,
  PauseCircle,
  Play,
  RotateCcw,
  Users,
  X,
  Zap,
} from 'lucide-react';
import Link from 'next/link';
import { AppShell } from '@/components/layout/AppShell';
import { AnimatedIcon } from '@/components/ui/animated-icon';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { PhoneInput, type LookedUpPatient } from '@/components/ui/phone-input';
import { Skeleton, TableRowsSkeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { DEFAULT_SHIFT_TIMINGS, isValidPhone10, padToken, type ShiftTimingsMap } from '@/lib/domain';
import { fetchJson } from '@/lib/fetch-json';
import { useBookingQueue } from '@/lib/use-booking-queue';
import { usePermissions } from '@/lib/use-permissions';
import { DoctorStatusControl } from '@/components/queue/DoctorStatusControl';
import { VoicePatientFill } from '@/components/queue/VoicePatientFill';
import { useQueueStream } from '@/lib/use-queue-stream';

interface QueueResponse {
  clinic: {
    slug: string;
    name: string;
    countryCode: string;
    dailyTokenCap: number;
    opdHours: string;
    shiftTimings?: ShiftTimingsMap;
  };
  dateKey: string;
  shift: string;
  avgMins: number;
  currentUserId?: string;
  currentUserRole?: string;
  doctors: Array<{
    id: string;
    userId?: string | null;
    name: string;
    specialty: string;
    consultationFee: number;
    doctorState: string;
    doctorStatusNote?: string | null;
  }>;
  tokens: Array<{
    id: string;
    tokenNumber: number;
    status: 'WAITING' | 'SERVING' | 'DONE' | 'SKIPPED' | 'CANCELLED';
    source: string;
    doctorId: string;
    patient: { id: string; mrn: string; name: string; phone: string; age?: number | null; gender?: string };
    invoice?: {
      id: string;
      invoiceNo: string;
      status: string;
      paymentMethod: string | null;
      total: number;
    } | null;
  }>;
}

interface LastIssuedInfo {
  tokenNumber: number;
  patientName: string;
  invoiceId?: string | null;
  invoiceNo?: string | null;
  whatsappUrl: string;
  autoSent: boolean;
}

export default function ReceptionDeskPage() {
  const qc = useQueryClient();
  const [doctorId, setDoctorId] = useState('');
  const [shift, setShift] = useState<'Morning' | 'Evening'>('Morning');
  const [queueFilter, setQueueFilter] = useState<'ACTIVE' | 'ON_HOLD' | 'DONE'>('ACTIVE');
  const [timingsOpen, setTimingsOpen] = useState(false);
  const [waSent, setWaSent] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(localStorage.getItem('qfc-wa-sent') || '{}'); } catch { return {}; }
  });
  const markWaSent = (id: string) => setWaSent((prev) => {
    const next = { ...prev, [id]: true };
    try { localStorage.setItem('qfc-wa-sent', JSON.stringify(next)); } catch { }
    return next;
  });
  const [showMoreFields, setShowMoreFields] = useState(false);

  const [patientName, setPatientName] = useState('');
  const [patientPhone, setPatientPhone] = useState('');
  const [gender, setGender] = useState('');
  const [age, setAge] = useState('');
  const [bloodGroup, setBloodGroup] = useState('');
  const [allergies, setAllergies] = useState('');
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'UPI' | 'CARD'>('CASH');
  const [paymentStatus, setPaymentStatus] = useState<'PAID' | 'UNPAID'>('PAID');
  const [discount, setDiscount] = useState('0');

  const [lastIssued, setLastIssued] = useState<LastIssuedInfo | null>(null);
  const [formError, setFormError] = useState<string>('');
  const [shiftDraft, setShiftDraft] = useState<ShiftTimingsMap>(DEFAULT_SHIFT_TIMINGS);

  useQueueStream({ queryKey: ['queue'] });

  const { data, isLoading, isError, error, refetch } = useQuery<QueueResponse>({
    queryKey: ['queue', shift],
    queryFn: () => fetchJson<QueueResponse>(`/api/queue?shift=${shift}`, { cache: 'no-store' }),
    refetchInterval: 4000,
  });

  useEffect(() => {
    if (!timingsOpen && data?.clinic?.shiftTimings) {
      setShiftDraft(data.clinic.shiftTimings);
    }
  }, [data?.clinic?.shiftTimings, timingsOpen]);

  const { can, isDoctor } = usePermissions();
  const canCreateQueue = can('OPD_QUEUE', 'canCreate');
  const canUpdateQueue = can('OPD_QUEUE', 'canUpdate');
  const canUpdateTimings = can('SETTINGS', 'canUpdate');

  const matchedDoctor = data?.currentUserId
    ? data.doctors.find((d) => d.userId === data.currentUserId)
    : undefined;
  const canSwitchDoctor = (data?.doctors.length ?? 0) > 1 && (!matchedDoctor || !isDoctor);
  const activeDocId = (!canSwitchDoctor && matchedDoctor ? matchedDoctor.id : doctorId) || matchedDoctor?.id || data?.doctors[0]?.id || '';
  const activeDoc = data?.doctors.find((d) => d.id === activeDocId);
  const canManageActiveDoc = canUpdateQueue && (!isDoctor || !matchedDoctor || matchedDoctor.id === activeDocId);
  const docTokens = (data?.tokens ?? []).filter((t) => t.doctorId === activeDocId);
  const serving = docTokens.find((t) => t.status === 'SERVING');
  const waiting = docTokens.filter((t) => t.status === 'WAITING');
  const onHold = docTokens.filter((t) => t.status === 'SKIPPED');
  const doneTokens = docTokens.filter((t) => t.status === 'DONE');
  const totalToday = waiting.length + onHold.length + doneTokens.length + (serving ? 1 : 0);
  const visibleTokens =
    queueFilter === 'ACTIVE'
      ? docTokens.filter((t) => t.status === 'SERVING' || t.status === 'WAITING' || t.status === 'SKIPPED')
      : queueFilter === 'ON_HOLD'
        ? onHold
        : doneTokens.slice(-20).reverse();

  const bookingQueue = useBookingQueue({
    onSuccess: (res, job) => {
      const waUrl = res.whatsapp?.whatsappUrl ?? '';
      const autoSent = Boolean(res.whatsapp?.autoSent);
      setLastIssued({
        tokenNumber: res.token.tokenNumber,
        patientName: res.token.patient.name,
        invoiceId: res.invoice?.id ?? null,
        invoiceNo: res.invoice?.invoiceNo ?? null,
        whatsappUrl: waUrl,
        autoSent,
      });
      // Immediately append issued token into cache so UI updates without waiting for full refetch
      qc.setQueryData<QueueResponse>(['queue', job.payload.shift], (old) => {
        if (!old) return old;
        if (old.tokens.some((t) => t.id === res.token.id)) return old;
        return {
          ...old,
          tokens: [
            ...old.tokens,
            {
              ...res.token,
              invoice: res.invoice ?? null,
            },
          ],
        };
      });
      toast.success(`Token #${padToken(res.token.tokenNumber)} issued for ${res.token.patient.name}`);
    },
    onError: (err, job) => {
      toast.error(`${job.payload.patientName}: ${err.message}`);
    },
    onDrain: () => {
      void qc.invalidateQueries({ queryKey: ['queue'] });
    },
  });

  const activePendingJobs = bookingQueue.jobs.filter(
    (j) => (j.status === 'queued' || j.status === 'processing') && j.payload.doctorId === activeDocId && j.payload.shift === shift
  );

  const handleEnqueueBooking = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!activeDocId) {
      setFormError('Select a doctor before issuing a token.');
      return;
    }
    if (!isValidPhone10(patientPhone)) {
      setFormError('Please enter a valid Indian mobile number (10 digits starting 6, 7, 8 or 9).');
      return;
    }
    if (patientName.trim().length < 2) {
      setFormError('Patient name must be at least 2 characters.');
      return;
    }
    const parsedAge = age ? Number(age) : null;
    if (parsedAge !== null && (!Number.isInteger(parsedAge) || parsedAge < 0 || parsedAge > 120)) {
      setFormError('Age must be a whole number between 0 and 120.');
      return;
    }
    const parsedDiscount = Number(discount) || 0;
    if (parsedDiscount < 0) {
      setFormError('Discount cannot be negative.');
      return;
    }

    bookingQueue.enqueue({
      doctorId: activeDocId,
      patientName: patientName.trim(),
      patientPhone,
      gender,
      age: parsedAge,
      bloodGroup,
      allergies,
      notes,
      shift,
      paymentMethod,
      paymentStatus,
      discount: parsedDiscount,
    });

    // Clear immediately so receptionist can keep adding patients without waiting
    setPatientName('');
    setPatientPhone('');
    setGender('');
    setAge('');
    setBloodGroup('');
    setAllergies('');
    setNotes('');
    setDiscount('0');
    setShowMoreFields(false);
  };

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
      qc.setQueryData<QueueResponse>(['queue', shift], (old) => {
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
    onError: (err: Error) => toast.error(err.message),
  });

  const timingsMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'SHIFT_TIMINGS', shiftTimings: shiftDraft }),
      });
      if (!res.ok) throw new Error('Failed to update shift timings');
      return res.json();
    },
    onSuccess: () => {
      setTimingsOpen(false);
      return qc.refetchQueries({ queryKey: ['queue'] });
    },
  });

  const mutateQueue = actionMutation.mutate;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (e.key.toLowerCase() === 'c' && activeDocId && canManageActiveDoc) {
        mutateQueue({ action: 'CALL_NEXT', doctorId: activeDocId, shift });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeDocId, shift, mutateQueue, canManageActiveDoc]);

  const handlePatientFound = (p: LookedUpPatient | null) => {
    if (p) {
      setPatientName(p.name);
      if (p.gender) setGender(p.gender);
      if (p.age) setAge(String(p.age));
      if (p.bloodGroup) setBloodGroup(p.bloodGroup);
      if (p.allergies) setAllergies(p.allergies);
    }
  };

  return (
    <AppShell>
      <div className="space-y-3">
        {isError && (
          <Card surface="white" className="flex flex-wrap items-center justify-between gap-3 border-red-200 bg-red-50/60">
            <div className="text-[13px] text-red-700">
              <span className="font-semibold">Unable to load live queue:</span>{' '}
              {error instanceof Error ? error.message : 'Please check your connection and try again.'}
            </div>
            <Button size="sm" variant="subtle" onClick={() => refetch()}>
              Retry
            </Button>
          </Card>
        )}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[13px] text-[#757575] tabular-nums">
              {data?.dateKey ?? 'Today'} · {shift} Shift · Avg {data?.avgMins ?? 10}m
              {data?.clinic?.opdHours ? ` · ${data.clinic.opdHours}` : ''}
            </p>
            <h1 className="text-[30px] font-semibold tracking-[-0.02em] text-[#111111]">
              Reception
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {data?.clinic?.slug && (
              <Link
                href={`/book/${data.clinic.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] border border-black/[0.1] bg-[var(--color-pure-white)] px-3.5 text-[13px] font-medium text-[var(--color-charcoal)] hover:bg-[var(--color-paper-warmth)]"
              >
                Online Booking
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            )}
            {canUpdateTimings && (
              <Button size="sm" variant="subtle" onClick={() => setTimingsOpen(true)}>
                <Clock className="h-3.5 w-3.5" />
                Shift Timings
              </Button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex rounded-[10px] border border-black/[0.08] bg-white p-1">
            {(['Morning', 'Evening'] as const).map((s) => (
              <button
                key={s}
                onClick={() => setShift(s)}
                className={`min-h-[44px] rounded-[7px] px-3.5 py-2 text-[13px] font-medium transition-colors ${shift === s ? 'bg-[var(--color-notion-blue)] text-white' : 'text-[var(--color-graphite)] hover:text-[var(--color-charcoal)]'
                  }`}
              >
                {s}
              </button>
            ))}
          </div>

          {canSwitchDoctor && (
            <select
              className="h-9 rounded-[10px] border border-black/[0.1] bg-white px-3 text-[13px] font-medium"
              value={activeDocId}
              onChange={(e) => setDoctorId(e.target.value)}
            >
              {(data?.doctors ?? []).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} · ₹{d.consultationFee}
                </option>
              ))}
            </select>
          )}

        </div>

        {isLoading && !data ? (
          <Skeleton className="h-[112px] w-full rounded-[14px]" />
        ) : activeDoc && canManageActiveDoc ? (
          <DoctorStatusControl
            doctorId={activeDoc.id}
            doctorState={activeDoc.doctorState}
            doctorStatusNote={activeDoc.doctorStatusNote}
            pending={actionMutation.isPending}
            onUpdate={(p) => actionMutation.mutate({ action: 'DOCTOR_STATE', ...p })}
          />
        ) : null}

        {/* 1-Click Inline Walk-in + Cash/UPI Invoice Bar */}
        {canCreateQueue && (
          <Card surface="white" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Zap className="h-4 w-4 text-[#0075de]" />
                <span className="text-[14px] font-semibold">New patient</span>
                <span className="text-[12px] text-[#707070]">
                  Fee: ₹{activeDoc?.consultationFee ?? 500}
                </span>
              </div>
              <div className="flex items-start gap-3">
                <VoicePatientFill
                  onParsed={({ name, phone, age: spokenAge, gender: spokenGender }) => {
                    if (name) setPatientName(name);
                    if (phone) setPatientPhone(phone);
                    if (spokenAge !== undefined) setAge(String(spokenAge));
                    if (spokenGender) setGender(spokenGender);
                    if (spokenAge !== undefined || spokenGender) setShowMoreFields(true);
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowMoreFields((v) => !v)}
                  className="inline-flex min-h-[44px] items-center gap-1 text-[12px] font-medium text-[var(--color-notion-blue)]"
                >
                  {showMoreFields ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  {showMoreFields ? 'Less' : 'Age / Gender / Notes'}
                </button>
              </div>
            </div>

            <form className="space-y-3" onSubmit={handleEnqueueBooking}>
              <div className="grid gap-2.5 sm:grid-cols-12 items-start">
                <div className="sm:col-span-3">
                  <PhoneInput value={patientPhone} onChange={setPatientPhone} onPatientFound={handlePatientFound} />
                </div>
                <div className="flex items-start gap-3">
                  <VoicePatientFill
                    onParsed={({ name, phone }) => {
                      if (name) setPatientName(name);
                      if (phone) setPatientPhone(phone);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowMoreFields((v) => !v)}
                    className="inline-flex min-h-[44px] items-center gap-1 text-[12px] font-medium text-[var(--color-notion-blue)]"
                  >
                    {showMoreFields ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    {showMoreFields ? 'Less' : 'Age / Gender / Notes'}
                  </button>
                </div>
              </div>

              <form className="space-y-3" onSubmit={handleEnqueueBooking}>
                <div className="grid gap-2.5 sm:grid-cols-12 items-start">
                  <div className="sm:col-span-3">
                    <PhoneInput value={patientPhone} onChange={setPatientPhone} onPatientFound={handlePatientFound} />
                  </div>
                  <div className="sm:col-span-3">
                    <Input
                      placeholder="Patient Name *"
                      value={patientName}
                      onChange={(e) => setPatientName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="sm:col-span-3 flex rounded-[10px] border border-black/[0.1] bg-[#f6f5f4] p-1">
                    {(['CASH', 'UPI', 'CARD'] as const).map((pm) => (
                      <button
                        key={pm}
                        type="button"
                        onClick={() => {
                          setPaymentMethod(pm);
                          setPaymentStatus('PAID');
                        }}
                        className={`flex-1 rounded-[7px] py-1.5 text-[12px] font-semibold transition ${paymentMethod === pm && paymentStatus === 'PAID'
                          ? 'bg-white text-[#111111] shadow-sm'
                          : 'text-[#615d59]'
                          }`}
                      >
                        {pm}
                      </button>
                    ))}
                  </div>
                  <div className="sm:col-span-3">
                    <Button type="submit" className="w-full">
                      {`Book + ${paymentMethod} ₹${activeDoc?.consultationFee ?? 500}`}
                    </Button>
                  </div>
                </div>

                {showMoreFields && (
                  <div className="grid gap-2 sm:grid-cols-5 pt-1 border-t border-black/[0.06]">
                    <Input type="number" placeholder="Age" value={age} onChange={(e) => setAge(e.target.value)} />
                    <select
                      className="h-10 rounded-[8px] border border-black/[0.12] bg-white px-2 text-[13px]"
                      value={gender}
                      onChange={(e) => setGender(e.target.value)}
                    >
                      <option value="">Gender</option>
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                    <Input placeholder="Blood Group" value={bloodGroup} onChange={(e) => setBloodGroup(e.target.value)} />
                    <Input placeholder="Allergies" value={allergies} onChange={(e) => setAllergies(e.target.value)} />
                    <Input placeholder="Visit Note" value={notes} onChange={(e) => setNotes(e.target.value)} />
                  </div>
                )}

                {formError && <p className="text-[12px] text-[#b64400]">{formError}</p>}

                {bookingQueue.jobs.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-black/[0.06] pt-2.5 text-[12px]">
                    {bookingQueue.pendingCount > 0 && (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0075de]/10 px-2.5 py-1 font-medium text-[#0075de]">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Syncing {bookingQueue.pendingCount} {bookingQueue.pendingCount === 1 ? 'patient' : 'patients'} in background — keep adding
                      </span>
                    )}
                    {bookingQueue.jobs
                      .filter((j) => j.status === 'failed')
                      .map((j) => (
                        <span
                          key={j.id}
                          className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-2.5 py-1 font-medium text-red-700 border border-red-200"
                        >
                          {j.payload.patientName}: {j.error}
                          <button
                            type="button"
                            onClick={() => bookingQueue.retry(j.id)}
                            className="underline hover:text-red-900"
                          >
                            Retry
                          </button>
                          <button
                            type="button"
                            aria-label="Dismiss failed booking"
                            onClick={() => bookingQueue.dismiss(j.id)}
                            className="text-red-500 hover:text-red-800"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                  </div>
                )}
              </form>
          </Card>
        )}

        {lastIssued && (
          <Card surface="white" className="border-l-4 border-l-[#0f766e] bg-[#f0fdf4]/60">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[14px] font-semibold text-[#111111]">
                  Token #{padToken(lastIssued.tokenNumber)} issued for {lastIssued.patientName}
                  {lastIssued.invoiceNo ? ` · Invoice ${lastIssued.invoiceNo}` : ''}
                </p>
                <p className="text-[12px] text-[#615d59]">
                  {lastIssued.autoSent
                    ? 'WhatsApp tracking & invoice link sent automatically.'
                    : 'WhatsApp link ready with live tracking & branded invoice.'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {lastIssued.invoiceId && (
                  <a
                    href={`/api/billing/${lastIssued.invoiceId}/pdf`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-black/[0.12] bg-white px-3 text-[12px] font-medium hover:bg-[#f6f5f4]"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    Invoice PDF
                  </a>
                )}
                {lastIssued.whatsappUrl && (
                  <a
                    href={lastIssued.whatsappUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-[52px] items-center gap-2 rounded-full bg-[#16a34a] px-5 text-[16px] font-semibold text-white"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    Resend WhatsApp
                  </a>
                )}
              </div>
            </div>
          </Card>
        )}

        <div className="grid gap-4 lg:grid-cols-12">
          <Card surface="white" className="lg:col-span-4 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold uppercase tracking-wider text-[#707070]">
                Inside now
              </span>
              <Badge variant={serving ? 'success' : 'neutral'}>
                {serving ? 'IN CONSULTATION' : 'IDLE'}
              </Badge>
            </div>
            {serving ? (
              <div>
                <div className="text-[76px] leading-none font-bold tracking-tight tabular-nums text-[#0075de]">
                  #{padToken(serving.tokenNumber)}
                </div>
                <div className="text-[18px] font-semibold text-[#111111]">{serving.patient.name}</div>
                <div className="text-[13px] text-[#707070]">
                  {serving.patient.mrn} · {serving.patient.phone}
                </div>
              </div>
            ) : (
              <div className="py-4 text-[14px] text-[#707070]">
                No patient inside. Click Call Next to start.
              </div>
            )}
            {canManageActiveDoc && (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  {serving && waiting.length === 0 ? (
                    <Button
                      className="flex-1"
                      disabled={actionMutation.isPending}
                      onClick={() => actionMutation.mutate({ action: 'MARK_DONE', tokenId: serving.id })}
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Mark Done
                    </Button>
                  ) : (
                    <>
                      <Button
                        className="flex-1"
                        disabled={!activeDocId || waiting.length === 0 || actionMutation.isPending}
                        onClick={() => actionMutation.mutate({ action: 'CALL_NEXT', doctorId: activeDocId, shift })}
                      >
                        <Play className="h-4 w-4" />
                        {serving ? 'Done, call next' : 'Call next'}
                      </Button>
                      {serving && (
                        <Button
                          variant="subtle"
                          aria-label="Complete current patient"
                          title="Mark Done"
                          onClick={() => actionMutation.mutate({ action: 'MARK_DONE', tokenId: serving.id })}
                        >
                          <CheckCircle2 className="h-4 w-4" />
                        </Button>
                      )}
                    </>
                  )}
                </div>
                {serving && (
                  <Button
                    variant="subtle"
                    size="sm"
                    className="w-full text-amber-800 hover:bg-amber-50"
                    disabled={actionMutation.isPending}
                    onClick={() =>
                      actionMutation.mutate({ action: 'HOLD_AND_CALL_NEXT', doctorId: activeDocId, shift })
                    }
                  >
                    <PauseCircle className="h-3.5 w-3.5" />
                    Not here? Hold, call next
                  </Button>
                )}
              </div>
            )}
          </Card>

          <Card surface="white" className="lg:col-span-8">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[16px] font-semibold">
                {queueFilter === 'ACTIVE'
                  ? `Waiting (${waiting.length} waiting${onHold.length ? ` · ${onHold.length} on hold` : ''})`
                  : queueFilter === 'ON_HOLD'
                    ? `On Hold (${onHold.length})`
                    : 'Completed Today'}
              </h2>
              <div className="flex items-center gap-2">
                <span className="text-[12px] font-medium text-[var(--color-graphite)] tabular-nums">
                  Total: {totalToday}
                </span>
                <div className="flex rounded-[8px] border border-black/[0.08] bg-[var(--color-paper-warmth)] p-0.5 text-[12px]">
                  <button
                    onClick={() => setQueueFilter('ACTIVE')}
                    className={`rounded-[6px] px-2.5 py-1.5 font-medium ${queueFilter === 'ACTIVE' ? 'bg-[var(--color-pure-white)] text-[var(--color-charcoal)] shadow-sm' : 'text-[var(--color-graphite)]'
                      }`}
                  >
                    Active ({waiting.length + (serving ? 1 : 0)})
                  </button>
                  <button
                    onClick={() => setQueueFilter('ON_HOLD')}
                    className={`rounded-[6px] px-2.5 py-1.5 font-medium ${queueFilter === 'ON_HOLD' ? 'bg-[var(--color-pure-white)] text-[var(--color-charcoal)] shadow-sm' : 'text-[var(--color-graphite)]'
                      }`}
                  >
                    On Hold ({onHold.length})
                  </button>
                  <button
                    onClick={() => setQueueFilter('DONE')}
                    className={`rounded-[6px] px-2.5 py-1.5 font-medium ${queueFilter === 'DONE' ? 'bg-[var(--color-pure-white)] text-[var(--color-charcoal)] shadow-sm' : 'text-[var(--color-graphite)]'
                      }`}
                  >
                    Done ({doneTokens.length})
                  </button>
                </div>
              </div>
            </div>

            {isLoading && !data ? (
              <TableRowsSkeleton rows={4} cols={4} />
            ) : visibleTokens.length === 0 && (queueFilter !== 'ACTIVE' || activePendingJobs.length === 0) ? (
              <EmptyState
                icon={Users}
                illustration="reception"
                title={
                  queueFilter === 'ACTIVE'
                    ? 'Queue is clear'
                    : queueFilter === 'ON_HOLD'
                      ? 'No patients on hold'
                      : 'No completed tokens yet'
                }
                description={
                  queueFilter === 'ON_HOLD'
                    ? 'Patients who have not arrived yet will appear here so you can call them once they arrive.'
                    : canCreateQueue
                      ? 'Enter phone and name above to issue a walk-in token in 1 click.'
                      : 'Waiting tokens issued by reception or online booking will appear here.'
                }
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Token</TableHead>
                    <TableHead>Patient</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="hidden sm:table-cell">Invoice</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleTokens.map((t) => {
                    const waText = encodeURIComponent(
                      `Thank you for booking appointment in ${data?.clinic?.name}
Name: ${t.patient.name}
Token: #${padToken(t.tokenNumber)}
Link: ${(process.env.NEXT_PUBLIC_APP_URL || (typeof window !== 'undefined' ? window.location.origin : '')).replace(/\/+$/, '')}/track/${data?.clinic?.slug}?token=${t.tokenNumber}&shift=${shift}`
                    );
                    const waHref = `https://wa.me/${data?.clinic?.countryCode ?? '91'}${t.patient.phone}?text=${waText}`;
                    return (
                      <TableRow key={t.id}>
                        <TableCell className="font-mono font-semibold tabular-nums">
                          #{padToken(t.tokenNumber)}
                        </TableCell>
                        <TableCell>
                          <div className="font-medium">{t.patient.name}</div>
                          <div className="text-[11px] text-[#707070]">
                            {t.patient.phone} · {t.source === 'QR' ? 'Online' : 'Desk'}
                          </div>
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
                          {(t.status === 'WAITING' || t.status === 'SERVING') && !waSent[t.id] && (
                            <div className="mt-1"><Badge variant="marigold">WhatsApp not sent</Badge></div>
                          )}
                        </TableCell>
                        <TableCell className="hidden sm:table-cell">
                          {t.invoice ? (
                            <a
                              href={`/api/billing/${t.invoice.id}/pdf`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[12px] font-medium text-[#0075de] hover:underline"
                            >
                              <FileText className="h-3.5 w-3.5" />
                              ₹{t.invoice.total} ({t.invoice.paymentMethod ?? t.invoice.status})
                            </a>
                          ) : (
                            <span className="text-[12px] text-[#707070]">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right space-x-1">
                          {canManageActiveDoc && t.status === 'WAITING' && (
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
                          {canManageActiveDoc && t.status === 'SKIPPED' && (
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
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noreferrer"
                            title="WhatsApp"
                            onClick={() => markWaSent(t.id)}
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#16a34a] px-4 text-[14px] font-semibold text-white"
                          >
                            <MessageCircle className="h-4 w-4" /> WhatsApp
                          </a>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {queueFilter === 'ACTIVE' &&
                    activePendingJobs.map((job) => (
                      <TableRow key={job.id} className="bg-[#0075de]/[0.03] opacity-80">
                        <TableCell className="font-mono text-[12px] text-[#0075de]">
                          <span className="inline-flex items-center gap-1">
                            <Loader2 className="h-3 w-3 animate-spin" />
                            Queueing
                          </span>
                        </TableCell>
                        <TableCell>
                          <div className="font-medium">{job.payload.patientName}</div>
                          <div className="text-[11px] text-[#707070]">
                            {job.payload.patientPhone} · Desk
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="neutral">SYNCING</Badge>
                        </TableCell>
                        <TableCell>
                          <span className="text-[12px] text-[#707070]">{job.payload.paymentMethod}</span>
                        </TableCell>
                        <TableCell className="text-right text-[11px] text-[#707070]">Issuing…</TableCell>
                      </TableRow>
                    ))}
                </TableBody>
              </Table>
            )}
          </Card>
        </div>
      </div>

      <Dialog open={timingsOpen} onOpenChange={setTimingsOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Hospital OPD Shift Timings</DialogTitle>
            <DialogDescription>
              Adjust Morning &amp; Evening shift hours shown to patients on the online booking page.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {(['Morning', 'Evening'] as const).map((s) => (
              <div key={s} className="rounded-lg border p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[14px]">{s} Shift</span>
                  <label className="flex items-center gap-2 text-[12px]">
                    <input
                      type="checkbox"
                      checked={shiftDraft[s].enabled}
                      onChange={(e) =>
                        setShiftDraft((prev) => ({
                          ...prev,
                          [s]: { ...prev[s], enabled: e.target.checked },
                        }))
                      }
                    />
                    Active ({waiting.length + (serving ? 1 : 0)})
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-[#615d59] block mb-1">Start</label>
                    <Input
                      type="time"
                      value={shiftDraft[s].start}
                      onChange={(e) =>
                        setShiftDraft((prev) => ({
                          ...prev,
                          [s]: { ...prev[s], start: e.target.value },
                        }))
                      }
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-[#615d59] block mb-1">End</label>
                    <Input
                      type="time"
                      value={shiftDraft[s].end}
                      onChange={(e) =>
                        setShiftDraft((prev) => ({
                          ...prev,
                          [s]: { ...prev[s], end: e.target.value },
                        }))
                      }
                    />
                  </div>
                </div>
              </div>
            ))}
            <div className="flex justify-end gap-2">
              <Button variant="subtle" onClick={() => setTimingsOpen(false)}>
                Cancel
              </Button>
              <Button onClick={() => timingsMutation.mutate()} disabled={timingsMutation.isPending}>
                Save Shift Timings
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
