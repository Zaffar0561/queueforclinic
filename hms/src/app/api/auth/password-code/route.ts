import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { auth, type SessionUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { sendPasswordCodeEmail } from '@/lib/email';
import { apiError } from '@/lib/http';
import {
  generatePasswordCode,
  hashPasswordCode,
  isPasswordCodeExpired,
  passwordCodeMatches,
  PASSWORD_CODE_MAX_ATTEMPTS,
  PASSWORD_CODE_TTL_MS,
} from '@/lib/password-reset';
import { checkSharedRateLimit, getClientIp } from '@/lib/rate-limit';

const requestSchema = z.object({
  action: z.literal('request'),
  email: z.string().email().optional(),
});
const resetSchema = z.object({
  action: z.literal('reset'),
  email: z.string().email().optional(),
  code: z.string().regex(/^\d{6}$/),
  newPassword: z.string().min(8).max(72),
});

const EMAIL_NOT_SET_UP =
  'Email sending is not set up yet, so no code was sent. Ask your Super Admin to reset your password.';

async function sessionUserId(): Promise<string | null> {
  const session = await auth().catch(() => null);
  const u = session?.user as unknown as SessionUser | undefined;
  return u?.id ? u.id : null;
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const ip = getClientIp(req.headers);
    const loggedInId = await sessionUserId();

    if (body?.action === 'request') {
      const parsed = requestSchema.safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: 'Enter a valid email.' }, { status: 400 });
      const email = parsed.data.email?.toLowerCase().trim();

      const [byIp, byEmail] = await Promise.all([
        checkSharedRateLimit(`pwcode-req-ip:${ip}`, 10, 15 * 60_000),
        checkSharedRateLimit(`pwcode-req:${loggedInId ?? email ?? ip}`, 3, 15 * 60_000),
      ]);
      if (!byIp.ok || !byEmail.ok) {
        return NextResponse.json(
          { error: 'Too many code requests. Wait a few minutes and try again.' },
          { status: 429 }
        );
      }

      if (!process.env.RESEND_API_KEY) {
        return NextResponse.json({ error: EMAIL_NOT_SET_UP, emailConfigured: false }, { status: 503 });
      }

      const user = loggedInId
        ? await db.user.findUnique({ where: { id: loggedInId } })
        : email
          ? await db.user.findUnique({ where: { email } })
          : null;

      if (user?.isActive) {
        const code = generatePasswordCode();
        await db.passwordResetCode.upsert({
          where: { userId: user.id },
          create: {
            userId: user.id,
            codeHash: hashPasswordCode(user.id, code),
            expiresAt: new Date(Date.now() + PASSWORD_CODE_TTL_MS),
          },
          update: {
            codeHash: hashPasswordCode(user.id, code),
            attempts: 0,
            expiresAt: new Date(Date.now() + PASSWORD_CODE_TTL_MS),
          },
        });
        const result = await sendPasswordCodeEmail({ to: user.email, recipientName: user.name, code });
        if (!result.sent) {
          await db.passwordResetCode.deleteMany({ where: { userId: user.id } }).catch(() => undefined);
          return NextResponse.json(
            { error: 'Could not send the code email. Try again in a few minutes.' },
            { status: 502 }
          );
        }
      }

      // Generic for forgot-password so account existence is not revealed.
      return NextResponse.json({
        ok: true,
        message: loggedInId
          ? 'Code sent to your email. It expires in 10 minutes.'
          : 'If that email has an account, a code has been sent. It expires in 10 minutes.',
      });
    }

    if (body?.action === 'reset') {
      const parsed = resetSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: 'Enter the 6-digit code and a new password of at least 8 characters.' },
          { status: 400 }
        );
      }
      const email = parsed.data.email?.toLowerCase().trim();
      const rl = await checkSharedRateLimit(`pwcode-reset:${loggedInId ?? email ?? ip}:${ip}`, 10, 15 * 60_000);
      if (!rl.ok) {
        return NextResponse.json({ error: 'Too many attempts. Wait a few minutes.' }, { status: 429 });
      }

      const user = loggedInId
        ? await db.user.findUnique({ where: { id: loggedInId }, include: { passwordResetCode: true } })
        : email
          ? await db.user.findUnique({ where: { email }, include: { passwordResetCode: true } })
          : null;
      const record = user?.passwordResetCode;
      const invalid = NextResponse.json(
        { error: 'That code is wrong or expired. Request a new code.' },
        { status: 400 }
      );
      if (!user?.isActive || !record) return invalid;
      if (isPasswordCodeExpired(record.expiresAt) || record.attempts >= PASSWORD_CODE_MAX_ATTEMPTS) {
        await db.passwordResetCode.deleteMany({ where: { userId: user.id } }).catch(() => undefined);
        return invalid;
      }
      if (!passwordCodeMatches(user.id, parsed.data.code, record.codeHash)) {
        // Atomic conditional increment: concurrent guesses cannot pass the cap.
        await db.passwordResetCode.updateMany({
          where: {
            userId: user.id,
            codeHash: record.codeHash,
            attempts: { lt: PASSWORD_CODE_MAX_ATTEMPTS },
            expiresAt: { gt: new Date() },
          },
          data: { attempts: { increment: 1 } },
        });
        return invalid;
      }

      const passwordHash = await bcrypt.hash(parsed.data.newPassword, 10);
      try {
        await db.$transaction(async (tx) => {
          // Single-use claim: only the request that deletes the code may reset.
          const claimed = await tx.passwordResetCode.deleteMany({
            where: {
              userId: user.id,
              codeHash: record.codeHash,
              attempts: { lt: PASSWORD_CODE_MAX_ATTEMPTS },
              expiresAt: { gt: new Date() },
            },
          });
          if (claimed.count !== 1) throw new Error('code already used');
          await tx.user.update({ where: { id: user.id }, data: { passwordHash } });
        });
      } catch {
        return invalid;
      }
      return NextResponse.json({ ok: true, message: 'Password changed. Sign in with your new password.' });
    }

    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  } catch (err) {
    return apiError(err);
  }
}
