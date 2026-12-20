import { Prisma, type InvoiceStatus, type PaymentMethod, type TokenSource } from '@prisma/client';
import { acquireTxLock, db } from '@/lib/db';
import { formatInvoiceNo, isClinicPaused, isValidPhone10, normalizePhone10, todayKey } from '@/lib/domain';

export class QueueError extends Error {
  constructor(
    message: string,
    public status: number = 400
  ) {
    super(message);
  }
}

/**
 * Generates the next collision-safe MRN for a clinic under the caller's transaction lock.
 */
export async function nextClinicMrn(tx: Prisma.TransactionClient, clinicId: string): Promise<string> {
  const rows = await tx.$queryRaw<Array<{ lastMrnNum: bigint | number | null }>>`
    SELECT MAX(substring(mrn from 5)::bigint) AS "lastMrnNum"
    FROM "Patient"
    WHERE "clinicId" = ${clinicId} AND mrn ~ '^MRN-[0-9]+$'
  `;
  const rawLast = rows[0]?.lastMrnNum;
  const lastNum = rawLast != null ? Number(rawLast) : 0;
  const nextNum = Number.isFinite(lastNum) && lastNum > 0 ? lastNum + 1 : 1;
  return `MRN-${String(nextNum).padStart(5, '0')}`;
}

/**
 * Generates the next collision-safe invoice number for a clinic/patient/day under the caller's lock.
 */
export async function nextClinicInvoiceNo(
  tx: Prisma.TransactionClient,
  clinicId: string,
  clinicName: string,
  dateKey: string,
  mrn: string
): Promise<string> {
  const baseNo = formatInvoiceNo(clinicName, dateKey, mrn, 1);
  const existing = await tx.invoice.findMany({
    where: { clinicId, invoiceNo: { startsWith: baseNo } },
    select: { invoiceNo: true },
  });
  if (existing.length === 0) return baseNo;
  let maxSeq = 1;
  for (const row of existing) {
    if (row.invoiceNo === baseNo) {
      maxSeq = Math.max(maxSeq, 1);
    } else if (row.invoiceNo.startsWith(`${baseNo}-`)) {
      const n = parseInt(row.invoiceNo.slice(baseNo.length + 1), 10);
      if (Number.isFinite(n)) maxSeq = Math.max(maxSeq, n);
    }
  }
  return formatInvoiceNo(clinicName, dateKey, mrn, maxSeq + 1);
}

export interface AllocateTokenParams {
  clinicId: string;
  doctorId: string;
  patientName: string;
  patientPhone: string;
  preferredLang?: string;
  gender?: string;
  age?: number | null;
  bloodGroup?: string;
  allergies?: string;
  notes?: string;
  shift?: string;
  source?: TokenSource;
  createInvoice?: boolean;
  paymentMethod?: PaymentMethod;
  paymentStatus?: InvoiceStatus;
  paymentRef?: string;
  discount?: number;
  tx?: Prisma.TransactionClient;
}

