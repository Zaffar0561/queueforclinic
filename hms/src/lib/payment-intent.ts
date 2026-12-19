import crypto from 'node:crypto';
import { acquireTxLock, db } from '@/lib/db';
import { emitClinicEvent } from '@/lib/events';
import { generateInvoicePdfById } from '@/lib/invoice-service';
import { allocateTokenTx, QueueError } from '@/lib/queue';
import { isCloudApiEnabled } from '@/lib/domain';
import {
  buildBookingWhatsAppPayload,
  dispatchWhatsAppBookingConfirmation,
  isWhatsAppCloudConfigured,
} from '@/lib/whatsapp';

export interface SettledBookingPayload {
  tokenNumber: number;
  dateKey: string;
  shift: string;
  doctorName: string;
  invoiceId: string | null;
  invoiceNo: string | null;
  amountPaid: number;
  paymentMethod: string;
  paymentRef: string;
  trackUrl: string;
  invoiceUrl: string | null;
  whatsappUrl: string;
  autoSent: boolean;
}

export async function getSettledBookingByTokenId(
  queueTokenId: string,
  baseUrl: string
): Promise<SettledBookingPayload | null> {
  const token = await db.queueToken.findUnique({
    where: { id: queueTokenId },
    include: {
      clinic: true,
      doctor: true,
      patient: true,
      invoice: true,
    },
  });
  if (!token) return null;

  const whatsapp = buildBookingWhatsAppPayload({
    clinicName: token.clinic.name,
    clinicSlug: token.clinic.slug,
    countryCode: token.clinic.countryCode,
    patientName: token.patient.name,
    patientPhone: token.patient.phone,
    doctorName: token.doctor.name,
    tokenNumber: token.tokenNumber,
    shift: token.shift,
    dateKey: token.dateKey,
    invoiceId: token.invoice?.id,
    invoiceNo: token.invoice?.invoiceNo,
    amountPaid: token.invoice?.total ?? 0,
    paymentMethod: token.invoice?.paymentMethod ?? 'UPI',
    baseUrl,
    includeInvoice: true,
  });

  const hasAutoBridge = isCloudApiEnabled(token.clinic) && isWhatsAppCloudConfigured();
  return {
    tokenNumber: token.tokenNumber,
    dateKey: token.dateKey,
    shift: token.shift,
    doctorName: token.doctor.name,
    invoiceId: token.invoice?.id ?? null,
    invoiceNo: token.invoice?.invoiceNo ?? null,
    amountPaid: token.invoice?.total ?? 0,
    paymentMethod: token.invoice?.paymentMethod ?? 'UPI',
    paymentRef: token.invoice?.paymentRef ?? '',
    trackUrl: whatsapp.trackUrl,
    invoiceUrl: whatsapp.invoiceUrl,
    whatsappUrl: whatsapp.whatsappUrl,
    autoSent: hasAutoBridge,
  };
}

/**
 * Idempotently settles a PaymentIntent and issues at most ONE QueueToken + Invoice.
 * Lock, token allocation, and intent confirmation execute inside ONE database transaction.
 */
