import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { isClinicPaused, isPaymentEnabled, isValidPhone10 } from '@/lib/domain';
import { apiError } from '@/lib/http';
import { getSettledBookingByTokenId } from '@/lib/payment-intent';
import { checkSharedRateLimit, getClientIp } from '@/lib/rate-limit';
import { resolvePublicBaseUrl } from '@/lib/whatsapp';

const createIntentSchema = z.object({
  idempotencyKey: z.string().min(8).max(80),
  slug: z.string().min(1),
  doctorId: z.string().min(1),
  patientName: z.string().trim().min(2).max(80),
  patientPhone: z.string().refine(isValidPhone10, 'Enter a valid Indian mobile number (10 digits starting 6, 7, 8 or 9)'),
  shift: z.enum(['Morning', 'Evening']).default('Morning'),
  paymentMethod: z.enum(['UPI', 'CARD']).default('UPI'),
});


// Unauthenticated status polling returns the minimum: no UTR/providerRef,
// invoice id, payment ref, or WhatsApp link (contains patient phone/name).
function minimalBooking(booking: Awaited<ReturnType<typeof getSettledBookingByTokenId>>) {
  if (!booking) return null;
  return {
    tokenNumber: booking.tokenNumber,
    dateKey: booking.dateKey,
    shift: booking.shift,
    doctorName: booking.doctorName,
    trackUrl: booking.trackUrl,
    paymentEnabled: true,
    autoSent: booking.autoSent,
    invoiceId: null,
    invoiceNo: null,
    amountPaid: 0,
    paymentMethod: '',
    paymentRef: '',
    invoiceUrl: null,
    whatsappUrl: '',
  };
}

export async function GET(req: NextRequest) {
  try {
    const ip = getClientIp(req.headers);
    const rl = await checkSharedRateLimit(`pay-intent-get:${ip}`, 60, 60_000);
    if (!rl.ok) {
      return NextResponse.json(
        { error: 'Too many status requests. Please wait a moment.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
      );
    }

    const id = req.nextUrl.searchParams.get('id') || '';
    if (!id) {
      return NextResponse.json({ error: 'Payment intent id is required' }, { status: 400 });
    }

    const intent = await db.paymentIntent.findUnique({ where: { id } });
    if (!intent) {
      return NextResponse.json({ error: 'Payment session not found' }, { status: 404 });
    }

    const booking =
      intent.status === 'CONFIRMED' && intent.queueTokenId
        ? minimalBooking(
            await getSettledBookingByTokenId(
              intent.queueTokenId,
              resolvePublicBaseUrl(req.nextUrl.origin)
            )
          )
        : null;

    return NextResponse.json({
      intent: { id: intent.id, status: intent.status, expiresAt: intent.expiresAt },
      booking,
    });
  } catch (err) {
    return apiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req.headers);
    const rl = await checkSharedRateLimit(`pay-intent:${ip}`, 20, 60_000);
    if (!rl.ok) {
      return NextResponse.json(
        { error: 'Too many checkout requests. Please wait a moment.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
      );
    }

    const parsed = createIntentSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
    }

    const d = parsed.data;

    const clinic = await db.clinic.findUnique({
      where: { slug: d.slug },
      select: { id: true, name: true, status: true, renewsAt: true, graceDays: true, opdBookingOpen: true, upiId: true, plan: true, paymentGatewayEnabled: true },
    });
    if (!clinic || isClinicPaused(clinic)) {
      return NextResponse.json({ error: 'Clinic queue unavailable' }, { status: 404 });
    }
    if (!isPaymentEnabled(clinic)) {
      return NextResponse.json({ error: 'Online payment is not enabled for this clinic. Please get your token and pay at the clinic.' }, { status: 403 });
    }
    if (!clinic.opdBookingOpen) {
      return NextResponse.json(
        { error: 'OPD booking has not started yet. Please check back when the clinic opens OPD.' },
        { status: 403 }
      );
    }

    // Scoped idempotency check: only return existing intent if clinicId & patientPhone match
    const existing = await db.paymentIntent.findUnique({
      where: { idempotencyKey: d.idempotencyKey },
    });
    if (existing) {
      if (existing.clinicId !== clinic.id || existing.patientPhone !== d.patientPhone) {
        return NextResponse.json({ error: 'Idempotency key conflict. Please retry checkout.' }, { status: 409 });
      }
      const booking =
        existing.status === 'CONFIRMED' && existing.queueTokenId
          ? minimalBooking(
              await getSettledBookingByTokenId(existing.queueTokenId, resolvePublicBaseUrl(req.nextUrl.origin))
            )
          : null;
      return NextResponse.json(
        {
          intent: {
            id: existing.id,
            status: existing.status,
            providerRef: existing.providerRef,
            amount: existing.amount,
            paymentMethod: existing.paymentMethod,
            expiresAt: existing.expiresAt,
          },
          booking,
        },
        { status: 200 }
      );
    }

    const phoneRl = await checkSharedRateLimit(
      `pay-intent-phone:${clinic.id}:${d.patientPhone.replace(/\D/g, '').slice(-10)}`,
      3,
      60 * 60_000
    );
    if (!phoneRl.ok) {
      return NextResponse.json(
        { error: 'Too many checkout attempts for this mobile number. Please wait or call the clinic.' },
        { status: 429, headers: { 'Retry-After': String(phoneRl.retryAfterSec) } }
      );
    }

    const doctor = await db.doctor.findFirst({
      where: { id: d.doctorId, clinicId: clinic.id, isActive: true },
      select: { id: true, consultationFee: true },
    });
    if (!doctor) {
      return NextResponse.json({ error: 'Doctor not found' }, { status: 404 });
    }

    const providerRef = `QF${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const intent = await db.paymentIntent.create({
      data: {
        idempotencyKey: d.idempotencyKey,
        clinicId: clinic.id,
        doctorId: doctor.id,
        patientName: d.patientName,
        patientPhone: d.patientPhone,
        shift: d.shift,
        amount: Math.max(0, doctor.consultationFee || 500),
        paymentMethod: d.paymentMethod,
        status: 'PENDING',
        providerRef,
        expiresAt: new Date(Date.now() + 15 * 60_000),
      },
    });

    return NextResponse.json(
      {
        intent: {
          id: intent.id,
          status: intent.status,
          providerRef: intent.providerRef,
          amount: intent.amount,
          paymentMethod: intent.paymentMethod,
          expiresAt: intent.expiresAt,
        },
        booking: null,
      },
      { status: 201 }
    );
  } catch (err) {
    return apiError(err);
  }
}
