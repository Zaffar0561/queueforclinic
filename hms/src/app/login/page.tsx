'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { signIn } from 'next-auth/react';
import { ArrowRight, Building2, Eye, EyeOff } from 'lucide-react';
import { AnimatedIcon, AnimatedIconSwap } from '@/components/ui/animated-icon';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { ChangePasswordForm } from '@/components/ChangePasswordForm';
import { isValidEmail } from '@/lib/domain';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [forgot, setForgot] = useState(false);
  useEffect(() => { fetch('/api/health').catch(() => {}); }, []); // wake Neon while typing

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading) return;
    setError('');

    const formData = new FormData(e.currentTarget);
    const rawEmail = (email || String(formData.get('email') ?? '')).trim().toLowerCase();
    const rawPassword = password || String(formData.get('password') ?? '');

    if (!isValidEmail(rawEmail)) {
      setError('Enter a valid hospital staff email address.');
      return;
    }
    if (rawPassword.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    setLoading(true);
    try {
      const res = await signIn('credentials', {
        email: rawEmail,
        password: rawPassword,
        redirect: false,
      });

      if (!res || res.error || !res.ok) {
        setError(
          res?.error === 'Configuration'
            ? 'Server connection error. Ensure database is reachable.'
            : 'Invalid email or password.'
        );
        setLoading(false);
        return;
      }

      setRedirecting(true);
      const me = await fetch('/api/permissions/me').then((r) => r.json()).catch(() => null);
      const target = me?.user?.role === 'SUPER_ADMIN' ? '/superadmin' : '/app/dashboard';
      window.location.assign(target); // hard nav: router.refresh() raced and bounced back to /login
    } catch {
      setError('Unable to sign in right now. Please try again.');
      setLoading(false);
      setRedirecting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col justify-between bg-[var(--color-paper-warmth)] px-4 py-8 text-[var(--color-charcoal)]">
      {/* Minimal Top Bar */}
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
          href="/track"
          className="text-[13px] font-medium text-[var(--color-graphite)] transition hover:text-[var(--color-ink-black)]"
        >
          Live Queue Board →
        </Link>
      </header>

      {/* Centered Apple / Frappe Minimal Sign-In */}
      <main className="mx-auto w-full max-w-[380px] py-12">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-[12px] border border-black/[0.08] bg-[var(--color-paper-warmth)] shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
            <AnimatedIcon
              icon={Building2}
              motion="hover-scale"
              className="h-5 w-5 text-[var(--color-notion-blue)]"
              aria-hidden="true"
            />
          </div>
          <h1 className="text-[26px] font-semibold tracking-[-0.025em] text-[var(--color-ink-black)]">
            Sign in to QueueForClinic
          </h1>
          <p className="mt-1.5 text-[14px] text-[var(--color-graphite)]">
            Direct workspace sign-in for all hospitals &amp; Super Admin
          </p>
        </div>

        {forgot ? (
          <div className="space-y-4">
            <ChangePasswordForm mode="forgot" onDone={() => setForgot(false)} />
            <button type="button" onClick={() => setForgot(false)} className="w-full text-center text-[13px] font-medium text-[var(--color-graphite)] cursor-pointer">
              ← Back to sign in
            </button>
          </div>
        ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="login-email"
              className="block text-[13px] font-medium text-[var(--color-charcoal)]"
            >
              Work Email
            </label>
            <Input
              id="login-email"
              name="email"
              type="email"
              autoFocus
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@hospital.hms"
              className="h-11 bg-[var(--color-pure-white)]"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="login-password"
              className="block text-[13px] font-medium text-[var(--color-charcoal)]"
            >
              Password
            </label>
            <div className="relative">
              <Input
                id="login-password"
                name="password"
                type={showPass ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="h-11 bg-[var(--color-pure-white)] pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                aria-label={showPass ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-2 inline-flex h-7 w-7 items-center justify-center rounded text-[var(--color-stone)] transition hover:text-[var(--color-charcoal)] cursor-pointer"
              >
                <AnimatedIconSwap
                  active={showPass}
                  iconA={Eye}
                  iconB={EyeOff}
                  className="h-4 w-4"
                />
              </button>
            </div>
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-[8px] bg-[#e32d14]/10 px-3 py-2 text-[13px] font-medium text-[var(--color-vermillion)]"
            >
              {error}
            </p>
          )}

          <Button
            type="submit"
            className="h-11 w-full text-[14px] font-semibold"
            disabled={loading}
          >
            {redirecting ? 'Opening workspace…' : loading ? 'Signing in…' : 'Continue'}
            <AnimatedIcon icon={ArrowRight} motion="hover-nudge" className="h-4 w-4" />
          </Button>
        </form>
        )}

        {!forgot && (
          <p className="mt-6 text-center text-[12px] text-[var(--color-stone)]">
            Automatically routes you to your hospital&apos;s OPD workspace.
            <br />
            <button type="button" onClick={() => setForgot(true)} className="font-medium text-[var(--color-notion-blue)] cursor-pointer">
              Forgot password? Get a code on email
            </button>
          </p>
        )}
      </main>

      <footer className="text-center text-[12px] text-[var(--color-stone)]">
        QueueForClinic · Multi-Hospital OPD
        <br />
        <Link href="/privacy" className="underline">Privacy</Link>
        {' · '}
        <Link href="/terms" className="underline">Terms</Link>
      </footer>
    </div>
  );
}
