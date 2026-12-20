import { NextResponse } from 'next/server';
import { Resend } from 'resend';
import { db } from '@/lib/db';
import { todayKey } from '@/lib/domain';
import { requireTenantSession } from '@/lib/guard';
import { apiError } from '@/lib/http';
import { checkSharedRateLimit } from '@/lib/rate-limit';

function escapeHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function POST() {
  try {
    const { clinicId, user } = await requireTenantSession('OPD_QUEUE', 'canUpdate');
    if (user.role === 'DOCTOR') {
      return NextResponse.json(
        { error: 'Only reception or clinic admin can send end-of-day summaries.' },
        { status: 403 }
      );
    }

    const rl = await checkSharedRateLimit(`eod-summary:${clinicId}`, 5, 60 * 60_000);
    if (!rl.ok) {
      return NextResponse.json(
        { error: 'End-of-day summary limit reached. Please wait before resending.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
      );
    }

    const clinic = await db.clinic.findUniqueOrThrow({
      where: { id: clinicId },
      select: { name: true, timezone: true },
    });

    const dateKey = todayKey(clinic.timezone || 'Asia/Kolkata');
    const doctors = await db.doctor.findMany({
      where: { clinicId, isActive: true },
      select: { id: true, name: true, user: { select: { email: true } } },
    });

    const tokens = await db.queueToken.findMany({
      where: { clinicId, dateKey, status: 'DONE' },
      include: { patient: { select: { name: true, phone: true } } },
      orderBy: [{ shift: 'asc' }, { tokenNumber: 'asc' }],
    });

    const apiKey = process.env.RESEND_API_KEY;
    const fromEmail = process.env.RESEND_FROM_EMAIL || 'QueueForClinic <onboarding@resend.dev>';
    const resend = apiKey ? new Resend(apiKey) : null;

    let sentCount = 0;
    for (const doc of doctors) {
      const email = doc.user?.email;
      if (!email || !resend) continue;
      const docTokens = tokens.filter((t) => t.doctorId === doc.id);
      const rows = docTokens
        .map(
          (t) =>
            `<li>#${t.tokenNumber} (${escapeHtml(t.shift)}) — ${escapeHtml(t.patient.name)} (${escapeHtml(t.patient.phone)})</li>`
        )
        .join('');

      await resend.emails.send({
        from: fromEmail,
        to: email,
        subject: `${clinic.name} · End-of-Day OPD Summary (${dateKey})`,
        html: `
          <h2>End-of-Day OPD Summary · ${escapeHtml(dateKey)}</h2>
          <p>Dr. ${escapeHtml(doc.name)}, you attended <strong>${docTokens.length}</strong> patient(s) today at ${escapeHtml(clinic.name)}.</p>
          ${docTokens.length > 0 ? `<ul>${rows}</ul>` : '<p>No completed consultations recorded today.</p>'}
        `,
      });
      sentCount += 1;
    }

    if (sentCount > 0) {
      await db.auditLog.create({
        data: {
          clinicId,
          userId: user.id,
          action: 'EOD_SUMMARY_SENT',
          entityType: 'Clinic',
          entityId: clinicId,
          metadata: { dateKey, emailsSent: sentCount, totalAttended: tokens.length },
        },
      });
    }

    return NextResponse.json({
      dateKey,
      totalAttended: tokens.length,
      emailsSent: sentCount,
      configured: Boolean(resend),
    });
  } catch (err) {
    return apiError(err);
  }
}
