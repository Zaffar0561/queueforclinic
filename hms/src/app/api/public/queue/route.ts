import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { computeAvgMins, isClinicPaused, isCloudApiEnabled, isPaymentEnabled, isValidPaymentRef, isValidPhone10, todayKey } from '@/lib/domain';
import { emitClinicEvent } from '@/lib/events';
import { apiError } from '@/lib/http';
import { allocateTokenTx } from '@/lib/queue';
import { checkSharedRateLimit, getClientIp } from '@/lib/rate-limit';
import { generateInvoicePdfById } from '@/lib/invoice-service';
import {
  buildBookingWhatsAppPayload,
  dispatchWhatsAppBookingConfirmation,
  isWhatsAppCloudConfigured,
  resolvePublicBaseUrl,
} from '@/lib/whatsapp';

const publicBookSchema = z.object({
  slug: z.string().min(1),
  // Accepted for older clients and ignored: the server picks the clinic's single doctor.
  doctorId: z.string().min(1).optional(),
  patientName: z.string().trim().min(2, 'Enter patient full name').max(80),
  patientPhone: z.string().refine(isValidPhone10, 'Enter a valid Indian mobile number (10 digits starting 6, 7, 8 or 9)'),
  preferredLang: z.string().optional(),
  shift: z.enum(['Morning', 'Evening']).optional(),
  paymentMethod: z.enum(['UPI', 'CARD']).default('UPI'),
  paymentRef: z.string().trim().max(80).optional().default(''),
});

