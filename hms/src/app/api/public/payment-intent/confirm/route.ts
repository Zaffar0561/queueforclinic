import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isValidPaymentRef } from '@/lib/domain';
import { apiError } from '@/lib/http';
import { settlePaymentIntentIdempotent } from '@/lib/payment-intent';
import { checkSharedRateLimit, getClientIp } from '@/lib/rate-limit';
import { resolvePublicBaseUrl } from '@/lib/whatsapp';

const confirmSchema = z.object({
  intentId: z.string().min(1).max(80),
  paymentMethod: z.enum(['UPI', 'CARD']),
  paymentRef: z.string().trim().min(4).max(80),
});

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req.headers);
    const ipRl = await checkSharedRateLimit(`pay-confirm:ip:${ip}`, 15, 60_000);
    if (!ipRl.ok) {
      return NextResponse.json(
        { error: 'Too many confirmation attempts. Please wait a moment.' },
        { status: 429, headers: { 'Retry-After': String(ipRl.retryAfterSec) } }
      );
    }

    const parsed = confirmSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: 'Valid payment reference / UTR is required.' }, { status: 400 });
    }

    const { intentId, paymentMethod, paymentRef } = parsed.data;
    const intentRl = await checkSharedRateLimit(`pay-confirm:intent:${intentId}`, 5, 60_000);
    if (!intentRl.ok) {
      return NextResponse.json(
        { error: 'Too many confirmation attempts for this payment session.' },
        { status: 429, headers: { 'Retry-After': String(intentRl.retryAfterSec) } }
      );
    }

    if (!isValidPaymentRef(paymentMethod, paymentRef)) {
      return NextResponse.json(
        {
          error:
            paymentMethod === 'UPI'
              ? 'Enter a valid 12-digit UPI UTR or transaction reference.'
              : 'Enter a valid Card approval / last-4 reference (4-16 characters).',
        },
        { status: 400 }
      );
    }

    // Manual user-supplied UTR is recorded as UNPAID until reception verifies the UTR
    const result = await settlePaymentIntentIdempotent({
      intentId,
      utr: paymentRef,
      baseUrl: resolvePublicBaseUrl(req.nextUrl.origin),
      verifiedByGateway: false,
    });

    if (result.alreadySettled) {
      // Prevent leaking invoice URL, WhatsApp link, or payment ref via replay of an intentId
      return NextResponse.json(
        {
          tokenNumber: result.booking.tokenNumber,
          dateKey: result.booking.dateKey,
          shift: result.booking.shift,
          doctorName: result.booking.doctorName,
          trackUrl: result.booking.trackUrl,
          paymentEnabled: true,
          autoSent: result.booking.autoSent,
          invoiceId: null,
          invoiceNo: null,
          amountPaid: 0,
          paymentMethod: '',
          paymentRef: '',
          invoiceUrl: null,
          whatsappUrl: '',
        },
        { status: 200 }
      );
    }

    return NextResponse.json(result.booking, { status: 201 });
  } catch (err) {
    return apiError(err);
  }
}
