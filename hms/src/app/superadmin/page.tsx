'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Building2, KeyRound, Mail, Plus, Power, RefreshCw, ShieldCheck, Trash2, Upload, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { validateEmailSyntax } from '@/lib/email-validator';
import { AppShell } from '@/components/layout/AppShell';
import { AnimatedIcon } from '@/components/ui/animated-icon';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { TableRowsSkeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  DEFAULT_SHIFT_TIMINGS,
  isValidEmail,
  isValidPhone10,
  isValidSlug,
  isValidUpiId,
  MODULE_CATALOG,
  PLAN_ENTITLEMENTS,
  RECEPTIONIST_PRESETS,
  type ModulePermissionInput,
} from '@/lib/domain';

const SPECIALTY_OPTIONS = [
  'General Physician',
  'General Medicine',
  'Pediatrics',
  'Dermatology',
  'Orthopedics',
  'Gynecology',
  'ENT',
  'Cardiology',
  'Dental',
] as const;

const FEE_PRESETS = [300, 400, 500, 600, 800, 1000] as const;
const DURATION_OPTIONS = [5, 10, 15, 20, 30] as const;
const ACCENT_SWATCHES = ['#0075de', '#0f766e', '#2563eb', '#7c3aed', '#db2777', '#ea580c'] as const;

interface StaffRow {
  id: string;
  name: string;
  email: string;
  role: 'CLINIC_ADMIN' | 'DOCTOR' | 'RECEPTIONIST';
  isActive: boolean;
  userPermissions: Array<{
    moduleKey: string;
    canRead: boolean;
    canCreate: boolean;
    canUpdate: boolean;
    canDelete: boolean;
  }>;
}

interface ClinicRow {
  id: string;
  slug: string;
  name: string;
  phone: string;
  address: string;
  tagline: string;
  logoUrl: string;
  brandColor: string;
  upiId: string;
  city?: string;
  paymentGatewayEnabled?: boolean;
  whatsappCloudApiEnabled?: boolean;
  plan: 'BASIC' | 'PRO' | 'ULTRA';
  status: 'ACTIVE' | 'SUSPENDED';
  renewsAt: string;
  modules: Array<{ moduleKey: string; enabled: boolean }>;
  doctors: Array<{ id: string; name: string; specialty: string; consultationFee: number; doctorState: string }>;
  users: StaffRow[];
  _count: { doctors: number; patients: number; queueTokens: number; users: number; invoices: number };
}

interface ReceptionistDraft {
  name: string;
  email: string;
  password: string;
  preset: 'SENIOR_RECEPTIONIST' | 'FRONT_DESK' | 'BILLING_DESK';
  showMatrix?: boolean;
  permissions: ModulePermissionInput[];
}

function makeReceptionist(preset: 'SENIOR_RECEPTIONIST' | 'FRONT_DESK' | 'BILLING_DESK' = 'SENIOR_RECEPTIONIST'): ReceptionistDraft {
  return {
    name: '',
    email: '',
    password: '',
    preset,
    permissions: RECEPTIONIST_PRESETS[preset].permissions.map((p) => ({ ...p })),
  };
}

function readLogoFile(file: File, onDone: (dataUrl: string) => void) {
  const reader = new FileReader();
  reader.onload = () => {
    const raw = typeof reader.result === 'string' ? reader.result : '';
    if (!raw) return;
    const img = new window.Image();
    img.onload = () => {
      const maxDim = 320;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        onDone(raw);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const outMime = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
      onDone(canvas.toDataURL(outMime, 0.88));
    };
    img.onerror = () => onDone(raw);
    img.src = raw;
  };
  reader.readAsDataURL(file);
}

