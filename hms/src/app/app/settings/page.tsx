'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '@/components/layout/AppShell';
import { AnimatedIcon } from '@/components/ui/animated-icon';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton, TableRowsSkeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { isValidUpiId, MODULE_CATALOG, sanitizeDigits } from '@/lib/domain';
import { fetchJson } from '@/lib/fetch-json';
import { usePermissions } from '@/lib/use-permissions';

interface SettingsResponse {
  clinic: { name: string; slug: string; plan: string; upiId: string; phone: string; opdHours: string; maxDoctors: number };
  doctors: Array<{ id: string; name: string; specialty: string; defaultMins: number }>;
  staff: Array<{ id: string; name: string; email: string; role: string }>;
  modules: Array<{ moduleKey: string; enabled: boolean }>;
  rolePermissions: Array<{
    role: string;
    moduleKey: string;
    canRead: boolean;
    canCreate: boolean;
    canUpdate: boolean;
    canDelete: boolean;
  }>;
}

const ROLES = ['DOCTOR', 'RECEPTIONIST'] as const;

export default function SettingsPage() {
  const qc = useQueryClient();
  const { isClinicAdmin, isRoleAdmin } = usePermissions();
  const [selectedRole, setSelectedRole] = useState<string>('RECEPTIONIST');
  const [docDialog, setDocDialog] = useState(false);
  const [staffDialog, setStaffDialog] = useState(false);
  const [docForm, setDocForm] = useState({ name: '', specialty: 'General Physician' });
  const [staffForm, setStaffForm] = useState({ name: '', email: '', password: '', role: 'RECEPTIONIST' });
  const [clinicForm, setClinicForm] = useState({ name: '', phone: '', upiId: '', opdHours: '' });
  const [profileSaved, setProfileSaved] = useState(false);

  const { data, isLoading, isError, error, refetch } = useQuery<SettingsResponse>({
    queryKey: ['clinic-settings'],
    queryFn: () => fetchJson<SettingsResponse>('/api/settings', { cache: 'no-store' }),
  });

  useEffect(() => {
    if (data?.clinic) {
      setClinicForm({
        name: data.clinic.name ?? '',
        phone: data.clinic.phone ?? '',
        upiId: data.clinic.upiId ?? '',
        opdHours: data.clinic.opdHours ?? '',
      });
    }
  }, [data?.clinic]);

  const patch = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(typeof body?.error === 'string' ? body.error : 'Could not update settings');
      }
      return res.json();
    },
    onSuccess: () => {
      setDocDialog(false);
      setStaffDialog(false);
      qc.invalidateQueries({ queryKey: ['clinic-settings'] });
      qc.invalidateQueries({ queryKey: ['me-permissions'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const enabledModules = new Set((data?.modules ?? []).filter((m) => m.enabled).map((m) => m.moduleKey));

  return (
    <AppShell>
      <div className="space-y-8 py-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[14px] text-[#707070]">{data?.clinic.plan} Plan · {data?.clinic.slug}</p>
            <h1 className="text-[36px] font-semibold tracking-[-0.02em] text-[#1d1d1f]">Clinic Settings</h1>
          </div>
        </div>

        {isError && (
          <Card surface="white" className="flex flex-wrap items-center justify-between gap-3 border-red-200 bg-red-50/60">
            <p className="text-[14px] text-red-700">
              {error instanceof Error ? error.message : 'Unable to load clinic settings.'}
            </p>
            <Button size="sm" variant="subtle" onClick={() => refetch()}>
              Retry
            </Button>
          </Card>
        )}
        {isLoading && !data && (
          <Card surface="white" className="space-y-4">
            <div className="flex gap-2">
              <Skeleton className="h-9 w-28 rounded-lg" />
              <Skeleton className="h-9 w-24 rounded-lg" />
              <Skeleton className="h-9 w-20 rounded-lg" />
            </div>
            <TableRowsSkeleton rows={5} cols={4} />
          </Card>
        )}
        {!isClinicAdmin && (
          <Card surface="white" className="border-amber-200 bg-amber-50/60 py-3 text-[13px] text-amber-900">
            Read-only view — only a Clinic Admin can modify permissions, doctors, staff, or clinic profile.
          </Card>
        )}
        <Tabs defaultValue="permissions">
          <TabsList>
            <TabsTrigger value="permissions">Role Permissions</TabsTrigger>
            <TabsTrigger value="doctors">Doctors ({data?.doctors.length ?? 0}/{data?.clinic.maxDoctors ?? 1})</TabsTrigger>
            <TabsTrigger value="staff">Staff ({data?.staff.length ?? 0})</TabsTrigger>
            <TabsTrigger value="clinic">Profile</TabsTrigger>
          </TabsList>

          {/* Tab 1: Frappe-style Role Permissions */}
          <TabsContent value="permissions">
            <Card surface="white" className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-[20px] font-semibold">Role Permission Matrix</h2>
                  <p className="text-[14px] text-[#707070]">Only modules enabled by Super Admin appear here.</p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ROLES.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setSelectedRole(r)}
                      className={`rounded-[999px] px-3.5 py-1.5 text-[12px] font-medium cursor-pointer ${
                        selectedRole === r ? 'bg-[#1d1d1f] text-white' : 'bg-[#f5f5f7] text-[#474747]'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>

              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Module</TableHead>
                    <TableHead>Read</TableHead>
                    <TableHead>Create</TableHead>
                    <TableHead>Update</TableHead>
                    <TableHead>Delete</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {MODULE_CATALOG.filter((m) => enabledModules.has(m.key)).map((mod) => {
                    const perm = (data?.rolePermissions ?? []).find(
                      (p) => p.role === selectedRole && p.moduleKey === mod.key
                    ) ?? { canRead: false, canCreate: false, canUpdate: false, canDelete: false };

                    const toggle = (field: 'canRead' | 'canCreate' | 'canUpdate' | 'canDelete') => {
                      patch.mutate({
                        kind: 'PERMISSION',
                        role: selectedRole,
                        moduleKey: mod.key,
                        canRead: perm.canRead,
                        canCreate: perm.canCreate,
                        canUpdate: perm.canUpdate,
                        canDelete: perm.canDelete,
                        [field]: !perm[field],
                      });
                    };

                    return (
                      <TableRow key={mod.key}>
                        <TableCell>
                          <div className="font-medium">{mod.label}</div>
                          <div className="text-[12px] text-[#707070]">{mod.erpDomain}</div>
                        </TableCell>
                        {(['canRead', 'canCreate', 'canUpdate', 'canDelete'] as const).map((field) => (
                          <TableCell key={field}>
                            <Switch
                              aria-label={`${mod.label} ${field.replace('can', '')}`}
                              checked={perm[field]}
                              disabled={!isRoleAdmin || patch.isPending}
                              onCheckedChange={() => toggle(field)}
                            />
                          </TableCell>
                        ))}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </Card>
          </TabsContent>

          {/* Tab 2: Doctors */}
          <TabsContent value="doctors">
            <Card surface="white" className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-[20px] font-semibold">Doctors</h2>
                {isClinicAdmin && (
                  <Button size="sm" onClick={() => setDocDialog(true)}>
                    <AnimatedIcon icon={Plus} className="h-4 w-4" />
                    Add Doctor
                  </Button>
                )}
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Specialty</TableHead>
                    <TableHead className="text-right">Avg Consult</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(data?.doctors ?? []).map((d) => (
                    <TableRow key={d.id}>
                      <TableCell className="font-medium">{d.name}</TableCell>
                      <TableCell className="text-[#707070]">{d.specialty}</TableCell>
                      <TableCell className="text-right tabular-nums">{d.defaultMins} min</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          </TabsContent>

          {/* Tab 3: Staff */}
          <TabsContent value="staff">
            <Card surface="white" className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-[20px] font-semibold">Staff Accounts</h2>
                {isClinicAdmin && (
                  <Button size="sm" onClick={() => setStaffDialog(true)}>
                    <AnimatedIcon icon={Plus} className="h-4 w-4" />
                    Add Staff
                  </Button>
                )}
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Role</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(data?.staff ?? []).map((s) => (
                    <TableRow key={s.id}>
                      <TableCell className="font-medium">{s.name}</TableCell>
                      <TableCell className="text-[#707070]">{s.email}</TableCell>
                      <TableCell><Badge variant="neutral">{s.role}</Badge></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          </TabsContent>

          {/* Tab 4: Clinic Profile */}
          <TabsContent value="clinic">
            <Card surface="white" className="max-w-lg space-y-4">
              <div>
                <h2 className="text-[20px] font-semibold">Clinic Profile</h2>
                <p className="text-[13px] text-[#757575]">Updates appear on patient trackers and PDF invoices.</p>
              </div>
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  setProfileSaved(false);
                  patch.mutate(
                    { kind: 'CLINIC', ...clinicForm },
                    { onSuccess: () => setProfileSaved(true) }
                  );
                }}
              >
                <div>
                  <label htmlFor="clinic-name" className="mb-1 block text-[12px] font-medium text-[#615d59]">Hospital / Clinic Name</label>
                  <Input id="clinic-name" value={clinicForm.name} onChange={(e) => setClinicForm({ ...clinicForm, name: e.target.value })} required />
                </div>
                <div>
                  <label htmlFor="clinic-phone" className="mb-1 block text-[12px] font-medium text-[#615d59]">WhatsApp Number (10 digits, starts 6-9)</label>
                  <Input
                    id="clinic-phone"
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    value={clinicForm.phone}
                    onChange={(e) => setClinicForm({ ...clinicForm, phone: sanitizeDigits(e.target.value, 10) })}
                    placeholder="9845077880"
                    className="tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="clinic-upi" className="mb-1 block text-[12px] font-medium text-[var(--color-graphite)]">UPI ID (for invoice QR, optional)</label>
                  <Input
                    id="clinic-upi"
                    value={clinicForm.upiId}
                    onChange={(e) => setClinicForm({ ...clinicForm, upiId: e.target.value.trim() })}
                    placeholder="clinic@upi"
                  />
                  {clinicForm.upiId && !isValidUpiId(clinicForm.upiId) && (
                    <p className="mt-1 text-[12px] font-medium text-[#b42318]">Enter a valid UPI ID (e.g. clinic@upi).</p>
                  )}
                </div>
                <div>
                  <label htmlFor="clinic-hours" className="mb-1 block text-[12px] font-medium text-[var(--color-graphite)]">OPD Hours</label>
                  <Input id="clinic-hours" value={clinicForm.opdHours} onChange={(e) => setClinicForm({ ...clinicForm, opdHours: e.target.value })} />
                </div>
                {isClinicAdmin && (
                  <div className="flex items-center gap-3 pt-1">
                    <Button type="submit" disabled={patch.isPending || Boolean(clinicForm.upiId && !isValidUpiId(clinicForm.upiId))}>
                      {patch.isPending ? 'Saving…' : 'Save Profile'}
                    </Button>
                    {profileSaved && (
                      <span className="inline-flex items-center gap-1 text-[13px] font-medium text-emerald-700">
                        <Check className="h-4 w-4" /> Saved
                      </span>
                    )}
                  </div>
                )}
              </form>
            </Card>
          </TabsContent>

        </Tabs>

        <Dialog open={docDialog} onOpenChange={setDocDialog}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Add Doctor</DialogTitle>
              <DialogDescription>Plan allows up to {data?.clinic.maxDoctors ?? 1} active doctors.</DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <Input placeholder="Dr. Name" value={docForm.name} onChange={(e) => setDocForm({ ...docForm, name: e.target.value })} />
              <Input placeholder="Specialty" value={docForm.specialty} onChange={(e) => setDocForm({ ...docForm, specialty: e.target.value })} />
              <Button className="w-full" onClick={() => patch.mutate({ kind: 'ADD_DOCTOR', ...docForm, defaultMins: 10 })}>
                Save Doctor
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        <Dialog open={staffDialog} onOpenChange={setStaffDialog}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Add Staff Login</DialogTitle>
              <DialogDescription>Staff inherits permissions for their assigned role.</DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <Input placeholder="Full Name" value={staffForm.name} onChange={(e) => setStaffForm({ ...staffForm, name: e.target.value })} />
              <Input placeholder="Email" type="email" value={staffForm.email} onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })} />
              <PasswordInput placeholder="Password (min 8 chars)" minLength={8} value={staffForm.password} onChange={(e) => setStaffForm({ ...staffForm, password: e.target.value })} />
              <Select value={staffForm.role} onValueChange={(v) => setStaffForm({ ...staffForm, role: v })}>
                <SelectTrigger>
                  <SelectValue placeholder="Select role" />
                </SelectTrigger>
                <SelectContent>
                  {ROLES.map((r) => (
                    <SelectItem key={r} value={r}>{r}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button className="w-full" onClick={() => patch.mutate({ kind: 'ADD_STAFF', ...staffForm })}>
                Create Staff Account
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </AppShell>
  );
}
