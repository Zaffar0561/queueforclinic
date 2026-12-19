import { NextResponse } from 'next/server';
import { Resend } from 'resend';
import { db } from '@/lib/db';
import { requireTenantSession } from '@/lib/guard';
import { apiError } from '@/lib/http';

export async function POST() {
  try {
    const { clinicId } = await requireTenantSession('OPD_QUEUE', 'canUpdate');
    const clinic = await db.clinic.findUniqueOrThrow({
      where: { id: clinicId },
      select: { name: true, timezone: true },
    });

    const dateKey = new Date().toLocaleDateString('en-CA', {
      timeZone: clinic.timezone || 'Asia/Kolkata',
    });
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
            `<li>#${t.tokenNumber} (${t.shift}) — ${t.patient.name} (${t.patient.phone})</li>`
        )
        .join('');

      await resend.emails.send({
        from: fromEmail,
        to: email,
        subject: `${clinic.name} · End-of-Day OPD Summary (${dateKey})`,
        html: `
          <h2>End-of-Day OPD Summary · ${dateKey}</h2>
          <p>Dr. ${doc.name}, you attended <strong>${docTokens.length}</strong> patient(s) today at ${clinic.name}.</p>
          ${docTokens.length > 0 ? `<ul>${rows}</ul>` : '<p>No completed consultations recorded today.</p>'}
        `,
      });
      sentCount += 1;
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