async function allocateTokenInTx(tx: Prisma.TransactionClient, params: Omit<AllocateTokenParams, 'tx'>) {
  const {
    clinicId,
    doctorId,
    patientName,
    patientPhone,
    preferredLang = 'en',
    gender = '',
    age = null,
    bloodGroup = '',
    allergies = '',
    notes = '',
    shift = 'Morning',
    source = 'DESK',
    createInvoice = true,
    paymentMethod = 'CASH',
    paymentStatus = 'PAID',
    paymentRef = '',
    discount = 0,
  } = params;

  const cleanRef = paymentRef.trim();
  const cleanPhone = normalizePhone10(patientPhone);
  if (!isValidPhone10(cleanPhone) && source !== 'WHATSAPP') {
    throw new QueueError('Enter a valid Indian mobile number (10 digits starting 6, 7, 8 or 9)', 400);
  }
  const phoneKey = cleanPhone || patientPhone.replace(/\D/g, '').slice(-12);

  // Acquire per-clinic advisory lock & fetch clinic/doctor/patient in minimal round-trips
  await acquireTxLock(tx, `queue:${clinicId}`);

  const clinic = await tx.clinic.findUnique({
    where: { id: clinicId },
    select: {
      id: true,
      slug: true,
      name: true,
      phone: true,
      address: true,
      tagline: true,
      logoUrl: true,
      brandColor: true,
      countryCode: true,
      timezone: true,
      status: true,
      renewsAt: true,
      graceDays: true,
      dailyTokenCap: true,
      opdBookingOpen: true,
      upiId: true,
      plan: true,
      paymentGatewayEnabled: true,
      whatsappCloudApiEnabled: true,
      doctors: {
        where: { id: doctorId, isActive: true },
        take: 1,
      },
      patients: {
        where: { phone: phoneKey },
        take: 1,
      },
    },
  });

  if (!clinic) throw new QueueError('Clinic not found', 404);
  if (isClinicPaused(clinic)) {
    throw new QueueError('Clinic subscription is paused', 402);
  }
  if ((source === 'QR' || source === 'WHATSAPP') && !clinic.opdBookingOpen) {
    throw new QueueError('OPD booking has not started yet. Please check back when the clinic opens OPD.', 403);
  }

  const doctor = clinic.doctors[0];
  if (!doctor) throw new QueueError('Doctor not found in clinic', 404);

  if (cleanRef && (paymentMethod === 'UPI' || paymentMethod === 'CARD')) {
    const existingRef = await tx.invoice.findFirst({
      where: { clinicId, paymentRef: cleanRef },
      select: { id: true },
    });
    if (existingRef) {
      throw new QueueError('This payment reference / UTR has already been used for another booking.', 409);
    }
  }

  const dateKey = todayKey(clinic.timezone);

  // Public booking flood guard: one active token per phone per doctor/shift/day.
  // Desk (receptionist) is exempt so family members can share a phone at the counter.
  if ((source === 'QR' || source === 'WHATSAPP') && clinic.patients[0]) {
    const active = await tx.queueToken.findFirst({
      where: {
        clinicId,
        doctorId,
        patientId: clinic.patients[0].id,
        dateKey,
        shift,
        status: { in: ['WAITING', 'SERVING'] },
      },
      select: { tokenNumber: true },
    });
    if (active) {
      throw new QueueError(
        `This mobile number already has active token #${active.tokenNumber} for this doctor and shift.`,
        409
      );
    }
  }

  // Single SQL query for todayCount, lastTokenNum, and numerically-max MRN (safe past MRN-99999)
  const [counters] = await tx.$queryRaw<
    Array<{ todayCount: number; lastTokenNum: number; lastMrnNum: bigint | number | null }>
  >`
    SELECT
      (SELECT COUNT(*)::int FROM "QueueToken" WHERE "clinicId" = ${clinicId} AND "dateKey" = ${dateKey} AND status <> 'CANCELLED') AS "todayCount",
      (SELECT COALESCE(MAX("tokenNumber"), 0)::int FROM "QueueToken" WHERE "clinicId" = ${clinicId} AND "doctorId" = ${doctorId} AND "dateKey" = ${dateKey} AND shift = ${shift}) AS "lastTokenNum",
      (SELECT MAX(substring(mrn from 5)::bigint) FROM "Patient" WHERE "clinicId" = ${clinicId} AND mrn ~ '^MRN-[0-9]+$') AS "lastMrnNum"
  `;

  if ((counters?.todayCount ?? 0) >= clinic.dailyTokenCap) {
    throw new QueueError(`Daily token cap (${clinic.dailyTokenCap}) reached`, 429);
  }

  let patient = clinic.patients[0] ?? null;
  if (!patient) {
    const rawLast = counters?.lastMrnNum;
    const lastNum = rawLast != null ? Number(rawLast) : 0;
    const nextNum = Number.isFinite(lastNum) && lastNum > 0 ? lastNum + 1 : 1;
    const mrn = `MRN-${String(nextNum).padStart(5, '0')}`;
    patient = await tx.patient.create({
      data: {
        clinicId,
        mrn,
        name: patientName.trim().slice(0, 80),
        phone: phoneKey,
        preferredLang,
        gender,
        age,
        bloodGroup,
        allergies,
      },
    });
  } else if (
    source === 'DESK' &&
    ((patientName.trim() && patientName.trim() !== patient.name) ||
      gender ||
      age !== null ||
      bloodGroup ||
      allergies)
  ) {
    patient = await tx.patient.update({
      where: { id: patient.id },
      data: {
        ...(patientName.trim() ? { name: patientName.trim().slice(0, 80) } : {}),
        ...(gender ? { gender } : {}),
        ...(age !== null ? { age } : {}),
        ...(bloodGroup ? { bloodGroup } : {}),
        ...(allergies ? { allergies } : {}),
      },
    });
  }

  const nextNumber = (counters?.lastTokenNum ?? 0) + 1;

  const token = await tx.queueToken.create({
    data: {
      clinicId,
      doctorId,
      patientId: patient.id,
      dateKey,
      shift,
      tokenNumber: nextNumber,
      status: 'WAITING',
      source,
      notes: notes.slice(0, 200),
    },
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
      doctor: { select: { id: true, name: true, specialty: true, consultationFee: true } },
    },
  });

  let invoice = null;
  if (createInvoice) {
    const fee = Math.max(0, doctor.consultationFee || 500);
    const safeDiscount = Math.min(fee, Math.max(0, discount));
    const total = fee - safeDiscount;
    const invoiceNo = await nextClinicInvoiceNo(tx, clinicId, clinic.name, dateKey, patient.mrn);

    invoice = await tx.invoice.create({
      data: {
        clinicId,
        patientId: patient.id,
        queueTokenId: token.id,
        invoiceNo,
        items: [
          {
            label: `OPD Consultation — ${doctor.name} (${shift})`,
            qty: 1,
            rate: fee,
          },
        ],
        subtotal: fee,
        discount: safeDiscount,
        total,
        status: paymentStatus,
        paymentMethod: paymentStatus === 'PAID' || cleanRef ? paymentMethod : null,
        paymentRef: cleanRef,
        source,
        paidAt: paymentStatus === 'PAID' ? new Date() : null,
      },
    });
  }

  return { token, invoice, clinic, dateKey };
}

export async function allocateTokenTx(params: AllocateTokenParams) {
  const { tx, ...rest } = params;
  if (tx) {
    return allocateTokenInTx(tx, rest);
  }

  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await db.$transaction(
        async (innerTx) => allocateTokenInTx(innerTx, rest),
        { maxWait: 10_000, timeout: 15_000 }
      );
    } catch (err) {
      const isUniqueCollision =
        err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
      if (isUniqueCollision && attempt < maxAttempts) {
        continue;
      }
      throw err;
    }
  }
  throw new QueueError('Unable to allocate token due to concurrent traffic. Please retry.', 409);
}
