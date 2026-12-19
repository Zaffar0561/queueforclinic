import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { InvoiceStatus, PaymentMethod } from '@prisma/client';
import { acquireTxLock, db } from '@/lib/db';
import { computeAvgMins, isCloudApiEnabled, isPaymentEnabled, todayKey } from '@/lib/domain';
import { emitClinicEvent } from '@/lib/events';
import { requireTenantSession } from '@/lib/guard';
import { apiError } from '@/lib/http';
import { allocateTokenTx } from '@/lib/queue';
import { generateInvoicePdfById } from '@/lib/invoice-service';
import {
  buildBookingWhatsAppPayload,
  dispatchWhatsAppBookingConfirmation,
  resolvePublicBaseUrl,
} from '@/lib/whatsapp';

export const preferredRegion = 'sin1';
export const maxDuration = 30;

const createTokenSchema = z.object({
  doctorId: z.string().min(1),
  patientName: z.string().min(1).max(80),
  patientPhone: z.string().regex(/^[6-9]\d{9}$/, 'Enter a valid Indian mobile number (10 digits starting 6, 7, 8 or 9)'),
  preferredLang: z.string().optional(),
  gender: z.string().max(20).optional(),
  age: z.number().int().min(0).max(120).nullable().optional(),
  bloodGroup: z.string().max(10).optional(),
  allergies: z.string().max(200).optional(),
  notes: z.string().max(200).optional(),
  shift: z.enum(['Morning', 'Evening']).optional(),
  paymentMethod: z.nativeEnum(PaymentMethod).optional(),
  paymentStatus: z.nativeEnum(InvoiceStatus).optional(),
  discount: z.number().int().min(0).optional(),
});

