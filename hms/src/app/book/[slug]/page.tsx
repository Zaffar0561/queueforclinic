'use client';

import { use, useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import QRCode from 'qrcode';
import { toast } from 'sonner';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  FileText,
  MapPin,
  MessageCircle,
  ShieldCheck,
  Smartphone,
  Ticket,
} from 'lucide-react';
import { AnimatedIcon, AnimatedIconSwap } from '@/components/ui/animated-icon';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ClinicMascot } from '@/components/ui/clinic-mascot';
import { Input } from '@/components/ui/input';
import { NumberOdometer } from '@/components/ui/number-odometer';
import { Skeleton } from '@/components/ui/skeleton';
import { isValidPaymentRef, isValidPhone10, padToken, sanitizeDigits } from '@/lib/domain';
import { useQueueStream } from '@/lib/use-queue-stream';

interface PublicQueue {
  clinic: {
    slug: string;
    name: string;
    tagline?: string;
    address?: string;
    logoUrl?: string;
    brandColor?: string;
    phone: string;
    upiId?: string;
    opdHours: string;
    opdBookingOpen?: boolean;
    plan?: string;
    paymentEnabled?: boolean;
  };
  doctors: Array<{
    id: string;
    name: string;
    specialty: string;
    consultationFee: number;
    doctorState: string;
  }>;
  activeDoctor: {
    id: string;
    name: string;
    specialty: string;
    consultationFee: number;
    doctorState: string;
  } | null;
  dateKey: string;
  shift: string;
  servingToken: number | null;
  waitingCount: number;
  seenToday: number;
  avgWaitMin: number;
  paymentTestMode?: boolean;
}

interface BookingResult {
  tokenNumber: number;
  dateKey: string;
  shift: string;
  doctorName: string;
  invoiceId: string | null;
  invoiceNo: string | null;
  amountPaid: number;
  feeDue?: number;
  paymentEnabled?: boolean;
  paymentMethod: string;
  paymentRef: string;
  trackUrl: string;
  invoiceUrl: string | null;
  whatsappUrl: string;
  autoSent: boolean;
}

