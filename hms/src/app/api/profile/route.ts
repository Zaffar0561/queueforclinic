import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { isClinicPaused, isValidPhone10, normalizePhone10 } from '@/lib/domain';
import { requireSession } from '@/lib/guard';
import { apiError } from '@/lib/http';

const patchProfileSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  phone: z.string().refine((v) => v === '' || isValidPhone10(normalizePhone10(v)), 'Enter a valid 10-digit mobile number'),
  address: z.string().trim().max(240).default(''),
  specialty: z.string().trim().max(80).optional(),
  consultationFee: z.number().int().min(0).max(50000).optional(),
  opdHours: z.string().trim().max(120).optional(),
});

export async function GET() {
  try {
    const sessionUser = await requireSession();
    const user = await db.user.findUnique({
      where: { id: sessionUser.id },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        phone: true,
        address: true,
        clinic: { select: { id: true, name: true, opdHours: true } },
        doctor: {
          select: {
            id: true,
            specialty: true,
            consultationFee: true,
            weekOffDays: true,
          },
        },
      },
    });
    if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });
    return NextResponse.json({ profile: user });
  } catch (err) {
    return apiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const sessionUser = await requireSession();
    const parsed = patchProfileSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
    }
    const d = parsed.data;
    const phone = d.phone ? normalizePhone10(d.phone) : '';

    if (sessionUser.role !== 'SUPER_ADMIN' && sessionUser.clinicId) {
      const clinic = await db.clinic.findUnique({
        where: { id: sessionUser.clinicId },
        select: { status: true, renewsAt: true, graceDays: true },
      });
      if (!clinic || isClinicPaused(clinic)) {
        return NextResponse.json(
          { error: 'Subscription paused or grace period expired' },
          { status: 402 }
        );
      }
    }

    const updated = await db.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: sessionUser.id },
        data: { name: d.name, phone, address: d.address },
        select: { id: true, name: true, email: true, role: true, phone: true, address: true },
      });

      if (sessionUser.role === 'DOCTOR') {
        await tx.doctor.updateMany({
          where: { userId: sessionUser.id },
          data: {
            name: d.name,
            ...(d.specialty !== undefined ? { specialty: d.specialty } : {}),
            ...(d.consultationFee !== undefined ? { consultationFee: d.consultationFee } : {}),
          },
        });
        if (d.opdHours !== undefined && sessionUser.clinicId) {
          const activeDoctorCount = await tx.doctor.count({
            where: { clinicId: sessionUser.clinicId, isActive: true },
          });
          if (activeDoctorCount <= 1) {
            await tx.clinic.update({
              where: { id: sessionUser.clinicId },
              data: { opdHours: d.opdHours },
            });
          }
        }
      }
      return user;
    });

    return NextResponse.json({ profile: updated });
  } catch (err) {
    return apiError(err);
  }
}
