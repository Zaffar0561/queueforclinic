import Link from 'next/link';
import { Activity, ArrowRight, CalendarCheck, Stethoscope, Users } from 'lucide-react';
import { AnimatedIcon } from '@/components/ui/animated-icon';
import { buttonVariants } from '@/components/ui/button';

export default function HomePage() {
  return (
    <div className="flex min-h-screen flex-col bg-[var(--color-paper-warmth)] text-[var(--color-charcoal)]">
      {/* Minimal Apple-style Top Bar */}
      <header className="sticky top-0 z-40 h-16 border-b border-black/[0.06] bg-[var(--color-pure-white)]/85 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-[1160px] items-center justify-between gap-3 px-4 sm:px-8">
          <Link
            href="/"
            className="flex items-center gap-2 text-[15px] font-semibold tracking-[-0.015em] text-[var(--color-ink-black)]"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--color-notion-blue)] text-[12px] font-bold text-white">
              QF
            </span>
            QueueForClinic
          </Link>
          <div className="flex items-center gap-4 text-[13px] font-medium">
            <Link
              href="/track"
              className="whitespace-nowrap text-[var(--color-graphite)] transition hover:text-[var(--color-ink-black)]"
            >
              Live Board
            </Link>
            <Link href="/login" className={buttonVariants({ size: 'sm' })}>
              Sign in
            </Link>
          </div>
        </div>
      </header>

      {/* Apple-Standard Split Editorial Hero */}
      <main className="mx-auto flex w-full max-w-[1160px] flex-1 items-center px-4 py-12 sm:px-8 lg:py-16">
        <div className="grid w-full items-center gap-10 lg:grid-cols-12 lg:gap-14">
          {/* Left: Calm Editorial Copy & Primary CTA */}
          <div className="animate-reveal-mask space-y-6 text-center lg:col-span-6 lg:text-left">
            <div className="inline-flex items-center gap-2 rounded-full border border-black/[0.08] bg-[var(--color-pure-white)] px-3.5 py-1 text-[12px] font-medium text-[var(--color-graphite)]">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse-soft" />
              Clinic Care Platform
            </div>

            <h1 className="text-[42px] font-semibold leading-[1.05] tracking-[-0.035em] text-[var(--color-ink-black)] sm:text-[58px]">
              Calm queue care, from arrival to consultation.
            </h1>

            <p className="mx-auto max-w-[440px] text-[17px] leading-[1.6] text-[var(--color-graphite)] lg:mx-0">
              A calm, unified workspace built for modern clinics, doctors, and patients.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2 lg:justify-start">
              <Link href="/login" className={buttonVariants({ size: 'lg', className: 'px-7' })}>
                Sign in to Workspace
                <AnimatedIcon icon={ArrowRight} motion="hover-nudge" className="h-4 w-4" />
              </Link>
              <Link
                href="/track"
                className={buttonVariants({ variant: 'subtle', size: 'lg', className: 'px-7' })}
              >
                View Live Queue
              </Link>
            </div>
          </div>

          {/* Right: Clean Animated Hospital Team Stage */}
          <div
            className="animate-reveal-mask lg:col-span-6"
            style={{ animationDelay: '90ms' }}
          >
            <div className="relative overflow-hidden rounded-[20px] border border-black/[0.08] bg-[var(--color-pure-white)] p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:p-8">
              <div className="relative grid grid-cols-2 gap-3.5">
                <div className="group rounded-[14px] border border-black/[0.07] bg-[var(--color-paper-warmth)] p-4">
                  <div className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-black/[0.08] bg-white">
                    <AnimatedIcon icon={Users} motion="hover-scale" className="h-5 w-5 text-[var(--color-notion-blue)]" aria-hidden="true" />
                  </div>
                  <p className="mt-3 text-[13px] font-semibold text-[var(--color-ink-black)]">Reception Desk</p>
                  <p className="mt-0.5 text-[12px] text-[var(--color-graphite)]">Walk-in &amp; QR token intake</p>
                </div>
                <div className="group rounded-[14px] border border-black/[0.07] bg-[var(--color-paper-warmth)] p-4">
                  <div className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-black/[0.08] bg-white">
                    <AnimatedIcon icon={Stethoscope} motion="hover-scale" className="h-5 w-5 text-[var(--color-notion-blue)]" aria-hidden="true" />
                  </div>
                  <p className="mt-3 text-[13px] font-semibold text-[var(--color-ink-black)]">Doctor Console</p>
                  <p className="mt-0.5 text-[12px] text-[var(--color-graphite)]">One-tap call next &amp; notes</p>
                </div>
                <div className="group rounded-[14px] border border-black/[0.07] bg-[var(--color-paper-warmth)] p-4">
                  <div className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-black/[0.08] bg-white">
                    <AnimatedIcon icon={Activity} motion="pulse" className="h-5 w-5 text-emerald-600" aria-hidden="true" />
                  </div>
                  <p className="mt-3 text-[13px] font-semibold text-[var(--color-ink-black)]">Live Queue</p>
                  <p className="mt-0.5 text-[12px] text-[var(--color-graphite)]">Real-time SSE token board</p>
                </div>
                <div className="group rounded-[14px] border border-black/[0.07] bg-[var(--color-paper-warmth)] p-4">
                  <div className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-black/[0.08] bg-white">
                    <AnimatedIcon icon={CalendarCheck} motion="hover-scale" className="h-5 w-5 text-[var(--color-notion-blue)]" aria-hidden="true" />
                  </div>
                  <p className="mt-3 text-[13px] font-semibold text-[var(--color-ink-black)]">OPD Billing</p>
                  <p className="mt-0.5 text-[12px] text-[var(--color-graphite)]">UPI, cash &amp; PDF invoices</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Minimal Quiet Footer */}
      <footer className="border-t border-black/[0.06] py-5 text-center text-[12px] text-[var(--color-stone)]">
        QueueForClinic · Modern Clinic Workspace
        {' · '}
        <Link href="/privacy" className="underline hover:text-[var(--color-charcoal)]">Privacy</Link>
        {' · '}
        <Link href="/terms" className="underline hover:text-[var(--color-charcoal)]">Terms</Link>
      </footer>
    </div>
  );
}