export default function PublicBookPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const [doctorId, setDoctorId] = useState('');
  const [shift, setShift] = useState<'Morning' | 'Evening'>('Morning');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'UPI' | 'CARD'>('UPI');
  const [step, setStep] = useState<'details' | 'payment'>('details');
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `idem-${Date.now()}`
  );
  const [intent, setIntent] = useState<{ id: string; providerRef: string; status: string } | null>(null);
  const [paymentRef, setPaymentRef] = useState('');
  const [upiQrDataUrl, setUpiQrDataUrl] = useState('');
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [booked, setBooked] = useState<BookingResult | null>(null);
  const [formError, setFormError] = useState('');

  useQueueStream({ slug, queryKeys: [['public-book-queue'], ['payment-intent-status']] });

  useEffect(() => {
    try {
      const savedName = localStorage.getItem('opd_patient_name');
      const savedPhone = localStorage.getItem('opd_patient_phone');
      if (savedName) setName(savedName);
      if (savedPhone) setPhone(sanitizeDigits(savedPhone, 10));
    } catch {
      // ignore storage errors
    }
  }, []);

  const { data, isLoading, isError } = useQuery<PublicQueue>({
    queryKey: ['public-queue', slug, doctorId, shift],
    queryFn: async () => {
      const sp = new URLSearchParams({ slug, shift });
      if (doctorId) sp.set('doctorId', doctorId);
      const res = await fetch(`/api/public/queue?${sp.toString()}`);
      if (!res.ok) throw new Error('Unavailable');
      return res.json();
    },
    retry: false,
    refetchInterval: (query) => (query.state.error ? false : 2000),
    refetchIntervalInBackground: false,
  });

  const brandColor = data?.clinic?.brandColor || '#0075de';
  const fee = data?.activeDoctor?.consultationFee ?? 500;
  const docState = data?.activeDoctor?.doctorState || 'in';
  const clinicUpiId = data?.clinic?.upiId?.trim() || '';
  const paymentEnabled = data?.clinic?.paymentEnabled ?? false;
  const txNote = intent?.providerRef || `OPD Fee - ${name.trim() || 'Patient'}`;
  const upiUri = clinicUpiId
    ? `upi://pay?pa=${encodeURIComponent(clinicUpiId)}&pn=${encodeURIComponent(
        data?.clinic?.name || 'Clinic OPD'
      )}&am=${fee}&cu=INR&tr=${encodeURIComponent(intent?.providerRef || '')}&tn=${encodeURIComponent(txNote)}`
    : '';

  // Automatic payment confirmation listener (SSE-triggered + 2.5s poll fallback)
  const { data: intentPoll } = useQuery<{
    intent: { id: string; status: string };
    booking: BookingResult | null;
  }>({
    queryKey: ['payment-intent-status', intent?.id],
    enabled: step === 'payment' && Boolean(intent?.id) && !booked,
    queryFn: async () => {
      const res = await fetch(`/api/public/payment-intent?id=${encodeURIComponent(intent!.id)}`);
      if (!res.ok) throw new Error('Unable to check payment status');
      return res.json();
    },
    refetchInterval: 1500,
  });

  useEffect(() => {
    if (intentPoll?.intent.status === 'CONFIRMED' && intentPoll.booking && !booked) {
      try {
        localStorage.setItem('opd_patient_name', name.trim());
        localStorage.setItem('opd_patient_phone', sanitizeDigits(phone, 10));
      } catch {
        // ignore storage errors
      }
      setBooked(intentPoll.booking);
      toast.success(`Payment confirmed automatically! Token #${padToken(intentPoll.booking.tokenNumber)} booked.`);
    }
  }, [intentPoll, booked, name, phone]);

  useEffect(() => {
    if (step !== 'payment' || paymentMethod !== 'UPI' || !upiUri) {
      setUpiQrDataUrl('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(upiUri, { width: 220, margin: 1 })
      .then((url) => {
        if (!cancelled) setUpiQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setUpiQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [step, paymentMethod, upiUri]);

  const createIntentMutation = useMutation({
    mutationFn: async () => {
      setFormError('');
      const cleanPhone = sanitizeDigits(phone, 10);
      if (name.trim().length < 2) {
        throw new Error('Please enter your full name (at least 2 characters).');
      }
      if (!isValidPhone10(cleanPhone)) {
        throw new Error('Please enter a valid Indian mobile number (10 digits starting 6, 7, 8 or 9).');
      }
      const res = await fetch('/api/public/payment-intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey,
          slug,
          doctorId: doctorId || data?.activeDoctor?.id,
          patientName: name.trim(),
          patientPhone: cleanPhone,
          shift,
          paymentMethod,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(typeof err?.error === 'string' ? err.error : 'Unable to start payment session');
      }
      return res.json() as Promise<{
        intent: { id: string; providerRef: string; status: string };
        booking: BookingResult | null;
      }>;
    },
    onSuccess: (res) => {
      if (res.intent.status === 'CONFIRMED' && res.booking) {
        setBooked(res.booking);
        toast.success(`Token #${padToken(res.booking.tokenNumber)} already confirmed.`);
        return;
      }
      setIntent(res.intent);
      setStep('payment');
    },
    onError: (err: Error) => {
      const msg = /load failed|failed to fetch/i.test(err.message)
        ? 'Connection slow. Please tap again.'
        : err.message;
      setFormError(msg);
      toast.error(msg);
    },
  });

  const bookMutation = useMutation({
    mutationFn: async () => {
      setFormError('');
      if (!intent?.id) {
        throw new Error('Payment session expired. Please go back and try again.');
      }
      if (!isValidPaymentRef(paymentMethod, paymentRef)) {
        throw new Error(
          paymentMethod === 'UPI'
            ? 'Please complete UPI payment first and enter your 12-digit UTR / Transaction ID.'
            : 'Please enter a valid Card approval / last-4 reference (4-16 characters).'
        );
      }

      const res = await fetch('/api/public/payment-intent/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          intentId: intent.id,
          paymentMethod,
          paymentRef: paymentRef.trim(),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(typeof err?.error === 'string' ? err.error : 'Booking failed');
      }
      return res.json();
    },
    onSuccess: (res: BookingResult) => {
      try {
        localStorage.setItem('opd_patient_name', name.trim());
        localStorage.setItem('opd_patient_phone', sanitizeDigits(phone, 10));
      } catch {
        // ignore storage errors
      }
      setBooked(res);
      toast.success(`Payment verified! Token #${padToken(res.tokenNumber)} booked.`);
    },
    onError: (err: Error) => {
      setFormError(err.message);
      toast.error(err.message);
    },
  });

  // Basic/Pro: no online payment — token directly, fee paid at clinic.
  const directBookMutation = useMutation({
    mutationFn: async () => {
      setFormError('');
      const cleanPhone = sanitizeDigits(phone, 10);
      if (name.trim().length < 2) throw new Error('Please enter your full name (at least 2 characters).');
      if (!isValidPhone10(cleanPhone)) throw new Error('Please enter a valid Indian mobile number (10 digits starting 6, 7, 8 or 9).');
      let res: Response;
      try {
        res = await fetch('/api/public/queue', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            slug,
            doctorId: doctorId || data?.activeDoctor?.id,
            patientName: name.trim(),
            patientPhone: cleanPhone,
            shift,
          }),
        });
      } catch {
        throw new Error('Connection slow. Please tap Get Token again.');
      }
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(typeof err?.error === 'string' ? err.error : 'Booking failed. Please try again.');
      }
      return res.json() as Promise<BookingResult>;
    },
    onSuccess: (res) => {
      try {
        localStorage.setItem('opd_patient_name', name.trim());
        localStorage.setItem('opd_patient_phone', sanitizeDigits(phone, 10));
      } catch {
        // ignore storage errors
      }
      setBooked(res);
      toast.success(`Token #${padToken(res.tokenNumber)} booked.`);
    },
    onError: (err: Error) => {
      setFormError(err.message);
      toast.error(err.message);
    },
  });

  function handleProceedToPayment(e: React.FormEvent) {
    e.preventDefault();
    if (paymentEnabled) createIntentMutation.mutate();
    else directBookMutation.mutate();
  }

  const simulateWebhookMutation = useMutation({
    mutationFn: async (gateway: 'razorpay' | 'upi_bridge') => {
      if (!intent?.id) throw new Error('Start a payment session first.');
      setFormError('');
      const res = await fetch('/api/public/payment-intent/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ intentId: intent.id, gateway }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof body?.error === 'string' ? body.error : 'Test payment webhook failed');
      }
      return body;
    },
    onSuccess: () => {
      toast.success('Signed payment webhook simulated — confirming token…');
    },
    onError: (err: Error) => {
      setFormError(err.message);
      toast.error(err.message);
    },
  });

  if (isError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--color-paper-warmth)] px-4 py-8 text-center">
        <Card surface="white" className="max-w-md space-y-3 p-8">
          <ClinicMascot mood="search" size="md" className="mx-auto" />
          <h1 className="text-[22px] font-bold text-[var(--color-ink-black)]">Hospital Queue Not Found</h1>
          <p className="text-[14px] text-[var(--color-graphite)]">
            This clinic booking link is invalid or currently unavailable. Please check the QR link or contact the clinic desk.
          </p>
        </Card>
      </div>
    );
  }

  const refIsValid = isValidPaymentRef(paymentMethod, paymentRef);

  return (
    <div className="min-h-screen bg-[var(--color-paper-warmth)] px-4 py-8">
      <div className="mx-auto max-w-lg space-y-4">
        {/* Minimal Clinic Header */}
        <Card surface="white" className="overflow-hidden p-0">
          <div className="h-1.5 w-full" style={{ backgroundColor: brandColor }} />
          <div className="p-5 text-center space-y-1.5">
            {data?.clinic?.logoUrl ? (
              <img
                src={data.clinic.logoUrl}
                alt={data.clinic.name}
                className="mx-auto h-12 w-12 rounded-xl border border-black/[0.08] object-contain bg-white p-1"
              />
            ) : null}
            <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[var(--color-ink-black)]">
              {data?.clinic.name ?? (isLoading ? 'Loading Hospital…' : 'OPD Queue Booking')}
            </h1>
            {data?.clinic?.address ? (
              <p className="flex items-center justify-center gap-1 text-[12px] text-[var(--color-stone)]">
                <MapPin className="h-3.5 w-3.5" />
                {data.clinic.address}
              </p>
            ) : null}
            <p className="flex items-center justify-center gap-1 text-[12px] text-[var(--color-stone)]">
              <Clock className="h-3.5 w-3.5" />
              {data?.clinic.opdHours}
            </p>
          </div>
        </Card>

        {/* Live Status Strip */}
        {isLoading && !data && (
          <div className="space-y-4" role="status" aria-label="Loading hospital booking page">
            <Card surface="white" className="space-y-3 p-4">
              <div className="flex items-center justify-between">
                <Skeleton className="h-3.5 w-28 rounded-md" />
                <Skeleton className="h-5 w-24 rounded-full" />
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <Skeleton className="h-16 rounded-xl" />
                <Skeleton className="h-16 rounded-xl" />
                <Skeleton className="h-16 rounded-xl" />
              </div>
            </Card>
            <Card surface="white" className="space-y-4 p-5">
              <Skeleton className="h-5 w-40 rounded-md" />
              <Skeleton className="h-11 w-full rounded-[10px]" />
              <Skeleton className="h-11 w-full rounded-[10px]" />
              <Skeleton className="h-11 w-full rounded-[10px]" />
            </Card>
          </div>
        )}
        {data && (
          <Card surface="white" className="space-y-3 p-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-stone)]">
                Live OPD · {data?.shift ?? shift} Shift
              </span>
              <Badge variant={docState === 'in' ? 'success' : 'marigold'}>
                {docState === 'in'
                  ? 'Doctor In OPD'
                  : docState === 'break'
                  ? 'Doctor on Break'
                  : docState === 'paused'
                  ? 'Queue Paused'
                  : 'Shift Ended'}
              </Badge>
            </div>
            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="rounded-xl bg-[var(--color-paper-warmth)] p-2.5">
                <div className="text-[11px] font-medium text-[var(--color-stone)]">Ongoing</div>
                <div className="mt-0.5 text-[22px] font-bold tabular-nums" style={{ color: brandColor }}>
                  {data.servingToken ? `#${padToken(data.servingToken)}` : 'Ready'}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--color-paper-warmth)] p-2.5">
                <div className="text-[11px] font-medium text-[var(--color-stone)]">Waiting</div>
                <div className="mt-0.5 text-[22px] font-bold tabular-nums text-[var(--color-ink-black)]">
                  {data.waitingCount}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--color-paper-warmth)] p-2.5">
                <div className="text-[11px] font-medium text-[var(--color-stone)]">Est. Wait</div>
                <div className="mt-0.5 text-[22px] font-bold tabular-nums text-[var(--color-ink-black)]">
                  {data.waitingCount * data.avgWaitMin}m
                </div>
              </div>
            </div>
          </Card>
        )}

        {data && data.clinic.opdBookingOpen === false && !booked ? (
          <Card surface="white" className="space-y-4 p-8 text-center">
            <ClinicMascot mood="calm" size="md" className="mx-auto" />
            <h2 className="text-[20px] font-semibold text-[var(--color-ink-black)]">
              OPD Booking Has Not Started Yet
            </h2>
            <p className="text-[14px] leading-relaxed text-[var(--color-graphite)]">
              {data.clinic.name} has not opened online booking for this shift yet. Please check back shortly or visit the reception desk.
            </p>
          </Card>
        ) : booked ? (
          <Card surface="white" className="animate-reveal-mask overflow-hidden p-0 text-center">
            {/* Soft Celebration Band */}
            <div className="border-b border-emerald-500/15 bg-emerald-500/[0.06] px-6 py-5">
              <div className="relative mx-auto inline-block">
                <ClinicMascot mood="celebrate" size="md" />
                <span className="absolute -bottom-2 -right-2 inline-flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-emerald-600 text-white shadow-sm animate-pulse-confirm">
                  <CheckCircle2 className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                {booked.paymentEnabled ? 'Payment Verified · Token Confirmed' : 'Token Confirmed · Pay at Clinic'}
              </p>
            </div>

            <div className="space-y-5 p-6">
              <div>
                <div
                  className="text-[56px] font-bold leading-none tracking-[-0.04em] tabular-nums"
                  style={{ color: brandColor }}
                >
                  <NumberOdometer value={booked.tokenNumber} digits={3} prefix="#" />
                </div>
                <p className="mt-2 text-[14px] text-[var(--color-graphite)]">
                  {booked.doctorName} · {booked.shift} Shift · {booked.dateKey}
                </p>
                <p className="mt-1.5 text-[12px] font-medium text-emerald-700">
                  No cap, your spot is locked in — skip the waiting room chaos.
                </p>
              </div>

              {!booked.paymentEnabled && (booked.feeDue ?? 0) > 0 && (
                <p className="text-[14px] font-medium text-[var(--color-graphite)]">
                  Consultation fee ₹{booked.feeDue} — please pay at the clinic desk.
                </p>
              )}
              {booked.paymentEnabled && booked.invoiceNo && (
                <div className="grid grid-cols-3 divide-x divide-black/[0.06] rounded-[12px] border border-black/[0.08] bg-[var(--color-paper-warmth)] py-2.5 text-center">
                  <div className="px-2">
                    <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--color-stone)]">
                      Invoice
                    </div>
                    <div className="mt-0.5 truncate text-[12px] font-semibold text-[var(--color-ink-black)] tabular-nums">
                      {booked.invoiceNo}
                    </div>
                  </div>
                  <div className="px-2">
                    <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--color-stone)]">
                      Paid ({booked.paymentMethod})
                    </div>
                    <div className="mt-0.5 text-[12px] font-semibold text-emerald-700 tabular-nums">
                      ₹{booked.amountPaid}
                    </div>
                  </div>
                  <div className="px-2">
                    <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--color-stone)]">
                      Ref / UTR
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[11px] font-medium text-[var(--color-charcoal)]">
                      {booked.paymentRef}
                    </div>
                  </div>
                </div>
              )}

              <div className="grid gap-2.5 pt-1">
                <Link
                  href={booked.trackUrl.replace(/^https?:\/\/[^/]+/, '') || booked.trackUrl}
                  className={buttonVariants({ size: 'lg', className: 'w-full' })}
                  style={{ backgroundColor: brandColor }}
                >
                  <Ticket className="h-4 w-4" />
                  Track Live Queue Position
                </Link>
                <div className="grid grid-cols-2 gap-2.5">
                  {booked.paymentEnabled && booked.invoiceUrl && (
                    <a
                      href={booked.invoiceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className={buttonVariants({ variant: 'subtle', className: 'w-full' })}
                    >
                      <FileText className="h-4 w-4" />
                      Invoice PDF
                    </a>
                  )}
                  {booked.whatsappUrl && (
                  <a
                    href={booked.whatsappUrl}
                    target="_blank"
                    rel="noreferrer"
                    className={buttonVariants({
                      variant: 'subtle',
                      className: booked.paymentEnabled && booked.invoiceUrl ? 'w-full' : 'col-span-2 w-full',
                    })}
                  >
                    <MessageCircle className="h-4 w-4 text-emerald-600" />
                    {booked.autoSent ? 'WhatsApp Copy' : 'WhatsApp'}
                  </a>
                  )}
                </div>
              </div>
            </div>
          </Card>
        ) : step === 'details' ? (
          <Card surface="white" className="animate-reveal-mask space-y-4 p-5">
            {/* Zeigarnik Effect: Step 1 of 2 Progress */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[var(--color-stone)]">
                <span>{paymentEnabled ? 'Step 1 of 2 · Patient Details' : 'Patient Details'}</span>
                <span className="tabular-nums">{paymentEnabled ? '50%' : ''}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-[var(--color-paper-warmth)]">
                <div className={`h-full rounded-full bg-[var(--color-notion-blue)] transition-all duration-300 ${paymentEnabled ? 'w-1/2' : 'w-full'}`} />
              </div>
            </div>
            <div className="flex rounded-[10px] border border-black/[0.08] bg-[var(--color-paper-warmth)] p-1">
              {(['Morning', 'Evening'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setShift(s)}
                  className={`flex-1 rounded-[7px] py-1.5 text-[13px] font-medium transition cursor-pointer ${
                    shift === s ? 'bg-white text-[var(--color-ink-black)] shadow-sm' : 'text-[var(--color-graphite)]'
                  }`}
                >
                  {s} Shift
                </button>
              ))}
            </div>

            <form className="space-y-3.5" onSubmit={handleProceedToPayment} noValidate>
              {(data?.doctors.length ?? 0) > 1 && (
                <select
                  className="h-11 w-full rounded-[10px] border border-black/[0.12] bg-white px-3 text-[14px]"
                  value={doctorId || data?.activeDoctor?.id || ''}
                  onChange={(e) => setDoctorId(e.target.value)}
                >
                  {(data?.doctors ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.specialty}) · ₹{d.consultationFee}
                    </option>
                  ))}
                </select>
              )}

              <div>
                <Input
                  placeholder="Patient Full Name *"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>

              <div className="relative">
                <Input
                  type="tel"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={10}
                  placeholder="10-digit WhatsApp mobile *"
                  value={phone}
                  onChange={(e) => setPhone(sanitizeDigits(e.target.value, 10))}
                  className="pr-14 tabular-nums tracking-wider"
                  required
                />
                <span className="absolute right-3.5 top-3 text-[12px] font-medium text-[var(--color-stone)] tabular-nums">
                  {phone.length}/10
                </span>
              </div>

              <p className="text-[11.5px] leading-5 text-[var(--color-stone)]">
                By booking a token you agree that {data?.clinic?.name || 'the clinic'} may use your name and mobile
                number to send your token and queue updates, and that QueueForClinic handles these details for the
                clinic. If the patient is under 18, the person booking confirms they are the parent or guardian.{' '}
                <Link href="/privacy" className="underline">Privacy Policy</Link>
              </p>

              <div className="rounded-xl border border-black/[0.08] bg-[var(--color-paper-warmth)] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-medium text-[var(--color-graphite)]">
                    Consultation Fee ({data?.activeDoctor?.name ?? 'Doctor'})
                  </span>
                  <span className="text-[18px] font-bold tabular-nums text-[var(--color-ink-black)]">₹{fee}</span>
                </div>

                {!paymentEnabled && (
                  <p className="text-[12px] font-medium text-[var(--color-stone)]">Pay at the clinic desk. No online payment needed.</p>
                )}
                {paymentEnabled && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentMethod('UPI');
                      setPaymentRef('');
                    }}
                    className={`flex items-center justify-center gap-2 rounded-lg border py-2 text-[13px] font-medium transition cursor-pointer ${
                      paymentMethod === 'UPI'
                        ? 'border-[var(--color-notion-blue)] bg-[var(--color-sky-tint)] text-[var(--color-notion-blue)]'
                        : 'border-black/[0.1] bg-white text-[var(--color-graphite)]'
                    }`}
                  >
                    <Smartphone className="h-4 w-4" />
                    UPI QR / App
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentMethod('CARD');
                      setPaymentRef('');
                    }}
                    className={`flex items-center justify-center gap-2 rounded-lg border py-2 text-[13px] font-medium transition cursor-pointer ${
                      paymentMethod === 'CARD'
                        ? 'border-[var(--color-notion-blue)] bg-[var(--color-sky-tint)] text-[var(--color-notion-blue)]'
                        : 'border-black/[0.1] bg-white text-[var(--color-graphite)]'
                    }`}
                  >
                    <CreditCard className="h-4 w-4" />
                    Card
                  </button>
                </div>
                )}
              </div>

              {formError && (
                <p role="alert" className="rounded-[8px] bg-[#e32d14]/10 px-3 py-2 text-[13px] font-medium text-[var(--color-vermillion)]">
                  {formError}
                </p>
              )}

              <Button
                type="submit"
                size="lg"
                className="w-full min-h-[44px]"
                style={{ backgroundColor: brandColor }}
                disabled={createIntentMutation.isPending || directBookMutation.isPending || !data?.activeDoctor || docState === 'out'}
              >
                {directBookMutation.isPending
                  ? 'Getting your token…'
                  : createIntentMutation.isPending
                  ? 'Preparing Payment QR…'
                  : !data?.activeDoctor
                  ? 'Queue Unavailable'
                  : docState === 'out'
                  ? 'OPD Shift Ended'
                  : paymentEnabled
                  ? `Continue to Pay ₹${fee}`
                  : 'Get Token'}
                <AnimatedIcon icon={ArrowRight} motion="hover-nudge" className="h-4 w-4" />
              </Button>
            </form>
          </Card>
        ) : (
          /* Step 2: Payment Gate — Pay via UPI QR / UPI App or Card before Token is Issued */
          <Card surface="white" className="animate-reveal-mask space-y-4 p-5">
            {/* Zeigarnik Effect: Step 2 of 2 Progress */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[var(--color-stone)]">
                <span>Step 2 of 2 · Complete Payment</span>
                <span className="tabular-nums">100%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-[var(--color-paper-warmth)]">
                <div className="h-full w-full rounded-full bg-emerald-600 transition-all duration-300" />
              </div>
            </div>
            <div className="flex items-center justify-between border-b border-black/[0.06] pb-3">
              <button
                type="button"
                onClick={() => {
                  setStep('details');
                  setIntent(null);
                  setIdempotencyKey(
                    typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `idem-${Date.now()}`
                  );
                  setFormError('');
                }}
                className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--color-graphite)] hover:text-[var(--color-ink-black)] cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
                Edit details
              </button>
              <div className="flex items-center gap-2">
                {intent?.providerRef && (
                  <span className="rounded bg-[var(--color-paper-warmth)] px-2 py-0.5 font-mono text-[11px] text-[var(--color-stone)]">
                    Ref: {intent.providerRef}
                  </span>
                )}
                <span className="text-[14px] font-bold text-[var(--color-ink-black)] tabular-nums">
                  Pay ₹{fee}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-[12px] font-medium text-emerald-700">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse-soft" />
              Listening for automatic payment confirmation…
            </div>

            {data?.paymentTestMode && (
              <div className="rounded-2xl border border-amber-500/30 bg-amber-500/[0.07] p-3.5 text-left space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-amber-950">
                    Sandbox Payment Tester
                  </span>
                  <Badge variant="marigold">Test Mode</Badge>
                </div>
                <p className="text-[12px] text-amber-900">
                  Simulate an instant gateway webhook (marks bill PAID &amp; auto-sends WhatsApp) or prefill a sample UTR to test manual desk verification.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={simulateWebhookMutation.isPending}
                    onClick={() => simulateWebhookMutation.mutate('razorpay')}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {simulateWebhookMutation.isPending ? 'Simulating Paid…' : `Simulate Instant Paid (₹${fee})`}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="subtle"
                    onClick={() => {
                      setPaymentRef(paymentMethod === 'UPI' ? '435219876543' : 'AUTH9201');
                      toast.success('Sample reference filled — click Confirm below to test manual verification.');
                    }}
                  >
                    Fill Sample {paymentMethod === 'UPI' ? '12-Digit UTR' : 'Card Ref'}
                  </Button>
                </div>
              </div>
            )}

            {paymentMethod === 'UPI' ? (
              <div className="space-y-4 text-center">
                {clinicUpiId ? (
                  <>
                    <div className="mx-auto inline-flex flex-col items-center rounded-2xl border border-black/[0.08] bg-white p-4">
                      {upiQrDataUrl ? (
                        <img src={upiQrDataUrl} alt="Hospital UPI QR Code" className="h-44 w-44" />
                      ) : (
                        <div className="flex h-44 w-44 items-center justify-center text-[12px] text-[var(--color-stone)]">
                          Generating UPI QR…
                        </div>
                      )}
                      <span className="mt-2 text-[11px] font-medium text-[var(--color-stone)]">
                        Scan with GPay, PhonePe, Paytm or BHIM
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <a
                        href={upiUri}
                        className={buttonVariants({ size: 'sm', className: 'gap-1.5' })}
                        style={{ backgroundColor: brandColor }}
                      >
                        <Smartphone className="h-3.5 w-3.5" />
                        Pay ₹{fee} in UPI App
                        <ExternalLink className="h-3 w-3" />
                      </a>
                      <Button
                        type="button"
                        variant="subtle"
                        size="sm"
                        onClick={() => {
                          navigator.clipboard?.writeText(clinicUpiId);
                          setCopiedUpi(true);
                          toast.success('UPI ID copied');
                          setTimeout(() => setCopiedUpi(false), 1800);
                        }}
                      >
                        <AnimatedIconSwap
                          active={copiedUpi}
                          iconA={Copy}
                          iconB={Check}
                          className={copiedUpi ? 'h-3.5 w-3.5 text-emerald-600' : 'h-3.5 w-3.5'}
                        />
                        {copiedUpi ? 'Copied UPI ID' : clinicUpiId}
                      </Button>
                    </div>
                  </>
                ) : (
                  <div className="rounded-xl bg-[var(--color-paper-warmth)] p-4 text-[13px] text-[var(--color-graphite)]">
                    Hospital UPI ID is not configured yet. Please switch to Card or pay at the reception desk.
                  </div>
                )}

                <div className="space-y-1.5 text-left">
                  <label className="block text-[12px] font-medium text-[var(--color-charcoal)]">
                    Enter 12-digit UPI UTR / Transaction Reference *
                  </label>
                  <Input
                    inputMode="text"
                    placeholder="e.g. 435219876543"
                    value={paymentRef}
                    onChange={(e) => setPaymentRef(e.target.value.replace(/\s+/g, ''))}
                    className="tabular-nums"
                  />
                  <p className="text-[11px] text-[var(--color-stone)]">
                    Token is issued immediately once your payment reference is entered.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-left">
                <div className="flex items-center gap-2 rounded-xl bg-[var(--color-sky-tint)] p-3 text-[13px] text-[var(--color-notion-blue)]">
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  <span>Enter the Card Approval Code or Last 4 Digits after completing ₹{fee} payment.</span>
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-medium text-[var(--color-charcoal)]">
                    Card Approval / Last 4 Digits Ref *
                  </label>
                  <Input
                    placeholder="e.g. 4829 or AUTH9201"
                    value={paymentRef}
                    onChange={(e) => setPaymentRef(e.target.value.replace(/[^a-zA-Z0-9]/g, '').slice(0, 16))}
                    className="tabular-nums"
                  />
                </div>
              </div>
            )}

            {formError && (
              <div
                role="alert"
                className="animate-icon-pop flex items-start gap-2 rounded-[10px] border border-[#e32d14]/25 bg-[#e32d14]/10 px-3.5 py-2.5 text-left text-[13px] font-medium text-[var(--color-vermillion)]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <Button
              type="button"
              size="lg"
              className="w-full min-h-[44px]"
              style={{ backgroundColor: brandColor }}
              disabled={bookMutation.isPending || !refIsValid}
              onClick={() => bookMutation.mutate()}
            >
              <AnimatedIcon icon={Ticket} className="h-4 w-4" />
              {bookMutation.isPending ? 'Verifying & Issuing Token…' : 'Confirm Payment & Book Token'}
            </Button>
          </Card>
        )}
      </div>
    </div>
  );
}
