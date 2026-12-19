'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';

/** mode=logged-in: code goes to session user's email. mode=forgot: user types email. */
export function ChangePasswordForm({ mode, onDone }: { mode: 'logged-in' | 'forgot'; onDone?: () => void }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function post(payload: Record<string, unknown>) {
    const res = await fetch('/api/auth/password-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(typeof data?.error === 'string' ? data.error : 'Something went wrong. Try again.');
    return data;
  }

  async function requestCode() {
    if (busy) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const data = await post({ action: 'request', ...(mode === 'forgot' ? { email: email.trim().toLowerCase() } : {}) });
      setSent(true);
      setMessage(data?.message ?? 'Code sent. It expires in 10 minutes.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send code.');
    } finally { setBusy(false); }
  }

  async function reset() {
    if (busy) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const data = await post({
        action: 'reset',
        ...(mode === 'forgot' ? { email: email.trim().toLowerCase() } : {}),
        code: code.trim(),
        newPassword,
      });
      setMessage(data?.message ?? 'Password changed.');
      setCode(''); setNewPassword(''); setSent(false);
      onDone?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not change password.');
    } finally { setBusy(false); }
  }

  return (
    <div className="space-y-4">
      {mode === 'forgot' && (
        <div className="space-y-1.5">
          <label className="block text-[13px] font-medium">Your login email</label>
          <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@hospital.com" className="h-11 bg-[var(--color-pure-white)]" />
        </div>
      )}
      <Button type="button" variant={sent ? 'subtle' : undefined} className="h-11 w-full text-[14px] font-semibold" disabled={busy || (mode === 'forgot' && !email.includes('@'))} onClick={requestCode}>
        {busy && !sent ? 'Sending code…' : sent ? 'Send a new code' : 'Send code to my email'}
      </Button>
      {sent && (
        <>
          <div className="space-y-1.5">
            <label className="block text-[13px] font-medium">6-digit code from email</label>
            <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="123456" className="h-11 bg-[var(--color-pure-white)] text-center text-[18px] tracking-[6px]" />
          </div>
          <div className="space-y-1.5">
            <label className="block text-[13px] font-medium">New password (min 8 characters)</label>
            <PasswordInput autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="••••••••" className="h-11 bg-[var(--color-pure-white)]" />
          </div>
          <Button type="button" className="h-11 w-full text-[14px] font-semibold" disabled={busy || code.length !== 6 || newPassword.length < 8} onClick={reset}>
            {busy ? 'Changing…' : 'Change password'}
          </Button>
        </>
      )}
      {message && <p role="status" className="rounded-[8px] bg-emerald-500/10 px-3 py-2 text-[13px] font-medium text-emerald-700">{message}</p>}
      {error && <p role="alert" className="rounded-[8px] bg-[#e32d14]/10 px-3 py-2 text-[13px] font-medium text-[var(--color-vermillion)]">{error}</p>}
    </div>
  );
}
