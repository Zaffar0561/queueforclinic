import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { acquireTxLock, db } from '@/lib/db';
import { isValidPhone10, normalizePhone10 } from '@/lib/domain';
import { emitClinicEvent } from '@/lib/events';
import { requireTenantSession } from '@/lib/guard';
import { apiError } from '@/lib/http';
import { nextClinicMrn } from '@/lib/queue';

const createPatientSchema = z.object({
  name: z.string().trim().min(1).max(80),
  phone: z.string().min(6).max(20),
  gender: z.string().trim().max(20).optional(),
  age: z.number().int().min(0).max(130).optional(),
  bloodGroup: z.string().trim().max(10).optional(),
  allergies: z.string().trim().max(200).optional(),
  preferredLang: z.string().trim().max(10).optional(),
});

export async function GET(req: NextRequest) {
  try {
    const { clinicId } = await requireTenantSession('PATIENT_MASTER', 'canRead');
    const q = (req.nextUrl.searchParams.get('q') || '').trim();
    const pageRaw = Number(req.nextUrl.searchParams.get('page') || '1');
    const limitRaw = Number(req.nextUrl.searchParams.get('limit') || '50');
    const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1;
    const limit = Number.isFinite(limitRaw) && limitRaw >= 1 ? Math.min(100, Math.floor(limitRaw)) : 50;
    const skip = (page - 1) * limit;

    const where = {
      clinicId,
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' as const } },
              { phone: { contains: q } },
              { mrn: { contains: q, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [total, patients] = await Promise.all([
      db.patient.count({ where }),
      db.patient.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip,
        take: limit,
        include: {
          _count: { select: { queueTokens: true, invoices: true } },
        },
      }),
    ]);

    return NextResponse.json({
      patients,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (err) {
    return apiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { clinicId } = await requireTenantSession('PATIENT_MASTER', 'canCreate');
    const parsed = createPatientSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
    }
    const d = parsed.data;
    const cleanPhone = normalizePhone10(d.phone);
    if (!isValidPhone10(cleanPhone)) {
      return NextResponse.json({ error: 'Enter a valid 10-digit mobile number' }, { status: 400 });
    }

    const patient = await db.$transaction(async (tx) => {
      await acquireTxLock(tx, `queue:${clinicId}`);
      const existing = await tx.patient.findUnique({
        where: { clinicId_phone: { clinicId, phone: cleanPhone } },
      });
      if (existing) {
        return tx.patient.update({
          where: { id: existing.id },
          data: {
            name: d.name,
            gender: d.gender ?? undefined,
            age: d.age ?? undefined,
            bloodGroup: d.bloodGroup ?? undefined,
            allergies: d.allergies ?? undefined,
            preferredLang: d.preferredLang ?? undefined,
          },
        });
      }
      const mrn = await nextClinicMrn(tx, clinicId);
      return tx.patient.create({
        data: {
          clinicId,
          mrn,
          name: d.name,
          phone: cleanPhone,
          gender: d.gender ?? '',
          age: d.age,
          bloodGroup: d.bloodGroup ?? '',
          allergies: d.allergies ?? '',
          preferredLang: d.preferredLang ?? 'en',
        },
      });
    });

    emitClinicEvent(clinicId, 'queue_updated');
    return NextResponse.json({ patient }, { status: 201 });
  } catch (err) {
    return apiError(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { clinicId } = await requireTenantSession('PATIENT_MASTER', 'canDelete');
    const id = req.nextUrl.searchParams.get('id') || '';
    if (!id) {
      return NextResponse.json({ error: 'Patient id is required' }, { status: 400 });
    }
    const [invoiceCount, tokenCount] = await Promise.all([
      db.invoice.count({ where: { clinicId, patientId: id } }),
      db.queueToken.count({ where: { clinicId, patientId: id } }),
    ]);
    if (invoiceCount > 0 || tokenCount > 0) {
      return NextResponse.json(
        { error: 'Cannot delete patient with existing billing or OPD visit records.' },
        { status: 409 }
      );
    }

    const deleted = await db.patient.deleteMany({
      where: { id, clinicId },
    });
    if (deleted.count === 0) {
      return NextResponse.json({ error: 'Patient not found' }, { status: 404 });
    }
    emitClinicEvent(clinicId, 'queue_updated');
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return apiError(err);
  }
}