export async function settlePaymentIntentIdempotent(params: {
  intentId: string;
  utr: string;
  baseUrl: string;
  verifiedByGateway?: boolean;
}): Promise<{ alreadySettled: boolean; booking: SettledBookingPayload }> {
  const { intentId, utr, baseUrl, verifiedByGateway = false } = params;
  const cleanUtr = utr.trim();

  const existing = await db.paymentIntent.findUnique({ where: { id: intentId } });
  if (!existing) throw new QueueError('Payment session not found', 404);

  if (existing.status === 'CONFIRMED' && existing.queueTokenId) {
    if (verifiedByGateway) {
      const upgraded = await db.invoice.updateMany({
        where: {
          queueTokenId: existing.queueTokenId,
          clinicId: existing.clinicId,
          status: { not: 'PAID' },
        },
        data: {
          status: 'PAID',
          paymentMethod: existing.paymentMethod,
          paymentRef: cleanUtr || existing.utr || existing.providerRef,
          paidAt: new Date(),
        },
      });
      if (upgraded.count > 0) {
        emitClinicEvent(existing.clinicId, 'billing_updated');
        emitClinicEvent(existing.clinicId, 'payment_confirmed');
      }
    }
    const booking = await getSettledBookingByTokenId(existing.queueTokenId, baseUrl);
    if (booking) return { alreadySettled: true, booking };
  }

  // Acquire advisory lock per intent and perform allocation + confirmation atomically
  const txOutcome = await db.$transaction(async (tx) => {
    await acquireTxLock(tx, `intent:${intentId}`);
    const fresh = await tx.paymentIntent.findUnique({ where: { id: intentId } });
    if (!fresh) throw new QueueError('Payment session not found', 404);
    if (fresh.status === 'CONFIRMED' && fresh.queueTokenId) {
      return { alreadySettled: true as const, intent: fresh, result: null };
    }
    if (fresh.status === 'EXPIRED' || fresh.expiresAt.getTime() < Date.now()) {
      await tx.paymentIntent.update({ where: { id: fresh.id }, data: { status: 'EXPIRED' } });
      throw new QueueError('Payment session expired. Please start a new booking.', 410);
    }

    const result = await allocateTokenTx({
      tx,
      clinicId: fresh.clinicId,
      doctorId: fresh.doctorId,
      patientName: fresh.patientName,
      patientPhone: fresh.patientPhone,
      shift: fresh.shift,
      source: 'QR',
      createInvoice: true,
      paymentMethod: fresh.paymentMethod,
      paymentStatus: verifiedByGateway ? 'PAID' : 'UNPAID',
      paymentRef: cleanUtr || fresh.providerRef,
    });

    await tx.paymentIntent.update({
      where: { id: fresh.id },
      data: {
        status: 'CONFIRMED',
        utr: cleanUtr || fresh.providerRef,
        queueTokenId: result.token.id,
        confirmedAt: new Date(),
      },
    });

    return { alreadySettled: false as const, intent: fresh, result };
  });

  if (txOutcome.alreadySettled && txOutcome.intent.queueTokenId) {
    const booking = await getSettledBookingByTokenId(txOutcome.intent.queueTokenId, baseUrl);
    if (booking) return { alreadySettled: true, booking };
  }

  const { intent, result } = txOutcome;
  if (!result) throw new QueueError('Unable to settle payment session', 500);

  emitClinicEvent(intent.clinicId, 'queue_updated');
  emitClinicEvent(intent.clinicId, 'payment_confirmed');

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
    paymentMethod: result.invoice?.paymentMethod ?? intent.paymentMethod,
    baseUrl,
    includeInvoice: true,
  };

  const whatsapp = buildBookingWhatsAppPayload(waInput);
  const hasAutoBridge = isCloudApiEnabled(result.clinic) && isWhatsAppCloudConfigured();
  if (hasAutoBridge) {
    void (async () => {
      try {
        let invoicePdfBase64: string | null = null;
        if (result.invoice?.id) {
          const pdf = await generateInvoicePdfById(result.invoice.id, intent.clinicId).catch(() => null);
          if (pdf) invoicePdfBase64 = pdf.buffer.toString('base64');
        }
        await dispatchWhatsAppBookingConfirmation({ ...waInput, invoicePdfBase64 });
      } catch (err) {
        console.error('[async-intent-whatsapp]', err);
      }
    })();
  }

  return {
    alreadySettled: false,
    booking: {
      tokenNumber: result.token.tokenNumber,
      dateKey: result.dateKey,
      shift: result.token.shift,
      doctorName: result.token.doctor.name,
      invoiceId: result.invoice?.id ?? null,
      invoiceNo: result.invoice?.invoiceNo ?? null,
      amountPaid: result.invoice?.total ?? 0,
      paymentMethod: result.invoice?.paymentMethod ?? intent.paymentMethod,
      paymentRef: cleanUtr || intent.providerRef,
      trackUrl: whatsapp.trackUrl,
      invoiceUrl: whatsapp.invoiceUrl,
      whatsappUrl: whatsapp.whatsappUrl,
      autoSent: hasAutoBridge,
    },
  };
}

let webhookTableReady: Promise<void> | null = null;
let lastWebhookPruneAt = 0;

function ensureWebhookEventTable(): Promise<void> {
  if (!webhookTableReady) {
    webhookTableReady = db
      .$executeRawUnsafe(
        `CREATE TABLE IF NOT EXISTS "WebhookEvent" ("id" TEXT PRIMARY KEY, "source" TEXT NOT NULL, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`
      )
      .then(() => undefined)
      .catch((err) => {
        webhookTableReady = null;
        throw err;
      });
  }
  return webhookTableReady;
}

export function deriveWebhookEventKey(params: {
  source: 'razorpay' | 'bridge';
  headerEventId?: string | null;
  bodyEventId?: unknown;
  rawBody: string;
}): string {
  const explicit =
    (typeof params.headerEventId === 'string' && params.headerEventId.trim()) ||
    (typeof params.bodyEventId === 'string' && params.bodyEventId.trim()) ||
    '';
  if (explicit) return `${params.source}:${explicit}`;
  const digest = crypto.createHash('sha256').update(params.rawBody).digest('hex');
  return `${params.source}:sha256:${digest}`;
}

export async function claimWebhookEvent(
  eventKey: string,
  source: 'razorpay' | 'bridge',
  insertOnce?: (id: string, src: string) => Promise<boolean>
): Promise<boolean> {
  if (insertOnce) return insertOnce(eventKey, source);
  await ensureWebhookEventTable();
  const now = Date.now();
  if (now - lastWebhookPruneAt > 3600_000) {
    lastWebhookPruneAt = now;
    void db
      .$executeRaw`DELETE FROM "WebhookEvent" WHERE "createdAt" < NOW() - INTERVAL '30 days'`
      .catch(() => undefined);
  }
  const rows = await db.$queryRaw<Array<{ id: string }>>`
    INSERT INTO "WebhookEvent" ("id", "source", "createdAt")
    VALUES (${eventKey}, ${source}, NOW())
    ON CONFLICT ("id") DO NOTHING
    RETURNING "id"
  `;
  return rows.length > 0;
}

export async function releaseWebhookEvent(eventKey: string): Promise<void> {
  await db.$executeRaw`DELETE FROM "WebhookEvent" WHERE "id" = ${eventKey}`.catch(() => undefined);
}
