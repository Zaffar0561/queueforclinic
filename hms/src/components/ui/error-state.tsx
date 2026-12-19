'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Home, RefreshCw, SearchX, ShieldAlert } from 'lucide-react';
import { AnimatedIcon } from '@/components/ui/animated-icon';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

export interface ErrorStateViewProps {
  code: string;
  title: string;
  description: string;
  mood?: 'wave' | 'calm' | 'search' | 'celebrate';
  digest?: string;
  primaryHref?: string;
  primaryLabel?: string;
  secondaryHref?: string;
  secondaryLabel?: string;
  onRetry?: () => void;
  showBack?: boolean;
  compact?: boolean;
}

export function ErrorStateView({
  code,
  title,
  description,
  digest,
  primaryHref = '/',
  primaryLabel = 'Back to Home',
  secondaryHref = '/track',
  secondaryLabel = 'Live Queue Board',
  onRetry,
  showBack = true,
  compact = false,
}: ErrorStateViewProps) {
  const router = useRouter();

  const content = (
    <Card
      surface="white"
      className="mx-auto w-full max-w-[460px] p-7 text-center shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:p-9"
    >
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-[12px] border border-black/[0.08] bg-[var(--color-paper-warmth)]">
        <AnimatedIcon
          icon={code === '404' ? SearchX : ShieldAlert}
          motion="pop"
          className="h-5 w-5 text-[var(--color-notion-blue)]"
          aria-hidden="true"
        />
      </div>

      <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-sky-tint)] px-3 py-1 text-[12px] font-semibold tracking-wide text-[var(--color-notion-blue)] tabular-nums">
        {code !== '404' && <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />}
        <span>Error {code}</span>
      </div>

      <h1 className="mt-3 text-[24px] font-bold tracking-[-0.025em] text-[var(--color-ink-black)] text-balance">
        {title}
      </h1>

      <p className="mt-2 text-[14px] leading-relaxed text-[var(--color-graphite)] text-pretty">
        {description}
      </p>

      {digest ? (
        <p className="mt-3 text-[11px] text-[var(--color-stone)] tabular-nums">
          Reference ID: <code className="rounded bg-[var(--color-paper-warmth)] px-1.5 py-0.5">{digest}</code>
        </p>
      ) : null}

      <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
        {onRetry ? (
          <Button type="button" onClick={onRetry} className="h-11 px-5 text-[14px] font-semibold">
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Try Again
          </Button>
        ) : (
          <Link href={primaryHref} className={buttonVariants({ className: 'h-11 px-5 text-[14px] font-semibold' })}>
            <Home className="h-4 w-4" aria-hidden="true" />
            {primaryLabel}
          </Link>
        )}

        {onRetry ? (
          <Link
            href={primaryHref}
            className={buttonVariants({ variant: 'subtle', className: 'h-11 px-5 text-[14px] font-medium' })}
          >
            <Home className="h-4 w-4" aria-hidden="true" />
            {primaryLabel}
          </Link>
        ) : showBack ? (
          <Button
            type="button"
            variant="subtle"
            onClick={() => router.back()}
            className="h-11 px-5 text-[14px] font-medium"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Go Back
          </Button>
        ) : null}
      </div>

      {secondaryHref && secondaryLabel ? (
        <div className="mt-5 border-t border-black/[0.06] pt-4">
          <Link
            href={secondaryHref}
            className="text-[13px] font-medium text-[var(--color-notion-blue)] transition hover:underline"
          >
            {secondaryLabel} →
          </Link>
        </div>
      ) : null}
    </Card>
  );

  if (compact) {
    return <div className="flex min-h-[65vh] items-center justify-center px-4 py-10">{content}</div>;
  }

  return (
    <div className="flex min-h-screen flex-col justify-between bg-[var(--color-paper-warmth)] px-4 py-8 text-[var(--color-charcoal)]">
      <header className="mx-auto flex w-full max-w-[1080px] items-center justify-between">
        <Link
          href="/"
          className="flex items-center gap-2 text-[15px] font-semibold tracking-[-0.015em] text-[var(--color-ink-black)]"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--color-notion-blue)] text-[12px] font-bold text-white">
            QF
          </span>
          QueueForClinic
        </Link>
        <Link
          href="/login"
          className="text-[13px] font-medium text-[var(--color-graphite)] transition hover:text-[var(--color-ink-black)]"
        >
          Staff Sign In →
        </Link>
      </header>

      <main className="my-auto py-10">{content}</main>

      <footer className="text-center text-[12px] text-[var(--color-stone)]">
        QueueForClinic · Multi-Hospital OPD
      </footer>
    </div>
  );
}
