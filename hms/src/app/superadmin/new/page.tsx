'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { ArrowLeft, Copy, Plus, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '@/components/layout/AppShell';
import { AnimatedIcon } from '@/components/ui/animated-icon';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { isValidPhone10 } from '@/lib/domain';
import { fetchJson } from '@/lib/fetch-json';

interface QuickCreateResult {
  clinic?: { name?: string };
  copyMessage?: string;
}

export default function AddHospitalPage() {
  const qc = useQueryClient();
  const [copyMessage, setCopyMessage] = useState('');
  const [quick, setQuick] = useState({
    name: '',
    city: '',
    address: '',
    doctorName: '',
    doctorSpecialty: 'General Physician',
    morningStart: '09:30',
    morningEnd: '13:00',
    eveningEnabled: true,
    eveningStart: '17:30',
    eveningEnd: '20:30',
    doctorFee: 500,
    doctorEmail: '',
    receptionistName: '',
    receptionistEmail: '',
    whatsappNumber: '',
    brandColor: '#2383E2',
    logoUrl: '',
    plan: 'BASIC' as 'BASIC' | 'PRO' | 'ULTRA',
  });

  const handleLogoFile = (file: File | null) => {
    if (!file) return;
    if (file.size > 512 * 1024) {
      toast.error('Logo file must be under 512 KB');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setQuick((prev) => ({ ...prev, logoUrl: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const quickMutation = useMutation({
    mutationFn: () =>
      fetchJson<QuickCreateResult>('/api/superadmin/clinics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...quick,
          opdHours: quick.eveningEnabled
            ? `${quick.morningStart}–${quick.morningEnd} · ${quick.eveningStart}–${quick.eveningEnd}`
            : `${quick.morningStart}–${quick.morningEnd}`,
        }),
      }),
    onSuccess: (res) => {
      toast.success(`Created ${res.clinic?.name ?? 'hospital'} and staff logins`);
      if (res.copyMessage) setCopyMessage(res.copyMessage);
      void qc.invalidateQueries({ queryKey: ['superadmin-clinics'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <AppShell>
      <div className="mx-auto max-w-[960px] space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-[13px] text-[var(--color-stone)]">
              Super Admin Control Plane · Onboarding
            </p>
            <h1 className="text-[28px] font-semibold tracking-[-0.02em] text-[var(--color-ink-black)]">
              Add Hospital &amp; Staff
            </h1>
          </div>
          <Link href="/superadmin" className={buttonVariants({ variant: 'outline' })}>
            <AnimatedIcon icon={ArrowLeft} motion="hover-nudge" className="h-4 w-4" />
            Back to Hospitals
          </Link>
        </div>

        <Card surface="white" className="space-y-4 p-6">
          <div>
            <h2 className="text-[17px] font-semibold text-[var(--color-ink-black)]">
              Create clinic (superadmin only)
            </h2>
            <p className="mt-1 text-[13px] text-[var(--color-graphite)]">
              Fill hospital details. One submit creates Doctor/Admin + Receptionist logins and the public booking link. Basic/Pro use wa.me without payment; Ultra toggles are managed per clinic.
            </p>
          </div>

          <form
            className="grid gap-3 sm:grid-cols-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (quick.whatsappNumber && !isValidPhone10(quick.whatsappNumber)) {
                toast.error('Enter a valid Indian WhatsApp number (10 digits starting 6, 7, 8 or 9)');
                return;
              }
              quickMutation.mutate();
            }}
          >
            <Input
              placeholder="Clinic name *"
              value={quick.name}
              onChange={(e) => setQuick({ ...quick, name: e.target.value })}
              required
            />
            <Input
              placeholder="City"
              value={quick.city}
              onChange={(e) => setQuick({ ...quick, city: e.target.value })}
            />
            <Input
              placeholder="Address"
              value={quick.address}
              onChange={(e) => setQuick({ ...quick, address: e.target.value })}
            />
            <Input
              placeholder="Doctor name *"
              value={quick.doctorName}
              onChange={(e) => setQuick({ ...quick, doctorName: e.target.value })}
              required
            />
            <Input
              placeholder="Speciality"
              value={quick.doctorSpecialty}
              onChange={(e) => setQuick({ ...quick, doctorSpecialty: e.target.value })}
            />
            <label className="grid gap-1 text-[12px] text-[var(--color-graphite)]">
              Morning start
              <Input
                type="time"
                value={quick.morningStart}
                onChange={(e) => setQuick({ ...quick, morningStart: e.target.value })}
                required
              />
            </label>
            <label className="grid gap-1 text-[12px] text-[var(--color-graphite)]">
              Morning end
              <Input
                type="time"
                value={quick.morningEnd}
                onChange={(e) => setQuick({ ...quick, morningEnd: e.target.value })}
                required
              />
            </label>
            <label className="flex items-center gap-2 text-[13px]">
              <Switch
                checked={quick.eveningEnabled}
                onCheckedChange={(v) => setQuick({ ...quick, eveningEnabled: v })}
              />
              Evening shift
            </label>
            {quick.eveningEnabled && (
              <>
                <label className="grid gap-1 text-[12px] text-[var(--color-graphite)]">
                  Evening start
                  <Input
                    type="time"
                    value={quick.eveningStart}
                    onChange={(e) => setQuick({ ...quick, eveningStart: e.target.value })}
                    required
                  />
                </label>
                <label className="grid gap-1 text-[12px] text-[var(--color-graphite)]">
                  Evening end
                  <Input
                    type="time"
                    value={quick.eveningEnd}
                    onChange={(e) => setQuick({ ...quick, eveningEnd: e.target.value })}
                    required
                  />
                </label>
              </>
            )}
            <Input
              type="number"
              placeholder="Fee ₹"
              value={quick.doctorFee}
              onChange={(e) => setQuick({ ...quick, doctorFee: Number(e.target.value) })}
            />
            <Input
              type="email"
              placeholder="Doctor email *"
              value={quick.doctorEmail}
              onChange={(e) => setQuick({ ...quick, doctorEmail: e.target.value })}
              required
            />
            <Input
              placeholder="Receptionist name *"
              value={quick.receptionistName}
              onChange={(e) => setQuick({ ...quick, receptionistName: e.target.value })}
              required
            />
            <Input
              type="email"
              placeholder="Receptionist email *"
              value={quick.receptionistEmail}
              onChange={(e) => setQuick({ ...quick, receptionistEmail: e.target.value })}
              required
            />
            <Input
              type="tel"
              inputMode="numeric"
              placeholder="WhatsApp 10-digit (6-9)"
              value={quick.whatsappNumber}
              onChange={(e) =>
                setQuick({ ...quick, whatsappNumber: e.target.value.replace(/\D/g, '').slice(-10) })
              }
            />
            <select
              aria-label="Plan"
              className="h-10 rounded-[8px] border border-black/[0.12] bg-white px-3 text-[14px]"
              value={quick.plan}
              onChange={(e) => setQuick({ ...quick, plan: e.target.value as typeof quick.plan })}
            >
              <option value="BASIC">Basic · ₹2,499/mo</option>
              <option value="PRO">Pro · ₹4,999/mo</option>
              <option value="ULTRA">Ultra · ₹8,999/mo</option>
            </select>
            <label className="grid gap-1 text-[12px] text-[var(--color-graphite)]">
              Brand Color
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label="Brand color picker"
                  value={quick.brandColor}
                  onChange={(e) => setQuick({ ...quick, brandColor: e.target.value })}
                  className="h-10 w-12 cursor-pointer rounded-[8px] border border-black/[0.12] bg-white p-1"
                />
                <Input
                  placeholder="#2383E2"
                  value={quick.brandColor}
                  onChange={(e) => setQuick({ ...quick, brandColor: e.target.value })}
                />
              </div>
            </label>
            <label className="grid gap-1 text-[12px] text-[var(--color-graphite)] sm:col-span-2">
              Hospital Logo (Upload or URL)
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[8px] border border-black/[0.12] bg-white px-3 text-[13px] font-medium text-[var(--color-ink-black)] hover:bg-[var(--color-paper-warmth)]">
                  <AnimatedIcon icon={Upload} className="h-4 w-4" />
                  Upload Logo
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleLogoFile(e.target.files?.[0] ?? null)}
                  />
                </label>
                <Input
                  className="flex-1"
                  placeholder="https://... or uploaded image"
                  value={quick.logoUrl}
                  onChange={(e) => setQuick({ ...quick, logoUrl: e.target.value })}
                />
              </div>
            </label>
            <Button type="submit" disabled={quickMutation.isPending} className="sm:col-span-3">
              <AnimatedIcon icon={Plus} className="h-4 w-4" />
              {quickMutation.isPending ? 'Creating…' : 'Create clinic + logins'}
            </Button>
          </form>

          {copyMessage && (
            <div className="space-y-2 border-t border-black/[0.06] pt-4">
              <textarea
                readOnly
                value={copyMessage}
                rows={10}
                className="w-full rounded-[10px] border border-black/[0.1] p-3 text-[13px]"
                aria-label="Message to send doctor"
              />
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  void navigator.clipboard.writeText(copyMessage);
                  toast.success('Copied');
                }}
              >
                <AnimatedIcon icon={Copy} className="h-4 w-4" />
                Copy message for doctor
              </Button>
            </div>
          )}
        </Card>
      </div>
    </AppShell>
  );
}
