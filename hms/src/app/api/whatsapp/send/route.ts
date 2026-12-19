import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { normalizePhone10 } from '@/lib/domain';
import { requireTenantSession } from '@/lib/guard';
import { apiError } from '@/lib/http';

const sendSchema = z.object({
  tokenId: z.string().optional(),
  phone: z.string().min(10),
  patientName: z.string().min(1),
  tokenNumber: z.number().int().optional(),
  trackingUrl: z.string().optional(),
  invoiceUrl: z.string().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const { clinicId } = await requireTenantSession('OPD_QUEUE', 'canCreate');
    const parsed = sendSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
    }

    const { tokenId, phone, patientName, tokenNumber, trackingUrl, invoiceUrl } = parsed.data;
    const digits = normalizePhone10(phone);

    const clinic = await db.clinic.findUnique({
      where: { id: clinicId },
      select: { name: true, countryCode: true, whatsappCloudApiEnabled: true },
    });

    const countryCode = clinic?.countryCode || '91';
    const fullPhone = `${countryCode}${digits}`;
    const tokenText = tokenNumber ? `Token #${String(tokenNumber).padStart(3, '0')}` : 'your appointment';
    const message = [
      `Hello ${patientName}, ${tokenText} is confirmed at ${clinic?.name || 'our clinic'}.`,
      trackingUrl ? `Live Queue: ${trackingUrl}` : '',
      invoiceUrl ? `Invoice PDF: ${invoiceUrl}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    let status: 'SENT' | 'FAILED' | 'PENDING' = 'PENDING';
    let errorMsg: string | null = null;

    const metaPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
    const metaToken = process.env.WHATSAPP_ACCESS_TOKEN;
    const bridgeUrl = (process.env.WHATSAPP_WEBHOOK_URL || '').trim();
    const bridgeSecret = (process.env.WHATSAPP_WEBHOOK_SECRET || '').trim();

    if (clinic?.whatsappCloudApiEnabled && metaPhoneId && metaToken) {
      try {
        const res = await fetch(`https://graph.facebook.com/v20.0/${metaPhoneId}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${metaToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: fullPhone,
            type: 'text',
            text: { body: message },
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
    } else if (bridgeUrl) {
      try {
        const baseUrl = new URL(bridgeUrl);
        const res = await fetch(`${baseUrl.protocol}//${baseUrl.host}/send`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(bridgeSecret ? { 'x-webhook-secret': bridgeSecret } : {}),
          },
          body: JSON.stringify({ phone: fullPhone, message }),
        });
        if (res.ok) {
          status = 'SENT';
        } else {
          const errBody = await res.json().catch(() => null);
          status = 'FAILED';
          errorMsg = errBody?.error || `WhatsApp bridge error (${res.status})`;
        }
      } catch (err) {
        status = 'FAILED';
        errorMsg = err instanceof Error ? err.message : 'WhatsApp bridge unreachable';
      }
    } else {
      status = 'PENDING';
      errorMsg = 'WhatsApp Cloud API or Bridge not configured';
    }

    if (tokenId) {
      await db.queueToken.updateMany({
        where: { id: tokenId, clinicId },
        data: { whatsappStatus: status, whatsappError: errorMsg },
      });
    }

    return NextResponse.json({ status, error: errorMsg });
  } catch (err) {
    return apiError(err);
  }
}
