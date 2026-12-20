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
      const target = Array.isArray(err.meta?.target)
        ? err.meta.target.join(',')
        : String(err.meta?.target ?? '');
      if (target.includes('email')) {
        return NextResponse.json({ error: 'That email is already used by another login. Use a different email.' }, { status: 409 });
      }
      if (target.includes('slug')) {
        return NextResponse.json({ error: 'That clinic URL slug is already taken.' }, { status: 409 });
      }
      if (target.includes('phone')) {
        return NextResponse.json({ error: 'A record with this mobile number already exists.' }, { status: 409 });
      }
      return NextResponse.json({ error: 'A conflicting record already exists. Please retry.' }, { status: 409 });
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