export async function GET(req: NextRequest) {
  try {
    const slug = req.nextUrl.searchParams.get('slug') || '';
    const shiftParam = req.nextUrl.searchParams.get('shift') || 'Morning';
    const shift = shiftParam === 'Evening' ? 'Evening' : 'Morning';

    const clinic = await db.clinic.findUnique({
      where: { slug },
      select: {
        id: true,
        slug: true,
        name: true,
        tagline: true,
        address: true,
        logoUrl: true,
        brandColor: true,
        phone: true,
        upiId: true,
        opdHours: true,
        shiftTimings: true,
        timezone: true,
        status: true,
        renewsAt: true,
        graceDays: true,
        opdBookingOpen: true,
        plan: true,
        paymentGatewayEnabled: true,
        whatsappCloudApiEnabled: true,
      },
    });
    if (!clinic || isClinicPaused(clinic)) {
      return NextResponse.json({ error: 'Clinic queue unavailable' }, { status: 404 });
    }

    const rawDt = req.nextUrl.searchParams.get('dt') || '';
    const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(rawDt) ? rawDt : todayKey(clinic.timezone);

    // One clinic runs one doctor. That is the product, not a fallback: there is no
    // doctor picker on the tracking page or in the booking link, so the clinic's
    // single active doctor is the queue the patient is looking at. A clinic with no
    // active doctor simply has an empty queue until the clinic adds one.
    const doctors = await db.doctor.findMany({
      where: { clinicId: clinic.id, isActive: true },
      select: { id: true, name: true, specialty: true, consultationFee: true, defaultMins: true, doctorState: true, shifts: true },
      orderBy: { createdAt: 'asc' },
    });
    const activeDoctor = doctors[0] ?? null;
    const tokens = activeDoctor
      ? await db.queueToken.findMany({
          where: { clinicId: clinic.id, doctorId: activeDoctor.id, dateKey, shift },
          orderBy: { tokenNumber: 'asc' },
          select: { tokenNumber: true, status: true, calledAt: true, doneAt: true },
        })
      : [];

    const serving = tokens.find((t) => t.status === 'SERVING');
    const waitingCount = tokens.filter((t) => t.status === 'WAITING').length;
    const seenToday = tokens.filter((t) => t.status === 'DONE').length;
    const avgWaitMin = computeAvgMins(tokens, activeDoctor?.defaultMins ?? 10);

    return NextResponse.json({
      clinic: {
        slug: clinic.slug,
        name: clinic.name,
        tagline: clinic.tagline,
        address: clinic.address,
        logoUrl: clinic.logoUrl,
        brandColor: clinic.brandColor,
        phone: clinic.phone,
        upiId: clinic.upiId,
        opdHours: clinic.opdHours,
        shiftTimings: clinic.shiftTimings,
        opdBookingOpen: clinic.opdBookingOpen,
        plan: clinic.plan,
        paymentEnabled: isPaymentEnabled(clinic),
        messagingMode: isCloudApiEnabled(clinic) ? 'CLOUD_API' : 'WA_ME',
      },
      doctors,
      activeDoctor,
      dateKey,
      shift,
      servingToken: serving?.tokenNumber ?? null,
      waitingCount,
      seenToday,
      avgWaitMin,
      paymentTestMode: process.env.PAYMENT_TEST_MODE === 'true',
      tokens: tokens.map((t) => ({ t: t.tokenNumber, s: t.status })),
    });
  } catch (err) {
    return apiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req.headers);
    const rl = await checkSharedRateLimit(`pub-book:${ip}`, 5, 60_000);
    if (!rl.ok) {
      return NextResponse.json(
        { error: 'Too many booking attempts. Please wait a moment and try again.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
      );
    }

    const parsed = publicBookSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
    }
    const clinic = await db.clinic.findUnique({
      where: { slug: parsed.data.slug },
      select: { id: true, plan: true, paymentGatewayEnabled: true, whatsappCloudApiEnabled: true },
    });
    if (!clinic) {
      return NextResponse.json({ error: 'Clinic not found' }, { status: 404 });
    }
    const paymentEnabled = isPaymentEnabled(clinic);
    if (paymentEnabled && !isValidPaymentRef(parsed.data.paymentMethod, parsed.data.paymentRef)) {
      return NextResponse.json(
        {
          error:
            parsed.data.paymentMethod === 'UPI'
              ? 'Enter a valid 12-digit UPI UTR or transaction reference after completing payment.'
              : 'Enter a valid card approval / last-4 reference (4-16 characters).',
        },
        { status: 400 }
      );
    }

    const phoneRl = await checkSharedRateLimit(
      `pub-book-phone:${clinic.id}:${parsed.data.patientPhone.replace(/\D/g, '').slice(-10)}`,
      3,
      60 * 60_000
    );
    if (!phoneRl.ok) {
      return NextResponse.json(
        { error: 'Too many bookings for this mobile number. Please wait or call the clinic.' },
        { status: 429, headers: { 'Retry-After': String(phoneRl.retryAfterSec) } }
      );
    }

    const paymentRef = parsed.data.paymentRef.trim();

    // One clinic, one doctor: the server decides which doctor the token belongs to
    // instead of trusting a doctorId from the browser.
    const doctor = await db.doctor.findFirst({
      where: { clinicId: clinic.id, isActive: true },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!doctor) {
      return NextResponse.json({ error: 'This clinic has no active doctor right now. Please call the clinic.' }, { status: 409 });
    }

    const result = await allocateTokenTx({
      clinicId: clinic.id,
      doctorId: doctor.id,
      patientName: parsed.data.patientName,
      patientPhone: parsed.data.patientPhone,
      preferredLang: parsed.data.preferredLang ?? 'en',
      shift: parsed.data.shift ?? 'Morning',
      source: 'QR',
      createInvoice: true,
      paymentMethod: paymentEnabled ? parsed.data.paymentMethod : 'CASH',
      // Self-attested UTR is recorded as UNPAID until verified by gateway webhook or reception
      paymentStatus: 'UNPAID',
      paymentRef: paymentEnabled ? paymentRef : '',
    });

    emitClinicEvent(clinic.id, 'queue_updated');

    const waInput = {
      clinicName: result.clinic.name,
      clinicSlug: result.clinic.slug,
      countryCode: result.clinic.countryCode,
      patientName: result.token.patient.name,
      patientPhone: result.token.patient.phone,
      doctorName: result.token.doctor.name,
      tokenNumber: result.token.tokenNumber,
      shift: result.token.shift,
      dateKey: result.dateKey,
      invoiceId: result.invoice?.id,
      invoiceNo: result.invoice?.invoiceNo,
      amountPaid: result.invoice?.total,
      paymentMethod: paymentEnabled ? result.invoice?.paymentMethod ?? 'UPI' : 'PAY_AT_CLINIC',
      baseUrl: resolvePublicBaseUrl(req.nextUrl.origin),
      includeInvoice: paymentEnabled,
    };

    const whatsapp = buildBookingWhatsAppPayload(waInput);
    const hasAutoBridge = isCloudApiEnabled(clinic) && isWhatsAppCloudConfigured();
    if (hasAutoBridge) {
      void (async () => {
        try {
          let invoicePdfBase64: string | null = null;
          if (result.invoice?.id) {
            const pdf = await generateInvoicePdfById(result.invoice.id, clinic.id).catch(() => null);
            if (pdf) invoicePdfBase64 = pdf.buffer.toString('base64');
          }
          await dispatchWhatsAppBookingConfirmation({ ...waInput, invoicePdfBase64 });
        } catch (err) {
          console.error('[async-public-whatsapp]', err);
        }
      })();
    }

    return NextResponse.json(
      {
        tokenNumber: result.token.tokenNumber,
        dateKey: result.dateKey,
        shift: result.token.shift,
        doctorName: result.token.doctor.name,
        invoiceId: result.invoice?.id ?? null,
        invoiceNo: result.invoice?.invoiceNo ?? null,
        amountPaid: paymentEnabled ? result.invoice?.total ?? 0 : 0,
        feeDue: paymentEnabled ? 0 : result.invoice?.total ?? 0,
        paymentEnabled,
        paymentMethod: result.invoice?.paymentMethod ?? parsed.data.paymentMethod,
        paymentRef: paymentEnabled ? paymentRef : '',
        trackUrl: whatsapp.trackUrl,
        invoiceUrl: whatsapp.invoiceUrl,
        whatsappUrl: whatsapp.whatsappUrl,
        autoSent: hasAutoBridge,
      },
      { status: 201 }
    );
  } catch (err) {
    return apiError(err);
  }
}