const patchQueueSchema = z.object({
  action: z.enum([
    'CALL_NEXT',
    'HOLD_AND_CALL_NEXT',
    'CALL_SPECIFIC',
    'MARK_DONE',
    'SKIP',
    'CANCEL',
    'RECALL',
    'DOCTOR_STATE',
    'TOGGLE_OPD_BOOKING',
  ]),
  tokenId: z.string().optional(),
  doctorId: z.string().optional(),
  shift: z.enum(['Morning', 'Evening']).optional(),
  doctorState: z
    .enum(['in', 'break', 'surgery', 'week_off', 'no_consultation', 'paused', 'away', 'out'])
    .optional(),
  doctorStatusNote: z.string().max(180).optional(),
  opdBookingOpen: z.boolean().optional(),
  holdPreceding: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const { clinicId, user } = await requireTenantSession('OPD_QUEUE', 'canRead');
    const doctorId = req.nextUrl.searchParams.get('doctorId') || undefined;
    const shiftParam = req.nextUrl.searchParams.get('shift') || 'Morning';
    const shift = shiftParam === 'Evening' ? 'Evening' : 'Morning';

    const clinic = await db.clinic.findUniqueOrThrow({
      where: { id: clinicId },
      select: {
        id: true,
        slug: true,
        name: true,
        tagline: true,
        address: true,
        logoUrl: true,
        brandColor: true,
        upiId: true,
        opdHours: true,
        shiftTimings: true,
        timezone: true,
        countryCode: true,
        dailyTokenCap: true,
      },
    });
    const dateKey = todayKey(clinic.timezone);

    const [doctors, tokens] = await Promise.all([
      db.doctor.findMany({ where: { clinicId, isActive: true }, orderBy: { createdAt: 'asc' } }),
      db.queueToken.findMany({
        where: { clinicId, dateKey, shift, ...(doctorId ? { doctorId } : {}) },
        orderBy: { tokenNumber: 'asc' },
        include: {
          patient: {
            select: {
              id: true,
              mrn: true,
              name: true,
              phone: true,
              preferredLang: true,
              gender: true,
              age: true,
            },
          },
          doctor: {
            select: { id: true, name: true, specialty: true, defaultMins: true, consultationFee: true },
          },
          invoice: {
            select: {
              id: true,
              invoiceNo: true,
              status: true,
              paymentMethod: true,
              total: true,
              source: true,
            },
          },
        },
      }),
    ]);

    const targetDoc = doctorId ? doctors.find((d) => d.id === doctorId) : doctors[0];
    const avgMins = computeAvgMins(tokens, targetDoc?.defaultMins ?? 10);

    return NextResponse.json({
      clinic,
      dateKey,
      shift,
      avgMins,
      doctors,
      tokens,
      currentUserId: user.id,
      currentUserRole: user.role,
    });
  } catch (err) {
    return apiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { clinicId } = await requireTenantSession('OPD_QUEUE', 'canCreate');
    const parsed = createTokenSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
    }

    const d = parsed.data;
    const result = await allocateTokenTx({
      clinicId,
      doctorId: d.doctorId,
      patientName: d.patientName,
      patientPhone: d.patientPhone,
      preferredLang: d.preferredLang,
      gender: d.gender,
      age: d.age ?? null,
      bloodGroup: d.bloodGroup,
      allergies: d.allergies,
      notes: d.notes,
      shift: d.shift,
      source: 'DESK',
      createInvoice: true,
      paymentMethod: d.paymentMethod ?? 'CASH',
      paymentStatus: d.paymentStatus ?? 'PAID',
      discount: d.discount ?? 0,
    });

    emitClinicEvent(clinicId, 'queue_updated');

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
      paymentMethod: result.invoice?.paymentMethod ?? result.invoice?.status,
      baseUrl: resolvePublicBaseUrl(req.nextUrl.origin),
      includeInvoice: Boolean(result.invoice?.id) || isPaymentEnabled(result.clinic),
    };

    const payload = buildBookingWhatsAppPayload(waInput);
    const hasAutoBridge = isCloudApiEnabled(result.clinic) && Boolean(process.env.WHATSAPP_WEBHOOK_URL || process.env.EVOLUTION_API_URL || process.env.WHATSAPP_CLOUD_API_TOKEN);

    if (hasAutoBridge) {
      void (async () => {
        try {
          let invoicePdfBase64: string | null = null;
          if (result.invoice?.id) {
            const pdf = await generateInvoicePdfById(result.invoice.id, clinicId).catch(() => null);
            if (pdf) invoicePdfBase64 = pdf.buffer.toString('base64');
          }
          await dispatchWhatsAppBookingConfirmation({ ...waInput, invoicePdfBase64 });
        } catch (err) {
          console.error('[async-whatsapp-dispatch]', err);
        }
      })();
    }

    return NextResponse.json(
      { ...result, whatsapp: { ...payload, autoSent: hasAutoBridge, messagingMode: isCloudApiEnabled(result.clinic) ? 'CLOUD_API' : 'WA_ME' } },
      { status: 201 }
    );
  } catch (err) {
    return apiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { clinicId, user } = await requireTenantSession('OPD_QUEUE', 'canUpdate');
    const parsed = patchQueueSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
    }

    const d = parsed.data;
    const clinic = await db.clinic.findUniqueOrThrow({
      where: { id: clinicId },
      select: { timezone: true },
    });
    const dateKey = todayKey(clinic.timezone);

    if (d.action === 'TOGGLE_OPD_BOOKING' && typeof d.opdBookingOpen === 'boolean') {
      if (user.role === 'DOCTOR') {
        return NextResponse.json({ error: 'Only reception or clinic admin can toggle OPD booking.' }, { status: 403 });
      }
      const updated = await db.clinic.update({
        where: { id: clinicId },
        data: { opdBookingOpen: d.opdBookingOpen },
        select: { id: true, opdBookingOpen: true },
      });
      emitClinicEvent(clinicId, 'opd_status_changed');
      return NextResponse.json({ clinic: updated });
    }

    const assertDoctorOwns = async (targetDoctorId: string, errorMessage: string) => {
      if (user.role !== 'DOCTOR') return null;
      const ownDoc = await db.doctor.findFirst({
        where: { clinicId, userId: user.id, isActive: true },
        select: { id: true },
      });
      if (!ownDoc || ownDoc.id !== targetDoctorId) {
        return NextResponse.json({ error: errorMessage }, { status: 403 });
      }
      return null;
    };

    if (d.action === 'DOCTOR_STATE' && d.doctorId && d.doctorState) {
      const denied = await assertDoctorOwns(d.doctorId, 'Doctors can only update their own OPD status.');
      if (denied) return denied;
      const noteValue =
        d.doctorStatusNote !== undefined
          ? d.doctorStatusNote.trim() || null
          : d.doctorState === 'in'
            ? null
            : undefined;
      const updated = await db.doctor.updateMany({
        where: { id: d.doctorId, clinicId },
        data: {
          doctorState: d.doctorState,
          ...(noteValue !== undefined ? { doctorStatusNote: noteValue } : {}),
        },
      });
      emitClinicEvent(clinicId, 'opd_status_changed');
      return NextResponse.json({ updated });
    }

    if (d.action === 'CALL_NEXT' && d.doctorId) {
      const denied = await assertDoctorOwns(d.doctorId, 'Doctors can only call patients from their own queue.');
      if (denied) return denied;
      const shift = d.shift ?? 'Morning';
      const result = await db.$transaction(async (tx) => {
        await acquireTxLock(tx, `call:${clinicId}:${d.doctorId}:${dateKey}:${shift}`);
        await tx.queueToken.updateMany({
          where: { clinicId, doctorId: d.doctorId, dateKey, shift, status: 'SERVING' },
          data: { status: 'DONE', doneAt: new Date() },
        });
        const next = await tx.queueToken.findFirst({
          where: { clinicId, doctorId: d.doctorId, dateKey, shift, status: 'WAITING' },
          orderBy: { tokenNumber: 'asc' },
        });
        if (!next) return null;
        return tx.queueToken.update({
          where: { id: next.id },
          data: { status: 'SERVING', calledAt: new Date() },
          include: { patient: true, doctor: true },
        });
      });
      emitClinicEvent(clinicId, 'queue_updated');
      return NextResponse.json({ serving: result });
    }

    if (d.action === 'HOLD_AND_CALL_NEXT' && d.doctorId) {
      const denied = await assertDoctorOwns(d.doctorId, 'Doctors can only manage their own queue.');
      if (denied) return denied;
      const shift = d.shift ?? 'Morning';
      const result = await db.$transaction(async (tx) => {
        await acquireTxLock(tx, `call:${clinicId}:${d.doctorId}:${dateKey}:${shift}`);
        const held = await tx.queueToken.updateMany({
          where: { clinicId, doctorId: d.doctorId, dateKey, shift, status: 'SERVING' },
          data: { status: 'SKIPPED' },
        });
        const next = await tx.queueToken.findFirst({
          where: { clinicId, doctorId: d.doctorId, dateKey, shift, status: 'WAITING' },
          orderBy: { tokenNumber: 'asc' },
        });
        if (!next) return { heldCount: held.count, serving: null };
        const serving = await tx.queueToken.update({
          where: { id: next.id },
          data: { status: 'SERVING', calledAt: new Date() },
          include: { patient: true, doctor: true },
        });
        return { heldCount: held.count, serving };
      });
      emitClinicEvent(clinicId, 'queue_updated');
      return NextResponse.json(result);
    }

    if (d.action === 'CALL_SPECIFIC' && d.tokenId) {
      const target = await db.queueToken.findFirst({
        where: { id: d.tokenId, clinicId },
        select: { id: true, doctorId: true, dateKey: true, shift: true, tokenNumber: true, status: true },
      });
      if (!target) {
        return NextResponse.json({ error: 'Token not found.' }, { status: 404 });
      }
      if (target.status !== 'WAITING' && target.status !== 'SKIPPED') {
        return NextResponse.json({ error: 'Only waiting or on-hold tokens can be called.' }, { status: 409 });
      }
      const denied = await assertDoctorOwns(target.doctorId, 'Doctors can only call patients from their own queue.');
      if (denied) return denied;

      const shouldHoldPreceding = d.holdPreceding !== false && target.status === 'WAITING';
      const result = await db.$transaction(async (tx) => {
        await acquireTxLock(tx, `call:${clinicId}:${target.doctorId}:${target.dateKey}:${target.shift}`);
        // Complete any currently serving patient before bringing the selected patient in
        await tx.queueToken.updateMany({
          where: {
            clinicId,
            doctorId: target.doctorId,
            dateKey: target.dateKey,
            shift: target.shift,
            status: 'SERVING',
          },
          data: { status: 'DONE', doneAt: new Date() },
        });

        let heldCount = 0;
        if (shouldHoldPreceding) {
          const held = await tx.queueToken.updateMany({
            where: {
              clinicId,
              doctorId: target.doctorId,
              dateKey: target.dateKey,
              shift: target.shift,
              status: 'WAITING',
              tokenNumber: { lt: target.tokenNumber },
            },
            data: { status: 'SKIPPED' },
          });
          heldCount = held.count;
        }

        const serving = await tx.queueToken.update({
          where: { id: target.id },
          data: { status: 'SERVING', calledAt: new Date() },
          include: { patient: true, doctor: true },
        });
        return { serving, heldCount };
      });
      emitClinicEvent(clinicId, 'queue_updated');
      return NextResponse.json(result);
    }

    const doctorScopeWhere =
      user.role === 'DOCTOR'
        ? await (async () => {
            const ownDoc = await db.doctor.findFirst({
              where: { clinicId, userId: user.id, isActive: true },
              select: { id: true },
            });
            return ownDoc ? { doctorId: ownDoc.id } : null;
          })()
        : {};

    if (d.action === 'MARK_DONE' && d.tokenId) {
      if (user.role === 'DOCTOR') {
        return NextResponse.json({ error: 'Only reception can mark a patient as completed.' }, { status: 403 });
      }
      if (!doctorScopeWhere) {
        return NextResponse.json({ error: 'Doctors can only update tokens in their own queue.' }, { status: 403 });
      }
      const updated = await db.queueToken.updateMany({
        where: { id: d.tokenId, clinicId, ...doctorScopeWhere, status: { in: ['SERVING', 'WAITING'] } },
        data: { status: 'DONE', doneAt: new Date() },
      });
      if (updated.count === 0) {
        return NextResponse.json({ error: 'Token cannot be marked done from its current state.' }, { status: 409 });
      }
      emitClinicEvent(clinicId, 'queue_updated');
      return NextResponse.json({ updated });
    }

    if (d.action === 'SKIP' && d.tokenId) {
      if (!doctorScopeWhere) {
        return NextResponse.json({ error: 'Doctors can only update tokens in their own queue.' }, { status: 403 });
      }
      const updated = await db.queueToken.updateMany({
        where: { id: d.tokenId, clinicId, ...doctorScopeWhere, status: { in: ['WAITING', 'SERVING'] } },
        data: { status: 'SKIPPED' },
      });
      if (updated.count === 0) {
        return NextResponse.json({ error: 'Token cannot be skipped from its current state.' }, { status: 409 });
      }
      emitClinicEvent(clinicId, 'queue_updated');
      return NextResponse.json({ updated });
    }

    if (d.action === 'RECALL' && d.tokenId) {
      if (!doctorScopeWhere) {
        return NextResponse.json({ error: 'Doctors can only update tokens in their own queue.' }, { status: 403 });
      }
      const updated = await db.queueToken.updateMany({
        where: { id: d.tokenId, clinicId, ...doctorScopeWhere, status: 'SKIPPED' },
        data: { status: 'WAITING' },
      });
      if (updated.count === 0) {
        return NextResponse.json({ error: 'Only skipped tokens can be recalled.' }, { status: 409 });
      }
      emitClinicEvent(clinicId, 'queue_updated');
      return NextResponse.json({ updated });
    }

    if (d.action === 'CANCEL' && d.tokenId) {
      if (!doctorScopeWhere) {
        return NextResponse.json({ error: 'Doctors can only update tokens in their own queue.' }, { status: 403 });
      }
      const updated = await db.queueToken.updateMany({
        where: { id: d.tokenId, clinicId, ...doctorScopeWhere, status: { in: ['WAITING', 'SKIPPED'] } },
        data: { status: 'CANCELLED' },
      });
      if (updated.count === 0) {
        return NextResponse.json({ error: 'Only waiting or skipped tokens can be cancelled.' }, { status: 409 });
      }
      emitClinicEvent(clinicId, 'queue_updated');
      return NextResponse.json({ updated });
    }

    return NextResponse.json({ error: 'Invalid queue action' }, { status: 400 });
  } catch (err) {
    return apiError(err);
  }
}
