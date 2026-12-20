import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { isClinicPaused } from '@/lib/domain';
import { apiError } from '@/lib/http';
import { checkSharedRateLimit, getClientIp } from '@/lib/rate-limit';

export async function GET(req: NextRequest) {
  try {
    const ip = getClientIp(req.headers);
    const rl = await checkSharedRateLimit(`pub-clinics:${ip}`, 60, 60_000);
    if (!rl.ok) {
      return NextResponse.json(
        { error: 'Too many requests. Please wait a moment.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
      );
    }
    const q = (req.nextUrl.searchParams.get('q') || '').trim();
    const clinics = await db.clinic.findMany({
      take: 100,
      where: {
        status: 'ACTIVE',
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: 'insensitive' } },
                { slug: { contains: q, mode: 'insensitive' } },
                { address: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: { name: 'asc' },
      select: {
        slug: true,
        name: true,
        tagline: true,
        address: true,
        logoUrl: true,
        opdHours: true,
        status: true,
        renewsAt: true,
        graceDays: true,
      },
    });

    const activeClinics = clinics
      .filter((c) => !isClinicPaused(c))
      .map(({ slug, name, tagline, address, logoUrl, opdHours }) => ({
        slug,
        name,
        tagline,
        address,
        logoUrl,
        opdHours,
      }));

    return NextResponse.json({ clinics: activeClinics });
  } catch (err) {
    return apiError(err);
  }
}
