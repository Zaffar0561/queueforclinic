import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { isClinicPaused } from '@/lib/domain';
import { subscribeClinicEvents } from '@/lib/events';
import { checkSharedRateLimit, getClientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const ip = getClientIp(req.headers);
  const rl = await checkSharedRateLimit(`pub-sse:${ip}`, 30, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: 'Too many stream connections. Please retry shortly.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  const slug = req.nextUrl.searchParams.get('slug') || '';
  if (!slug) {
    return NextResponse.json({ error: 'Clinic slug is required' }, { status: 400 });
  }

  const clinic = await db.clinic.findUnique({
    where: { slug },
    select: { id: true, status: true, renewsAt: true, graceDays: true },
  });

  if (!clinic || isClinicPaused(clinic)) {
    return NextResponse.json({ error: 'Clinic queue unavailable' }, { status: 404 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(': connected\n\n'));

      const unsubscribe = subscribeClinicEvents(clinic.id, (payload) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: payload.type, ts: payload.ts })}\n\n`));
        } catch {
          // stream closed
        }
      });

      const heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': ping\n\n'));
        } catch {
          clearInterval(heartbeat);
        }
      }, 20_000);

      req.signal.addEventListener('abort', () => {
        clearInterval(heartbeat);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // already closed
        }
      });
    },
  });

  return new NextResponse(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