export default function SuperAdminPage() {
  const qc = useQueryClient();
  const [newOpen, setNewOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
  const [slugEdited, setSlugEdited] = useState(false);
  const [customFeeMode, setCustomFeeMode] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [clinicQuery, setClinicQuery] = useState('');
  const [clinicPage, setClinicPage] = useState(1);
  const [formError, setFormError] = useState('');
  const [resetTarget, setResetTarget] = useState<{ id: string; name: string; email: string } | null>(null);
  const [resetPass, setResetPass] = useState('');
  const [resetConfirm, setResetConfirm] = useState('');
  const [resetError, setResetError] = useState('');
  const [resetSuccess, setResetSuccess] = useState('');
  const [emailTarget, setEmailTarget] = useState<{ id: string; name: string; email: string } | null>(null);
  const [newEmail, setNewEmail] = useState('');
  const [emailError, setEmailError] = useState('');

  const [form, setForm] = useState({
    name: '',
    slug: '',
    plan: 'PRO' as 'BASIC' | 'PRO' | 'ULTRA',
    phone: '',
    address: '',
    tagline: '',
    logoUrl: '',
    brandColor: '#0075de',
    upiId: '',
    enabledModules: MODULE_CATALOG.map((m) => m.key),
    shiftTimings: DEFAULT_SHIFT_TIMINGS,
    doctorName: '',
    doctorSpecialty: 'General Physician',
    doctorFee: 500,
    doctorDefaultMins: 10,
    doctorEmail: '',
    doctorPassword: '',
  });
  const [receptionists, setReceptionists] = useState<ReceptionistDraft[]>([
    makeReceptionist('SENIOR_RECEPTIONIST'),
  ]);

  const [newRec, setNewRec] = useState<ReceptionistDraft>(makeReceptionist('FRONT_DESK'));
  const [quick, setQuick] = useState({ name: '', city: '', address: '', doctorName: '', doctorSpecialty: 'General Physician', morningStart: '09:30', morningEnd: '13:00', eveningEnabled: true, eveningStart: '17:30', eveningEnd: '20:30', doctorFee: 500, doctorEmail: '', receptionistName: '', receptionistEmail: '', whatsappNumber: '', plan: 'BASIC' as 'BASIC' | 'PRO' | 'ULTRA' });
  const [copyMessage, setCopyMessage] = useState('');
  const quickMutation = useMutation({
    mutationFn: async () => {
      const { morningStart, morningEnd, eveningEnabled, eveningStart, eveningEnd, ...quickRest } = quick;
      const payload = JSON.stringify({ ...quickRest, doctorFee: Number(quick.doctorFee) || 0, shiftTimings: { Morning: { start: morningStart, end: morningEnd, enabled: true }, Evening: { start: eveningStart, end: eveningEnd, enabled: eveningEnabled } } });
      let lastErr: Error | null = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const res = await fetch('/api/superadmin/clinics', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, signal: AbortSignal.timeout(45000) });
          const body = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(typeof body?.error === 'string' ? body.error : 'Could not create clinic');
          return body;
        } catch (err) {
          lastErr = err as Error;
          const retryable = err instanceof TypeError || (err as Error)?.name === 'TimeoutError' || (err as Error)?.name === 'AbortError';
          if (!retryable || attempt === 1) break;
          await new Promise((r) => setTimeout(r, 1200));
        }
      }
      throw new Error(lastErr instanceof TypeError || lastErr?.name === 'TimeoutError' ? 'Connection slow — clinic not created, tap Create again' : lastErr?.message || 'Could not create clinic');
    },
    onSuccess: (body) => { setCopyMessage(body.copyMessage || ''); qc.invalidateQueries({ queryKey: ['superadmin-clinics'] }); toast.success('Clinic ready — copy the message below'); },
    onError: (err: Error) => toast.error(err.message),
  });

  const { data, isLoading, error } = useQuery<{
    clinics: ClinicRow[];
    total?: number;
    page?: number;
    totalPages?: number;
  }>({
    queryKey: ['superadmin-clinics', clinicQuery, clinicPage],
    queryFn: async () => {
      const res = await fetch(
        `/api/superadmin/clinics?q=${encodeURIComponent(clinicQuery)}&page=${clinicPage}&limit=50`
      );
      if (!res.ok) throw new Error('Super Admin access required');
      return res.json();
    },
  });

  const selected = (data?.clinics ?? []).find((c) => c.id === selectedId) ?? null;

  const createMutation = useMutation({
    mutationFn: async () => {
      setFormError('');
      const res = await fetch('/api/superadmin/clinics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          doctorFee: Number(form.doctorFee) || 0,
          doctorDefaultMins: Number(form.doctorDefaultMins) || 10,
          receptionists: receptionists.map((r) => ({
            name: r.name,
            email: r.email,
            password: r.password,
            permissions: r.permissions,
          })),
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(typeof body?.error === 'string' ? body.error : 'Check all required hospital & staff fields');
      }
      return res.json();
    },
    onSuccess: () => {
      setNewOpen(false);
      setSlugEdited(false);
      setForm({
        name: '',
        slug: '',
        plan: 'PRO',
        phone: '',
        address: '',
        tagline: '',
        logoUrl: '',
        brandColor: '#0075de',
        upiId: '',
        enabledModules: MODULE_CATALOG.map((m) => m.key),
        shiftTimings: DEFAULT_SHIFT_TIMINGS,
        doctorName: '',
        doctorSpecialty: 'General Physician',
        doctorFee: 500,
        doctorDefaultMins: 10,
        doctorEmail: '',
        doctorPassword: '',
      });
      setReceptionists([makeReceptionist('SENIOR_RECEPTIONIST')]);
      qc.invalidateQueries({ queryKey: ['superadmin-clinics'] });
    },
    onError: (err: Error) => setFormError(err.message),
  });

  const patchMutation = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const res = await fetch('/api/superadmin/clinics', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(typeof body?.error === 'string' ? body.error : 'Could not update hospital');
      }
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['superadmin-clinics'] }),
  });

  const updateReceptionistPerm = (
    idx: number,
    moduleKey: string,
    field: 'canRead' | 'canCreate' | 'canUpdate' | 'canDelete',
    val: boolean
  ) => {
    setReceptionists((prev) =>
      prev.map((r, i) =>
        i === idx
          ? {
              ...r,
              permissions: r.permissions.map((p) =>
                p.moduleKey === moduleKey ? { ...p, [field]: val } : p
              ),
            }
          : r
      )
    );
  };

  return (
    <AppShell>
      <div className="space-y-8 py-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[14px] text-[#707070]">
              Super Admin Control Plane · Hospitals, Branding, Staff Credentials & Permissions
            </p>
            <h1 className="text-[36px] font-semibold tracking-[-0.02em] text-[var(--color-charcoal)]">
              Hospitals{' '}
              <span className="text-[16px] font-medium text-[var(--color-graphite)] tabular-nums">
                ({data?.total ?? (data?.clinics ?? []).length})
              </span>
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Input
              value={clinicQuery}
              onChange={(e) => {
                setClinicQuery(e.target.value);
                setClinicPage(1);
              }}
              placeholder="Search hospital, slug, city…"
              className="w-60"
            />
            <Link href="/superadmin/new" className={buttonVariants()}>
              <AnimatedIcon icon={Plus} className="h-4 w-4" />
              Add Hospital & Staff
            </Link>
          </div>
        </div>

        <Card surface="white">
          {isLoading ? (
            <TableRowsSkeleton rows={5} cols={6} />
          ) : error ? (
            <p className="py-8 text-center text-[#b64400]">Super Admin login required.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Hospital & Branding</TableHead>
                  <TableHead>Plan</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Staff</TableHead>
                  <TableHead>Modules</TableHead>
                  <TableHead className="text-right">Renews</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(data?.clinics ?? []).map((c) => {
                  const enabledCount = c.modules.filter((m) => m.enabled).length;
                  return (
                    <TableRow key={c.id} className="cursor-pointer" onClick={() => setSelectedId(c.id)}>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          {c.logoUrl ? (
                            <img
                              src={c.logoUrl}
                              alt={c.name}
                              className="h-9 w-9 rounded-lg border border-black/[0.08] object-contain bg-white p-0.5"
                            />
                          ) : (
                            <div
                              className="flex h-9 w-9 items-center justify-center rounded-lg text-white"
                              style={{ backgroundColor: c.brandColor || 'var(--color-notion-blue)' }}
                            >
                              <Building2 className="h-4 w-4" />
                            </div>
                          )}
                          <div>
                            <div className="font-medium text-[#111111]">{c.name}</div>
                            <div className="text-[12px] text-[#707070]">/book/{c.slug}</div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="blue">{c.plan}</Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant={c.status === 'ACTIVE' ? 'success' : 'ember'}>{c.status}</Badge>
                      </TableCell>
                      <TableCell className="text-[13px] text-[#615d59]">
                        {c._count.doctors} Dr · {c.users.filter((u) => u.role === 'RECEPTIONIST').length} Rec
                      </TableCell>
                      <TableCell className="tabular-nums text-[#615d59]">
                        {enabledCount} / {MODULE_CATALOG.length}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-[#707070]">
                        {new Date(c.renewsAt).toLocaleDateString()}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
          {(data?.totalPages ?? 1) > 1 && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-black/[0.06] pt-3 text-[13px] text-[var(--color-graphite)]">
              <span className="tabular-nums">
                Page {data?.page ?? clinicPage} of {data?.totalPages ?? 1} · {data?.total ?? 0} hospitals
              </span>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="subtle" disabled={clinicPage <= 1} onClick={() => setClinicPage((p) => Math.max(1, p - 1))}>
                  Previous
                </Button>
                <Button size="sm" variant="subtle" disabled={clinicPage >= (data?.totalPages ?? 1)} onClick={() => setClinicPage((p) => p + 1)}>
                  Next
                </Button>
              </div>
            </div>
          )}
        </Card>
      </div>

      <Dialog
        open={newOpen}
        onOpenChange={(open) => {
          setNewOpen(open);
          if (!open) {
            setWizardStep(1);
            setFormError('');
          }
        }}
      >
        <DialogContent className="max-w-2xl p-0 overflow-hidden">
          <div className="border-b border-black/[0.06] bg-[var(--color-pure-white)] px-6 pt-6 pb-4">
            <DialogHeader>
              <DialogTitle className="text-[20px] font-semibold tracking-[-0.02em]">
                Add New Hospital
              </DialogTitle>
              <DialogDescription className="text-[13px]">
                Set up hospital branding, primary doctor, and front-desk logins in 3 quick steps.
              </DialogDescription>
            </DialogHeader>

            {/* Zeigarnik Effect: 3-Step Progress Indicator */}
            <div className="mt-4 space-y-2">
              <div className="grid grid-cols-3 gap-2 text-[12px] font-medium">
                {[
                  { step: 1 as const, label: '1. Hospital & Plan' },
                  { step: 2 as const, label: '2. Primary Doctor' },
                  { step: 3 as const, label: '3. Receptionists' },
                ].map((s) => (
                  <button
                    key={s.step}
                    type="button"
                    onClick={() => {
                      if (s.step < wizardStep) {
                        setFormError('');
                        setWizardStep(s.step);
                      }
                    }}
                    className={`rounded-[8px] px-2.5 py-1.5 text-left transition cursor-pointer ${
                      wizardStep === s.step
                        ? 'bg-[var(--color-sky-tint)] text-[var(--color-notion-blue)] font-semibold'
                        : s.step < wizardStep
                        ? 'bg-emerald-500/10 text-emerald-700'
                        : 'bg-[var(--color-paper-warmth)] text-[var(--color-stone)]'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <div className="h-1 overflow-hidden rounded-full bg-[var(--color-paper-warmth)]">
                <div
                  className="h-full rounded-full bg-[var(--color-notion-blue)] transition-[width] duration-300"
                  style={{ width: `${Math.round((wizardStep / 3) * 100)}%` }}
                />
              </div>
            </div>
          </div>

          <form
            className="flex flex-col"
            onSubmit={(e) => {
              e.preventDefault();
              if (wizardStep < 3) return;
              setFormError('');
              for (let i = 0; i < receptionists.length; i++) {
                const r = receptionists[i];
                if (r.name.trim().length < 2) {
                  setFormError(`Receptionist #${i + 1} name must be at least 2 characters.`);
                  return;
                }
                if (!isValidEmail(r.email)) {
                  setFormError(`Enter a valid login email for Receptionist #${i + 1}.`);
                  return;
                }
                if (r.password.length < 8) {
                  setFormError(`Receptionist #${i + 1} password must be at least 8 characters.`);
                  return;
                }
              }
              createMutation.mutate();
            }}
          >
            <div className="max-h-[58vh] overflow-y-auto px-6 py-5 space-y-4">
              {wizardStep === 1 && (
                <div className="animate-reveal-mask space-y-4">
                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[12px] font-medium text-[var(--color-charcoal)]">
                        Hospital Name *
                      </label>
                      <Input
                        placeholder="e.g. City Care Hospital"
                        value={form.name}
                        onChange={(e) => {
                          const name = e.target.value;
                          const autoSlug = name
                            .toLowerCase()
                            .replace(/[^a-z0-9]+/g, '-')
                            .replace(/^-|-$/g, '')
                            .slice(0, 40);
                          setForm((f) => ({ ...f, name, slug: slugEdited ? f.slug : autoSlug }));
                        }}
                        required
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[12px] font-medium text-[var(--color-charcoal)]">
                        URL Slug *
                      </label>
                      <Input
                        placeholder="city-care"
                        value={form.slug}
                        onChange={(e) => {
                          const next = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40);
                          setSlugEdited(next.length > 0);
                          setForm({ ...form, slug: next });
                        }}
                        required
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[12px] font-medium text-[var(--color-charcoal)]">
                        10-Digit Contact Phone
                      </label>
                      <Input
                        type="tel"
                        inputMode="numeric"
                        maxLength={10}
                        placeholder="9845011223"
                        value={form.phone}
                        onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                        className="tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[12px] font-medium text-[var(--color-charcoal)]">
                        Hospital UPI ID (for QR Pay)
                      </label>
                      <Input
                        placeholder="hospital@okaxis"
                        value={form.upiId}
                        onChange={(e) => setForm({ ...form, upiId: e.target.value.replace(/\s+/g, '') })}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[12px] font-medium text-[var(--color-charcoal)]">
                        Tagline
                      </label>
                      <Input
                        placeholder="24x7 Multispeciality OPD"
                        value={form.tagline}
                        onChange={(e) => setForm({ ...form, tagline: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[12px] font-medium text-[var(--color-charcoal)]">
                        Address
                      </label>
                      <Input
                        placeholder="14 MG Road, Bengaluru"
                        value={form.address}
                        onChange={(e) => setForm({ ...form, address: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="grid gap-3.5 sm:grid-cols-3 pt-1">
                    <div>
                      <label className="mb-1 block text-[12px] font-medium text-[var(--color-charcoal)]">
                        Subscription Plan
                      </label>
                      <select
                        className="h-11 w-full rounded-[10px] border border-black/[0.12] bg-white px-3 text-[13px]"
                        value={form.plan}
                        onChange={(e) => setForm({ ...form, plan: e.target.value as 'BASIC' | 'PRO' | 'ULTRA' })}
                      >
                        <option value="BASIC">Basic · ₹2,499/mo</option>
                        <option value="PRO">Pro · ₹4,999/mo</option>
                        <option value="ULTRA">Ultra · ₹8,999/mo</option>
                      </select>
                      <p className="mt-1 text-[11px] text-[var(--color-stone)] tabular-nums">
                        {PLAN_ENTITLEMENTS[form.plan].maxDoctors} doctor(s) · {PLAN_ENTITLEMENTS[form.plan].dailyTokenCap} tokens/day
                      </p>
                    </div>

                    <div>
                      <label className="mb-1 block text-[12px] font-medium text-[var(--color-charcoal)]">
                        Brand Accent Color
                      </label>
                      <div className="flex h-11 items-center gap-1.5 rounded-[10px] border border-black/[0.12] bg-white px-2.5">
                        {ACCENT_SWATCHES.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            aria-label={`Select ${hex}`}
                            onClick={() => setForm({ ...form, brandColor: hex })}
                            className={`h-5 w-5 rounded-full transition cursor-pointer ${
                              form.brandColor.toLowerCase() === hex ? 'ring-2 ring-offset-1 ring-black' : ''
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                        <input
                          type="color"
                          aria-label="Custom brand color"
                          value={form.brandColor}
                          onChange={(e) => setForm({ ...form, brandColor: e.target.value })}
                          className="ml-auto h-6 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-[12px] font-medium text-[var(--color-charcoal)]">
                        Hospital Logo
                      </label>
                      <div className="flex items-center gap-2">
                        <label className="flex h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-dashed border-black/[0.2] bg-[var(--color-paper-warmth)] px-3 text-[12px] font-medium text-[var(--color-charcoal)] hover:bg-[var(--color-sky-tint)]/40">
                          <Upload className="h-3.5 w-3.5" />
                          <span>{form.logoUrl ? 'Change' : 'Upload PNG/JPG'}</span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) readLogoFile(f, (url) => setForm((p) => ({ ...p, logoUrl: url })));
                            }}
                          />
                        </label>
                        {form.logoUrl ? (
                          <img src={form.logoUrl} alt="Logo preview" className="h-11 w-11 rounded-[10px] object-contain border bg-white p-0.5" />
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[12px] font-medium text-[var(--color-charcoal)]">
                      Enabled OPD Modules
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {MODULE_CATALOG.map((m) => {
                        const active = form.enabledModules.includes(m.key);
                        return (
                          <button
                            key={m.key}
                            type="button"
                            onClick={() =>
                              setForm((f) => ({
                                ...f,
                                enabledModules: active
                                  ? f.enabledModules.filter((k) => k !== m.key)
                                  : [...f.enabledModules, m.key],
                              }))
                            }
                            className={`rounded-full px-3 py-1.5 text-[12px] font-medium border transition cursor-pointer ${
                              active
                                ? 'border-[var(--color-notion-blue)] bg-[var(--color-sky-tint)] text-[var(--color-notion-blue)]'
                                : 'border-black/[0.1] bg-white text-[var(--color-stone)]'
                            }`}
                          >
                            {m.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {wizardStep === 2 && (
                <div className="animate-reveal-mask space-y-4">
                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[12px] font-medium text-[var(--color-charcoal)]">
                        Doctor Full Name *
                      </label>
                      <Input
                        placeholder="Dr. Aarav Sharma"
                        value={form.doctorName}
                        onChange={(e) => setForm({ ...form, doctorName: e.target.value })}
                        required
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-[12px] font-medium text-[var(--color-charcoal)]">
                        Specialty *
                      </label>
                      <select
                        className="h-11 w-full rounded-[10px] border border-black/[0.12] bg-white px-3 text-[13px]"
                        value={
                          SPECIALTY_OPTIONS.includes(form.doctorSpecialty as (typeof SPECIALTY_OPTIONS)[number])
                            ? form.doctorSpecialty
                            : 'Other'
                        }
                        onChange={(e) => {
                          const v = e.target.value;
                          setForm({ ...form, doctorSpecialty: v === 'Other' ? '' : v });
                        }}
                      >
                        {SPECIALTY_OPTIONS.map((sp) => (
                          <option key={sp} value={sp}>
                            {sp}
                          </option>
                        ))}
                        <option value="Other">Other (Custom)</option>
                      </select>
                      {!SPECIALTY_OPTIONS.includes(form.doctorSpecialty as (typeof SPECIALTY_OPTIONS)[number]) && (
                        <Input
                          className="mt-2"
                          placeholder="Enter custom specialty"
                          value={form.doctorSpecialty}
                          onChange={(e) => setForm({ ...form, doctorSpecialty: e.target.value })}
                        />
                      )}
                    </div>

                    <div>
                      <label className="mb-1 block text-[12px] font-medium text-[var(--color-charcoal)]">
                        Consultation Fee (INR) *
                      </label>
                      <select
                        className="h-11 w-full rounded-[10px] border border-black/[0.12] bg-white px-3 text-[13px] tabular-nums"
                        value={customFeeMode ? 'custom' : String(form.doctorFee)}
                        onChange={(e) => {
                          if (e.target.value === 'custom') {
                            setCustomFeeMode(true);
                          } else {
                            setCustomFeeMode(false);
                            setForm({ ...form, doctorFee: Number(e.target.value) });
                          }
                        }}
                      >
                        {FEE_PRESETS.map((amt) => (
                          <option key={amt} value={String(amt)}>
                            ₹{amt}
                          </option>
                        ))}
                        <option value="custom">Custom Amount…</option>
                      </select>
                      {customFeeMode && (
                        <Input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={50000}
                          className="mt-2 tabular-nums"
                          placeholder="Enter fee in INR"
                          value={form.doctorFee}
                          onChange={(e) => setForm({ ...form, doctorFee: Math.max(0, Number(e.target.value) || 0) })}
                        />
                      )}
                    </div>

                    <div>
                      <label className="mb-1 block text-[12px] font-medium text-[var(--color-charcoal)]">
                        Avg Consultation Duration
                      </label>
                      <select
                        className="h-11 w-full rounded-[10px] border border-black/[0.12] bg-white px-3 text-[13px] tabular-nums"
                        value={String(form.doctorDefaultMins)}
                        onChange={(e) => setForm({ ...form, doctorDefaultMins: Number(e.target.value) })}
                      >
                        {DURATION_OPTIONS.map((mins) => (
                          <option key={mins} value={String(mins)}>
                            {mins} mins / patient
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid gap-3.5 sm:grid-cols-2 border-t border-black/[0.06] pt-4">
                    <div>
                      <label className="mb-1 block text-[12px] font-medium text-[var(--color-charcoal)]">
                        Doctor Login Email *
                      </label>
                      <Input
                        type="email"
                        placeholder="dr.aarav@hospital.hms"
                        value={form.doctorEmail}
                        onChange={(e) => setForm({ ...form, doctorEmail: e.target.value })}
                        required
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[12px] font-medium text-[var(--color-charcoal)]">
                        Doctor Password (min 8 chars) *
                      </label>
                      <Input
                        type="password"
                        minLength={8}
                        placeholder="••••••••"
                        value={form.doctorPassword}
                        onChange={(e) => setForm({ ...form, doctorPassword: e.target.value })}
                        required
                      />
                    </div>
                  </div>
                </div>
              )}

              {wizardStep === 3 && (
                <div className="animate-reveal-mask space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-medium text-[var(--color-graphite)]">
                      Staff accounts ({receptionists.length})
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="subtle"
                      onClick={() => setReceptionists((prev) => [...prev, makeReceptionist('FRONT_DESK')])}
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      Add Receptionist
                    </Button>
                  </div>

                  {receptionists.map((rec, idx) => (
                    <div key={idx} className="rounded-[12px] border border-black/[0.08] bg-[var(--color-paper-warmth)]/60 p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold text-[var(--color-ink-black)]">
                          Receptionist #{idx + 1}
                        </span>
                        {receptionists.length > 1 ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="subtle"
                            onClick={() => setReceptionists((prev) => prev.filter((_, i) => i !== idx))}
                            className="h-8 px-2 text-[var(--color-vermillion)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        ) : null}
                      </div>

                      <div className="grid gap-2.5 sm:grid-cols-3">
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-[var(--color-stone)]">
                            Full Name *
                          </label>
                          <Input
                            placeholder="Priya Nair"
                            value={rec.name}
                            onChange={(e) =>
                              setReceptionists((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r))
                              )
                            }
                            required
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-[var(--color-stone)]">
                            Login Email *
                          </label>
                          <Input
                            type="email"
                            placeholder="desk@hospital.hms"
                            value={rec.email}
                            onChange={(e) =>
                              setReceptionists((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, email: e.target.value } : r))
                              )
                            }
                            required
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-[var(--color-stone)]">
                            Password (min 8) *
                          </label>
                          <Input
                            type="password"
                            minLength={8}
                            placeholder="••••••••"
                            value={rec.password}
                            onChange={(e) =>
                              setReceptionists((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, password: e.target.value } : r))
                              )
                            }
                            required
                          />
                        </div>
                      </div>

                      <div className="flex items-end justify-between gap-3">
                        <div className="flex-1">
                          <label className="mb-1 block text-[11px] font-medium text-[var(--color-stone)]">
                            Permission Role Preset
                          </label>
                          <select
                            className="h-10 w-full rounded-[8px] border border-black/[0.12] bg-white px-2.5 text-[12px]"
                            value={rec.preset}
                            onChange={(e) => {
                              const preset = e.target.value as 'SENIOR_RECEPTIONIST' | 'FRONT_DESK' | 'BILLING_DESK';
                              setReceptionists((prev) =>
                                prev.map((r, i) =>
                                  i === idx
                                    ? {
                                        ...r,
                                        preset,
                                        permissions: RECEPTIONIST_PRESETS[preset].permissions.map((p) => ({ ...p })),
                                      }
                                    : r
                                )
                              );
                            }}
                          >
                            {Object.entries(RECEPTIONIST_PRESETS).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setReceptionists((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, showMatrix: !r.showMatrix } : r))
                            )
                          }
                          className="h-10 px-2 text-[12px] font-medium text-[var(--color-notion-blue)] hover:underline cursor-pointer"
                        >
                          {rec.showMatrix ? 'Hide matrix' : 'Customize'}
                        </button>
                      </div>

                      {rec.showMatrix ? (
                        <div className="overflow-x-auto rounded-[8px] border border-black/[0.06] bg-white p-2.5">
                          <table className="w-full text-[12px]">
                            <thead>
                              <tr className="border-b text-[var(--color-stone)]">
                                <th className="py-1 text-left font-medium">Module</th>
                                <th className="py-1 text-center font-medium">Read</th>
                                <th className="py-1 text-center font-medium">Create</th>
                                <th className="py-1 text-center font-medium">Update</th>
                                <th className="py-1 text-center font-medium">Delete</th>
                              </tr>
                            </thead>
                            <tbody>
                              {rec.permissions.map((p) => {
                                const modLabel = MODULE_CATALOG.find((m) => m.key === p.moduleKey)?.label ?? p.moduleKey;
                                return (
                                  <tr key={p.moduleKey} className="border-b border-black/[0.04]">
                                    <td className="py-1.5 text-[var(--color-charcoal)]">{modLabel}</td>
                                    {(['canRead', 'canCreate', 'canUpdate', 'canDelete'] as const).map((field) => (
                                      <td key={field} className="py-1.5 text-center">
                                        <input
                                          type="checkbox"
                                          checked={p[field]}
                                          onChange={(e) =>
                                            updateReceptionistPerm(idx, p.moduleKey, field, e.target.checked)
                                          }
                                          className="h-4 w-4 accent-[var(--color-notion-blue)]"
                                        />
                                      </td>
                                    ))}
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}

              {formError ? (
                <p
                  role="alert"
                  className="rounded-[8px] bg-[#e32d14]/10 px-3 py-2 text-[13px] font-medium text-[var(--color-vermillion)]"
                >
                  {formError}
                </p>
              ) : null}
            </div>

            {/* Sticky Fitts's Law Footer */}
            <div className="flex items-center justify-between gap-2 border-t border-black/[0.06] bg-[var(--color-paper-warmth)]/60 px-6 py-4">
              {wizardStep > 1 ? (
                <Button
                  type="button"
                  variant="subtle"
                  onClick={() => {
                    setFormError('');
                    setWizardStep((s) => (s === 3 ? 2 : 1));
                  }}
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </Button>
              ) : (
                <Button type="button" variant="subtle" onClick={() => setNewOpen(false)}>
                  Cancel
                </Button>
              )}

              {wizardStep < 3 ? (
                <Button
                  type="button"
                  onClick={() => {
                    setFormError('');
                    if (wizardStep === 1) {
                      if (form.name.trim().length < 2) {
                        setFormError('Hospital name must be at least 2 characters.');
                        return;
                      }
                      if (!isValidSlug(form.slug)) {
                        setFormError('URL slug must be 2-40 lowercase letters, numbers, or hyphens.');
                        return;
                      }
                      if (form.phone && !isValidPhone10(form.phone)) {
                        setFormError('Enter a valid 10-digit contact phone or leave blank.');
                        return;
                      }
                      if (form.upiId && !isValidUpiId(form.upiId)) {
                        setFormError('Enter a valid UPI ID (e.g. hospital@okaxis) or leave blank.');
                        return;
                      }
                      setWizardStep(2);
                    } else if (wizardStep === 2) {
                      if (form.doctorName.trim().length < 2) {
                        setFormError('Doctor name must be at least 2 characters.');
                        return;
                      }
                      if (form.doctorSpecialty.trim().length < 2) {
                        setFormError('Enter or select a doctor specialty (at least 2 characters).');
                        return;
                      }
                      if (!isValidEmail(form.doctorEmail)) {
                        setFormError('Enter a valid doctor login email.');
                        return;
                      }
                      if (form.doctorPassword.length < 8) {
                        setFormError('Doctor password must be at least 8 characters.');
                        return;
                      }
                      setWizardStep(3);
                    }
                  }}
                >
                  Continue
                  <ArrowRight className="h-4 w-4" />
                </Button>
              ) : (
                <Button type="submit" disabled={createMutation.isPending}>
                  {createMutation.isPending ? 'Creating Hospital…' : 'Create Hospital & Activate'}
                </Button>
              )}
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Sheet open={Boolean(selected)} onOpenChange={(o) => !o && setSelectedId(null)}>
        <SheetContent className="sm:max-w-xl overflow-y-auto">
          {selected && (
            <>
              <SheetHeader>
                <div className="flex items-center gap-3">
                  {selected.logoUrl ? (
                    <img
                      src={selected.logoUrl}
                      alt={selected.name}
                      className="h-10 w-10 rounded-lg border object-contain bg-white p-0.5"
                    />
                  ) : null}
                  <div>
                    <SheetTitle>{selected.name}</SheetTitle>
                    <SheetDescription>
                      /book/{selected.slug} · {selected.plan} · {selected._count.patients} patients · {selected._count.queueTokens} tokens
                    </SheetDescription>
                  </div>
                </div>
              </SheetHeader>

              <Tabs defaultValue="subscription" className="mt-6">
                <TabsList className="w-full justify-start">
                  <TabsTrigger value="subscription">Subscription & Modules</TabsTrigger>
                  <TabsTrigger value="staff">Staff & Permissions</TabsTrigger>
                  <TabsTrigger value="branding">Branding</TabsTrigger>
                </TabsList>

                <TabsContent value="subscription" className="mt-4 space-y-5">
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant={selected.status === 'ACTIVE' ? 'danger' : 'primary'}
                      onClick={() =>
                        patchMutation.mutate({
                          clinicId: selected.id,
                          status: selected.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
                        })
                      }
                    >
                      <Power className="h-3.5 w-3.5" />
                      {selected.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                    </Button>
                    <Button
                      size="sm"
                      variant="subtle"
                      onClick={() => patchMutation.mutate({ clinicId: selected.id, extendDays: 30 })}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Renew +30d
                    </Button>
                    <select
                      aria-label="Subscription plan"
                      className="h-9 rounded-[8px] border border-black/[0.12] px-3 text-[13px]"
                      value={selected.plan}
                      onChange={(e) =>
                        patchMutation.mutate({ clinicId: selected.id, plan: e.target.value })
                      }
                    >
                      <option value="BASIC">BASIC</option>
                      <option value="PRO">PRO</option>
                      <option value="ULTRA">ULTRA</option>
                    </select>
                  </div>

                  <div className="space-y-2.5">
                    <p className="text-[12px] font-medium uppercase tracking-wider text-[#707070]">Ultra controls (superadmin only)</p>
                    {([
                      ['Payment Gateway', 'paymentGatewayEnabled', selected.paymentGatewayEnabled],
                      ['WhatsApp Cloud API', 'whatsappCloudApiEnabled', selected.whatsappCloudApiEnabled],
                    ] as const).map(([label, key, val]) => (
                      <div key={key} className="flex items-center justify-between rounded-[10px] border border-black/[0.08] bg-white p-3">
                        <div>
                          <div className="text-[14px] font-medium">{label}</div>
                          <div className="text-[12px] text-[#707070]">{selected.plan === 'ULTRA' ? 'One click on/off for this clinic' : 'Ultra plan only — Basic/Pro use wa.me, pay at clinic'}</div>
                        </div>
                        <Switch aria-label={label} checked={selected.plan === 'ULTRA' && Boolean(val)} disabled={selected.plan !== 'ULTRA'} onCheckedChange={(checked) => patchMutation.mutate({ clinicId: selected.id, [key]: checked })} />
                      </div>
                    ))}
                  </div>

                  <div className="space-y-2.5">
                    <p className="text-[12px] font-medium uppercase tracking-wider text-[#707070]">
                      Enabled OPD Modules
                    </p>
                    {MODULE_CATALOG.map((mod) => {
                      const current = selected.modules.find((m) => m.moduleKey === mod.key);
                      const enabled = current?.enabled ?? false;
                      return (
                        <div
                          key={mod.key}
                          className="flex items-center justify-between rounded-[10px] border border-black/[0.08] bg-white p-3"
                        >
                          <div>
                            <div className="text-[14px] font-medium">{mod.label}</div>
                            <div className="text-[12px] text-[#707070]">{mod.description}</div>
                          </div>
                          <Switch
                            aria-label={`${mod.label} module`}
                            checked={enabled}
                            onCheckedChange={(checked) =>
                              patchMutation.mutate({
                                clinicId: selected.id,
                                moduleToggle: { moduleKey: mod.key, enabled: checked },
                              })
                            }
                          />
                        </div>
                      );
                    })}
                  </div>
                </TabsContent>

                <TabsContent value="staff" className="mt-4 space-y-5">
                  <div className="space-y-3">
                    {selected.users.map((u) => (
                      <div key={u.id} className="rounded-[10px] border border-black/[0.08] bg-white p-3 space-y-2">
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="text-[14px] font-semibold">{u.name}</div>
                            <div className="text-[12px] text-[#707070]">{u.email}</div>
                          </div>
                          <div className="flex items-center gap-2">
                            <Badge variant={u.role === 'DOCTOR' ? 'blue' : 'neutral'}>{u.role}</Badge>
                            <Button
                              type="button"
                              variant="subtle"
                              size="sm"
                              className="h-8 px-2.5 text-[12px]"
                              onClick={() => {
                                setEmailTarget({ id: u.id, name: u.name, email: u.email });
                                setNewEmail(u.email);
                                setEmailError('');
                              }}
                            >
                              <Mail className="h-3.5 w-3.5" />
                              Edit Email
                            </Button>
                            <Button
                              type="button"
                              variant="subtle"
                              size="sm"
                              className="h-8 px-2.5 text-[12px]"
                              onClick={() => {
                                setResetTarget({ id: u.id, name: u.name, email: u.email });
                                setResetPass('');
                                setResetConfirm('');
                                setResetError('');
                                setResetSuccess('');
                              }}
                            >
                              <KeyRound className="h-3.5 w-3.5" />
                              Reset Password
                            </Button>
                            <Switch
                              aria-label={`Toggle ${u.name} active status`}
                              checked={u.isActive}
                              onCheckedChange={(checked) =>
                                patchMutation.mutate({
                                  clinicId: selected.id,
                                  toggleUser: { userId: u.id, isActive: checked },
                                })
                              }
                            />
                          </div>
                        </div>

                        {u.role === 'RECEPTIONIST' ? (
                          <div className="border-t pt-2">
                            <p className="text-[11px] font-medium text-[#615d59] mb-1 flex items-center gap-1">
                              <ShieldCheck className="h-3.5 w-3.5 text-[#0075de]" />
                              Per-Receptionist Permissions
                            </p>
                            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                              {MODULE_CATALOG.map((m) => {
                                const perm = u.userPermissions.find((p) => p.moduleKey === m.key) ?? {
                                  moduleKey: m.key,
                                  canRead: m.key !== 'SETTINGS',
                                  canCreate: m.key !== 'SETTINGS',
                                  canUpdate: m.key !== 'SETTINGS',
                                  canDelete: false,
                                };
                                return (
                                  <label
                                    key={m.key}
                                    className="flex items-center justify-between rounded border border-black/[0.06] px-2 py-1"
                                  >
                                    <span>{m.label}</span>
                                    <input
                                      type="checkbox"
                                      checked={perm.canRead && perm.canUpdate}
                                      onChange={(e) => {
                                        const on = e.target.checked;
                                        const nextPerms = MODULE_CATALOG.map((mc) => {
                                          const existing = u.userPermissions.find((p) => p.moduleKey === mc.key) ?? {
                                            moduleKey: mc.key,
                                            canRead: mc.key !== 'SETTINGS',
                                            canCreate: mc.key !== 'SETTINGS',
                                            canUpdate: mc.key !== 'SETTINGS',
                                            canDelete: false,
                                          };
                                          return mc.key === m.key
                                            ? {
                                                moduleKey: mc.key,
                                                canRead: on,
                                                canCreate: on,
                                                canUpdate: on,
                                                canDelete: false,
                                              }
                                            : {
                                                moduleKey: mc.key,
                                                canRead: existing.canRead,
                                                canCreate: existing.canCreate,
                                                canUpdate: existing.canUpdate,
                                                canDelete: existing.canDelete,
                                              };
                                        });
                                        patchMutation.mutate({
                                          clinicId: selected.id,
                                          updateUserPermissions: { userId: u.id, permissions: nextPerms },
                                        });
                                      }}
                                      className="h-3.5 w-3.5 accent-[#0075de]"
                                    />
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>

                  <div className="rounded-[10px] border border-black/[0.08] bg-[#fafaf9] p-3 space-y-2.5">
                    <p className="text-[12px] font-semibold">Add Receptionist to {selected.name}</p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input
                        placeholder="Name"
                        value={newRec.name}
                        onChange={(e) => setNewRec({ ...newRec, name: e.target.value })}
                      />
                      <Input
                        type="email"
                        placeholder="Login Email"
                        value={newRec.email}
                        onChange={(e) => setNewRec({ ...newRec, email: e.target.value })}
                      />
                      <Input
                        type="password"
                        placeholder="Password"
                        value={newRec.password}
                        onChange={(e) => setNewRec({ ...newRec, password: e.target.value })}
                      />
                      <select
                        className="h-10 rounded-[8px] border border-black/[0.12] bg-white px-2 text-[12px]"
                        value={newRec.preset}
                        onChange={(e) => {
                          const preset = e.target.value as 'SENIOR_RECEPTIONIST' | 'FRONT_DESK' | 'BILLING_DESK';
                          setNewRec({
                            ...newRec,
                            preset,
                            permissions: RECEPTIONIST_PRESETS[preset].permissions.map((p) => ({ ...p })),
                          });
                        }}
                      >
                        {Object.entries(RECEPTIONIST_PRESETS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <Button
                      size="sm"
                      disabled={!newRec.name || !newRec.email || newRec.password.length < 8}
                      onClick={() => {
                        patchMutation.mutate({
                          clinicId: selected.id,
                          addReceptionist: {
                            name: newRec.name,
                            email: newRec.email,
                            password: newRec.password,
                            permissions: newRec.permissions,
                          },
                        });
                        setNewRec(makeReceptionist('FRONT_DESK'));
                      }}
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      Add & Enable Login
                    </Button>
                  </div>
                </TabsContent>

                <TabsContent value="branding" className="mt-4 space-y-3">
                  <p className="text-[12px] text-[#707070]">
                    Upload a new hospital logo or update the invoice & booking accent color.
                  </p>
                  <label className="flex h-12 cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-dashed border-black/[0.2] bg-[#fafaf9] px-4 text-[13px]">
                    <Upload className="h-4 w-4" />
                    <span>Upload Hospital Logo (PNG / JPG)</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          readLogoFile(f, (url) =>
                            patchMutation.mutate({ clinicId: selected.id, branding: { logoUrl: url } })
                          );
                        }
                      }}
                    />
                  </label>
                  <div className="flex items-center gap-3">
                    <span className="text-[13px] text-[#615d59]">Brand Color:</span>
                    <input
                      type="color"
                      value={selected.brandColor || '#0075de'}
                      onChange={(e) =>
                        patchMutation.mutate({ clinicId: selected.id, branding: { brandColor: e.target.value } })
                      }
                      className="h-9 w-12 cursor-pointer rounded border"
                    />
                    <span className="font-mono text-[12px]">{selected.brandColor}</span>
                  </div>
                </TabsContent>
              </Tabs>
            </>
          )}
        </SheetContent>
      </Sheet>

      {/* Reset Staff Password Dialog */}
      <Dialog open={Boolean(resetTarget)} onOpenChange={(open) => !open && setResetTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Reset Staff Password</DialogTitle>
            <DialogDescription>
              Set a new password for {resetTarget?.name} ({resetTarget?.email}).
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4 pt-2"
            onSubmit={async (e) => {
              e.preventDefault();
              setResetError('');
              setResetSuccess('');
              if (resetPass.length < 8) {
                setResetError('Password must be at least 8 characters.');
                return;
              }
              if (resetPass !== resetConfirm) {
                setResetError('Passwords do not match.');
                return;
              }
              if (!selected || !resetTarget) return;
              try {
                await patchMutation.mutateAsync({
                  clinicId: selected.id,
                  resetPassword: { userId: resetTarget.id, newPassword: resetPass },
                });
                setResetSuccess(`Password updated for ${resetTarget.name}.`);
                setTimeout(() => setResetTarget(null), 900);
              } catch (err) {
                setResetError(err instanceof Error ? err.message : 'Failed to reset password');
              }
            }}
          >
            <div>
              <label className="mb-1 block text-[13px] font-medium">New Password</label>
              <Input
                type="password"
                minLength={8}
                required
                value={resetPass}
                onChange={(e) => setResetPass(e.target.value)}
                placeholder="Minimum 8 characters"
              />
            </div>
            <div>
              <label className="mb-1 block text-[13px] font-medium">Confirm Password</label>
              <Input
                type="password"
                minLength={8}
                required
                value={resetConfirm}
                onChange={(e) => setResetConfirm(e.target.value)}
                placeholder="Re-enter password"
              />
            </div>
            {resetError && (
              <p role="alert" className="rounded-[8px] bg-[#e32d14]/10 px-3 py-2 text-[13px] font-medium text-[var(--color-vermillion)]">
                {resetError}
              </p>
            )}
            {resetSuccess && (
              <p className="rounded-[8px] bg-emerald-500/10 px-3 py-2 text-[13px] font-medium text-emerald-700">
                {resetSuccess}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="subtle" onClick={() => setResetTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={patchMutation.isPending}>
                {patchMutation.isPending ? 'Updating…' : 'Update Password'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Staff Email Dialog */}
      <Dialog open={Boolean(emailTarget)} onOpenChange={(open) => !open && setEmailTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit Staff Email</DialogTitle>
            <DialogDescription>
              Update the login email for {emailTarget?.name}. A confirmation notice will be sent via Resend.
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4 pt-2"
            onSubmit={async (e) => {
              e.preventDefault();
              setEmailError('');
              const check = validateEmailSyntax(newEmail);
              if (!check.valid) {
                setEmailError(check.reason || 'Enter a valid email address.');
                return;
              }
              if (!selected || !emailTarget) return;
              try {
                await patchMutation.mutateAsync({
                  clinicId: selected.id,
                  updateUserEmail: { userId: emailTarget.id, newEmail: check.email },
                });
                toast.success(`Email updated to ${check.email}`);
                setEmailTarget(null);
              } catch (err) {
                const msg = err instanceof Error ? err.message : 'Failed to update email';
                setEmailError(msg);
                toast.error(msg);
              }
            }}
          >
            <div>
              <label className="mb-1 block text-[13px] font-medium">New Email Address</label>
              <Input
                type="email"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="doctor@hospital.com"
              />
            </div>
            {emailError && (
              <p role="alert" className="rounded-[8px] bg-[#e32d14]/10 px-3 py-2 text-[13px] font-medium text-[var(--color-vermillion)]">
                {emailError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="subtle" onClick={() => setEmailTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={patchMutation.isPending}>
                {patchMutation.isPending ? 'Saving…' : 'Save Email'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
