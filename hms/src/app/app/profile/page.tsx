'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Save, UserCog } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '@/components/layout/AppShell';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { PhoneInput } from '@/components/ui/phone-input';
import { Skeleton } from '@/components/ui/skeleton';
import { fetchJson } from '@/lib/fetch-json';

interface ProfileData {
  profile: {
    id: string;
    name: string;
    email: string;
    role: string;
    phone: string;
    address: string;
    clinic: { id: string; name: string; opdHours: string } | null;
    doctor: { id: string; specialty: string; consultationFee: number; weekOffDays: string[] } | null;
  };
}

const ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: 'Super Admin',
  CLINIC_ADMIN: 'Clinic Admin',
  DOCTOR: 'Doctor',
  RECEPTIONIST: 'Receptionist',
};

export default function ProfilePage() {
  const qc = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useQuery<ProfileData>({
    queryKey: ['my-profile'],
    queryFn: () => fetchJson('/api/profile'),
  });

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [consultationFee, setConsultationFee] = useState('500');
  const [opdHours, setOpdHours] = useState('');

  useEffect(() => {
    if (!data?.profile) return;
    const p = data.profile;
    setName(p.name || '');
    setPhone(p.phone || '');
    setAddress(p.address || '');
    setSpecialty(p.doctor?.specialty || '');
    setConsultationFee(String(p.doctor?.consultationFee ?? 500));
    setOpdHours(p.clinic?.opdHours || '');
  }, [data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      fetchJson('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          phone,
          address,
          ...(data?.profile.role === 'DOCTOR'
            ? {
                specialty,
                consultationFee: Number(consultationFee) || 0,
                opdHours,
              }
            : {}),
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-profile'] });
      toast.success('Profile updated successfully');
    },
    onError: (err: Error) => toast.error(err.message || 'Could not update profile'),
  });

  const isDoctor = data?.profile.role === 'DOCTOR';

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-black/[0.08] bg-[var(--color-pure-white)]">
            <UserCog className="h-5 w-5 text-[var(--color-notion-blue)]" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-[28px] font-bold tracking-[-0.02em] text-[var(--color-charcoal)]">My Profile</h1>
            <p className="text-[14px] text-[var(--color-graphite)]">Manage your personal and clinic details</p>
          </div>
        </div>

        <Card surface="white" className="p-6">
          {isError ? (
            <div className="flex flex-wrap items-center justify-between gap-3 py-4">
              <p className="text-[14px] text-red-700">
                {error instanceof Error ? error.message : 'Unable to load your profile.'}
              </p>
              <Button size="sm" variant="subtle" onClick={() => refetch()}>
                Retry
              </Button>
            </div>
          ) : isLoading ? (
            <div className="space-y-4">
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveMutation.mutate();
              }}
              className="space-y-4"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="block text-[13px] font-medium text-[#111111]">Email (read-only)</label>
                  <Input value={data?.profile.email ?? ''} disabled />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-[13px] font-medium text-[var(--color-charcoal)]">Role (read-only)</label>
                  <Input value={ROLE_LABELS[data?.profile.role ?? ''] ?? data?.profile.role ?? ''} disabled />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[13px] font-medium text-[#111111]">Full Name</label>
                <Input value={name} onChange={(e) => setName(e.target.value)} required />
              </div>

              <div className="space-y-1.5">
                <label className="block text-[13px] font-medium text-[#111111]">Phone (10 digits)</label>
                <PhoneInput value={phone} onChange={setPhone} enableLookup={false} />
              </div>

              <div className="space-y-1.5">
                <label className="block text-[13px] font-medium text-[#111111]">Address</label>
                <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Clinic or residential address" />
              </div>

              {isDoctor && (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label className="block text-[13px] font-medium text-[#111111]">Specialization</label>
                      <Input value={specialty} onChange={(e) => setSpecialty(e.target.value)} placeholder="e.g. General Physician" />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-[13px] font-medium text-[#111111]">Consultation Fee (₹)</label>
                      <Input
                        type="number"
                        min={0}
                        max={50000}
                        value={consultationFee}
                        onChange={(e) => setConsultationFee(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-[13px] font-medium text-[var(--color-charcoal)]">Clinic Timings (single-doctor clinics)</label>
                    <Input value={opdHours} onChange={(e) => setOpdHours(e.target.value)} placeholder="9:30 AM - 1:30 PM · 5:30 PM - 8:30 PM" />
                  </div>
                </>
              )}

              <div className="pt-2">
                <Button type="submit" disabled={saveMutation.isPending} className="w-full sm:w-auto">
                  <Save className="h-4 w-4" aria-hidden="true" />
                  {saveMutation.isPending ? 'Saving…' : 'Save Profile'}
                </Button>
              </div>
            </form>
          )}
        </Card>
      </div>
    </AppShell>
  );
}
