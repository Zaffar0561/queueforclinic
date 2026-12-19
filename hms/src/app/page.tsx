import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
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
              Seamless care, from arrival to consultation.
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
            <div className="relative overflow-hidden rounded-[28px] border border-black/[0.08] bg-[var(--color-pure-white)] p-6 sm:p-8">
              <div className="pointer-events-none absolute inset-x-8 top-0 h-28 rounded-b-full bg-[var(--color-sky-tint)]/55 blur-2xl" />
              <div className="relative grid grid-cols-2 items-center gap-4">
                <div className="overflow-hidden rounded-[18px] border border-black/[0.06] bg-[var(--color-paper-warmth)]/60 p-3 animate-mascot-float">
                  <img
                    src="/illustrations/reception-empty.jpg"
                    alt="Clinic Reception"
                    className="h-44 w-full object-contain sm:h-52"
                  />
                </div>
                <div
                  className="overflow-hidden rounded-[18px] border border-black/[0.06] bg-[var(--color-paper-warmth)]/60 p-3 animate-mascot-float"
                  style={{ animationDelay: '0.7s' }}
                >
                  <div className="h-44 w-full overflow-hidden rounded-[12px] sm:h-52">
                    <img
                      src="/illustrations/doctors-empty.png"
                      alt="Medical Team"
                      className="h-full w-full scale-[1.28] object-cover object-[50%_15%]"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Minimal Quiet Footer */}
      <footer className="border-t border-black/[0.06] py-5 text-center text-[12px] text-[var(--color-stone)]">
        QueueForClinic · Modern Clinic Workspace
        <br />
        <Link href="/privacy" className="underline">Privacy</Link>
        {' · '}
        <Link href="/terms" className="underline">Terms</Link>
        {' · '}
        <Link href="/login" className="underline">Staff login</Link>
      </footer>
    </div>
  );
}
