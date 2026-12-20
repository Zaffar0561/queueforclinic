import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { isCloudApiEnabled, isValidPhone10, normalizePhone10 } from '@/lib/domain';
import { requireTenantSession } from '@/lib/guard';
import { apiError } from '@/lib/http';
import { checkSharedRateLimit } from '@/lib/rate-limit';

const sendSchema = z.object({
  tokenId: z.string().optional(),
  phone: z.string().min(10).max(20),
  patientName: z.string().trim().min(1).max(80),
  tokenNumber: z.number().int().positive().optional(),
  trackingUrl: z.string().url().optional(),
  invoiceUrl: z.string().url().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const { clinicId } = await requireTenantSession('OPD_QUEUE', 'canCreate');
    const rl = await checkSharedRateLimit(`wa-send:${clinicId}`, 30, 60_000);
    if (!rl.ok) {
      return NextResponse.json(
        { error: 'Too many WhatsApp messages sent. Please wait a moment.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
      );
    }

    const parsed = sendSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid WhatsApp message request.' }, { status: 400 });
    }

    const { tokenId, phone, patientName, tokenNumber, trackingUrl, invoiceUrl } = parsed.data;
    const digits = normalizePhone10(phone);
    if (!isValidPhone10(digits)) {
      return NextResponse.json({ error: 'Enter a valid 10-digit Indian mobile number.' }, { status: 400 });
    }

    const clinic = await db.clinic.findUnique({
      where: { id: clinicId },
      select: { name: true, countryCode: true, plan: true, whatsappCloudApiEnabled: true },
    });

    const countryCode = (clinic?.countryCode || '91').replace(/\D/g, '') || '91';
    const fullPhone = `${countryCode}${digits}`;
    const tokenText = tokenNumber ? `Token #${String(tokenNumber).padStart(3, '0')}` : 'your appointment';
    const message = [
      `Hello ${patientName}, ${tokenText} is confirmed at ${clinic?.name || 'our clinic'}.`,
      trackingUrl ? `Live Queue: ${trackingUrl}` : '',
      invoiceUrl ? `Invoice PDF: ${invoiceUrl}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    const whatsappUrl = `https://wa.me/${fullPhone}?text=${encodeURIComponent(message)}`;

    let status: 'SENT' | 'FAILED' | 'PENDING' = 'PENDING';
    let errorMsg: string | null = null;

    // Canonical Meta Cloud API env vars matching src/lib/whatsapp.ts
    const metaPhoneId = process.env.WHATSAPP_PHONE_ID?.trim();
    const metaToken = process.env.WHATSAPP_TOKEN?.trim();
    const cloudEnabled = isCloudApiEnabled(clinic);

    if (cloudEnabled && metaPhoneId && metaToken) {
      try {
        const res = await fetch(`https://graph.facebook.com/v20.0/${metaPhoneId}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${metaToken}`,
            'Content-Type': 'application/json',
          },
          signal: AbortSignal.timeout(10_000),
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: fullPhone,
            type: 'text',
            text: { preview_url: true, body: message },
          }),
        });
        if (res.ok) {
          status = 'SENT';
        } else {
          const errBody = await res.json().catch(() => null);
          status = 'FAILED';
          errorMsg = errBody?.error?.message || `Meta API error (${res.status})`;
        }
      } catch (err) {
        status = 'FAILED';
        errorMsg = err instanceof Error ? err.message : 'Meta Cloud API request failed';
      }
    } else {
      status = 'PENDING';
      errorMsg = cloudEnabled
        ? 'Meta Cloud API credentials (WHATSAPP_TOKEN / WHATSAPP_PHONE_ID) are not configured.'
        : 'Automated WhatsApp sending is only enabled for Ultra plans. Use the wa.me link instead.';
    }

    if (tokenId) {
      await db.queueToken.updateMany({
        where: { id: tokenId, clinicId },
        data: { whatsappStatus: status, whatsappError: errorMsg },
      });
    }

    return NextResponse.json({ status, error: errorMsg, whatsappUrl });
  } catch (err) {
    return apiError(err);
  }
}
