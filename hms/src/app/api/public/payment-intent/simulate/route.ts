import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { POST as paymentWebhookPost } from '@/app/api/webhooks/payment/route';
import { db } from '@/lib/db';
import { apiError } from '@/lib/http';
import { checkSharedRateLimit, getClientIp } from '@/lib/rate-limit';

const simulateSchema = z.object({
  intentId: z.string().min(1).max(80),
  gateway: z.enum(['razorpay', 'upi_bridge']).default('razorpay'),
});

export async function POST(req: NextRequest) {
  try {
    // Test payments exist only for local/preview testing. The production deployment
    // refuses this route whatever PAYMENT_TEST_MODE happens to be set to.
    const isProductionDeployment = process.env.VERCEL_ENV === 'production';
    if (process.env.PAYMENT_TEST_MODE !== 'true' || isProductionDeployment) {
      return NextResponse.json({ error: 'Payment test mode is disabled.' }, { status: 404 });
    }

    const ip = getClientIp(req.headers);
    const rl = await checkSharedRateLimit(`pay-sim:${ip}`, 15, 60_000);
    if (!rl.ok) {
      return NextResponse.json(
        { error: 'Too many test payment attempts. Please wait a moment.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
      );
    }

    const parsed = simulateSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: 'Valid payment intentId is required.' }, { status: 400 });
    }

    const { intentId, gateway } = parsed.data;
    const intent = await db.paymentIntent.findUnique({ where: { id: intentId } });
    if (!intent) {
      return NextResponse.json({ error: 'Payment session not found.' }, { status: 404 });
    }

    const fakeUtr = `9${String(Date.now()).slice(-11)}`;
    const eventId = `evt_test_${intent.id}_${crypto.randomBytes(4).toString('hex')}`;
    const webhookUrl = new URL('/api/webhooks/payment', req.nextUrl.origin);

    if (gateway === 'razorpay' && process.env.RAZORPAY_WEBHOOK_SECRET) {
      const rawBody = JSON.stringify({
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: `pay_test_${crypto.randomBytes(5).toString('hex')}`,
              status: 'captured',
              amount: intent.amount * 100,
              currency: 'INR',
              notes: { providerRef: intent.providerRef },
              acquirer_data: { rrn: fakeUtr },
            },
          },
        },
      });
      const sig = crypto
        .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
        .update(rawBody)
        .digest('hex');

      const webhookReq = new NextRequest(webhookUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-razorpay-signature': sig,
          'x-razorpay-event-id': eventId,
        },
        body: rawBody,
      });
      return paymentWebhookPost(webhookReq);
    }

    if (!process.env.PAYMENT_WEBHOOK_SECRET) {
      return NextResponse.json(
        { error: 'Configure RAZORPAY_WEBHOOK_SECRET or PAYMENT_WEBHOOK_SECRET in .env for webhook testing.' },
        { status: 500 }
      );
    }

    const rawBody = JSON.stringify({
      eventId,
      providerRef: intent.providerRef,
      utr: fakeUtr,
      amount: intent.amount,
    });
    const webhookReq = new NextRequest(webhookUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-payment-secret': process.env.PAYMENT_WEBHOOK_SECRET,
        'x-webhook-event-id': eventId,
      },
      body: rawBody,
    });
    return paymentWebhookPost(webhookReq);
  } catch (err) {
    return apiError(err);
  }
}
