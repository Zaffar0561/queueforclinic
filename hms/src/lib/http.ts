import { Prisma } from '@prisma/client';
import { NextResponse } from 'next/server';
import { AuthError } from '@/lib/guard';
import { QueueError } from '@/lib/queue';
import { reportError } from '@/lib/monitor';

export function apiError(err: unknown) {
  if (err instanceof AuthError || err instanceof QueueError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      return NextResponse.json({ error: 'That email is already used by another login. Use a different email.' }, { status: 409 });
    }
    if (err.code === 'P2025') {
      return NextResponse.json({ error: 'Requested record was not found.' }, { status: 404 });
    }
    if (err.code === 'P2003') {
      return NextResponse.json(
        { error: 'Operation blocked because related financial or queue records exist.' },
        { status: 409 }
      );
    }
  }
  reportError(err, 'api');
  return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
}
