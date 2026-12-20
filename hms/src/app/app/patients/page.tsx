'use client';

import { Fragment, useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageCircle, Plus, Search, Trash2, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '@/components/layout/AppShell';
import { AnimatedIcon } from '@/components/ui/animated-icon';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { PhoneInput, type LookedUpPatient } from '@/components/ui/phone-input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { TableRowsSkeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { isValidPhone10 } from '@/lib/domain';
import { fetchJson } from '@/lib/fetch-json';
import { usePermissions } from '@/lib/use-permissions';
import { useQueueStream } from '@/lib/use-queue-stream';

interface PatientRow {
  id: string;
  mrn: string;
  name: string;
  phone: string;
  gender?: string;
  age?: number | null;
  createdAt?: string;
  preferredLang: string;
  _count: { queueTokens: number; invoices: number };
}

export default function PatientsPage() {
  const qc = useQueryClient();
  const { can } = usePermissions();
  const canCreatePatient = can('PATIENT_MASTER', 'canCreate');
  const canDeletePatient = can('PATIENT_MASTER', 'canDelete');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [openNew, setOpenNew] = useState(false);
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [gender, setGender] = useState('');
  const [age, setAge] = useState('');
  const [bloodGroup, setBloodGroup] = useState('');
  const [allergies, setAllergies] = useState('');
  const [formError, setFormError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [genderFilter, setGenderFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'name' | 'age'>('newest');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [selectedPatient, setSelectedPatient] = useState<PatientRow | null>(null);

  const { data: billingData } = useQuery<{
    invoices: Array<{
      id: string;
      invoiceNo: string;
      total: number;
      status: string;
      paymentMethod: string | null;
      createdAt?: string;
      patient: { id?: string; mrn: string; phone: string };
    }>;
  }>({
    queryKey: ['patient-sheet-bills', selectedPatient?.id],
    queryFn: () => fetchJson(`/api/billing?patientId=${encodeURIComponent(selectedPatient!.id)}&limit=100`, { cache: 'no-store' }),
    enabled: Boolean(selectedPatient),
  });

  const patientBills = billingData?.invoices ?? [];

  useQueueStream({ queryKey: ['patients'] });

  const { data, isLoading, isError, error, refetch } = useQuery<{
    patients: PatientRow[];
    total?: number;
    page?: number;
    totalPages?: number;
  }>({
    queryKey: ['patients', q, page],
    queryFn: () => fetchJson(`/api/patients?q=${encodeURIComponent(q)}&page=${page}&limit=50`),
    refetchInterval: 8000,
  });

  const savePatient = useMutation({
    mutationFn: async () => {
      setFormError('');
      if (!isValidPhone10(phone)) {
        throw new Error('Please enter a valid 10-digit mobile number.');
      }
      if (name.trim().length < 2) {
        throw new Error('Full name must be at least 2 characters.');
      }
      const parsedAge = age ? Number(age) : undefined;
      if (parsedAge !== undefined && (!Number.isInteger(parsedAge) || parsedAge < 0 || parsedAge > 120)) {
        throw new Error('Age must be between 0 and 120.');
      }
      const res = await fetch('/api/patients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          phone,
          ...(gender ? { gender } : {}),
          age: parsedAge,
          ...(bloodGroup ? { bloodGroup } : {}),
          allergies,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(typeof body?.error === 'string' ? body.error : 'Could not save patient record');
      }
      return res.json();
    },
    onSuccess: () => {
      setOpenNew(false);
      setPhone('');
      setName('');
      setGender('');
      setAge('');
      setBloodGroup('');
      setAllergies('');
      setFormError('');
      qc.invalidateQueries({ queryKey: ['patients'] });
      toast.success('Patient record saved');
    },
    onError: (err: Error) => {
      setFormError(err.message);
      toast.error(err.message);
    },
  });

  const deletePatient = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/patients?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error || 'Could not delete patient');
      }
      return res.json();
    },
    onSuccess: () => {
      setConfirmDeleteId(null);
      qc.invalidateQueries({ queryKey: ['patients'] });
      toast.success('Patient deleted');
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const handleFound = (p: LookedUpPatient | null) => {
    if (p) {
      setName(p.name);
      if (p.age) setAge(String(p.age));
      if (p.allergies) setAllergies(p.allergies);
    }
  };

  const filteredPatients = useMemo(() => {
    const list = [...(data?.patients ?? [])].filter((p) => {
      if (genderFilter !== 'ALL' && (p.gender || 'OTHER').toUpperCase() !== genderFilter) return false;
      if (dateFrom && p.createdAt && p.createdAt.slice(0, 10) < dateFrom) return false;
      if (dateTo && p.createdAt && p.createdAt.slice(0, 10) > dateTo) return false;
      return true;
    });
    list.sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'age') return (a.age ?? 0) - (b.age ?? 0);
      if (sortBy === 'oldest') return (a.createdAt || '').localeCompare(b.createdAt || '');
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
    return list;
  }, [data?.patients, genderFilter, dateFrom, dateTo, sortBy]);

  const activeFilterCount =
    (genderFilter !== 'ALL' ? 1 : 0) + (dateFrom ? 1 : 0) + (dateTo ? 1 : 0) + (q.trim() ? 1 : 0);

  const clearFilters = () => {
    setQ('');
    setGenderFilter('ALL');
    setDateFrom('');
    setDateTo('');
    setSortBy('newest');
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[13px] text-[#757575]">Healthcare · Patient Master Index</p>
            <h1 className="text-[32px] font-bold tracking-[-0.02em] text-[#000000]">
              Patients{' '}
              <span className="text-[16px] font-medium text-[var(--color-graphite)] tabular-nums">
                ({data?.total ?? filteredPatients.length} total)
              </span>
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-64">
              <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-[var(--color-stone)]" />
              <Input
                className="pl-10"
                placeholder="Search name, phone, MRN…"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setPage(1);
                }}
              />
            </div>
            {canCreatePatient && (
              <Button onClick={() => setOpenNew(true)}>
                <AnimatedIcon icon={Plus} className="h-4 w-4" />
                Register Patient
              </Button>
            )}
          </div>
        </div>

        <Card surface="white" className="relative z-20 mb-4 overflow-visible p-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="w-full sm:w-40">
              <Select value={genderFilter} onValueChange={setGenderFilter}>
                <SelectTrigger>
                  <SelectValue placeholder="Gender" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Genders</SelectItem>
                  <SelectItem value="MALE">Male</SelectItem>
                  <SelectItem value="FEMALE">Female</SelectItem>
                  <SelectItem value="OTHER">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="w-full sm:w-44">
              <Select value={sortBy} onValueChange={(v) => setSortBy(v as typeof sortBy)}>
                <SelectTrigger>
                  <SelectValue placeholder="Sort by" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="newest">Newest First</SelectItem>
                  <SelectItem value="oldest">Oldest First</SelectItem>
                  <SelectItem value="name">Name (A–Z)</SelectItem>
                  <SelectItem value="age">Age (Low–High)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Input
              type="date"
              aria-label="Filter by registered date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setDateTo(e.target.value);
              }}
              className="w-full sm:w-44"
            />
            {activeFilterCount > 0 && (
              <Button type="button" variant="subtle" size="sm" onClick={clearFilters}>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Clear filters ({activeFilterCount})
              </Button>
            )}
          </div>
        </Card>

        <Card surface="white">
          {isError ? (
            <div className="flex flex-wrap items-center justify-between gap-3 py-6">
              <p className="text-[14px] text-red-700">
                {error instanceof Error ? error.message : 'Failed to load patients.'}
              </p>
              <Button size="sm" variant="subtle" onClick={() => refetch()}>
                Retry
              </Button>
            </div>
          ) : isLoading ? (
            <TableRowsSkeleton rows={6} cols={4} />
          ) : filteredPatients.length === 0 ? (
            <EmptyState
              icon={Users}
              illustration={q ? 'mascot' : 'reception'}
              mood={q ? 'search' : 'calm'}
              title={q ? 'No matching patients' : 'No patient records found yet'}
              description={
                q
                  ? `No patient matched "${q}". Try another 10-digit phone number or register a new patient.`
                  : 'Register your first patient or issue an OPD token — records are automatically linked by 10-digit mobile number.'
              }
              actionLabel={canCreatePatient ? 'Register Patient' : undefined}
              onAction={canCreatePatient ? () => setOpenNew(true) : undefined}
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>MRN</TableHead>
                  <TableHead>Patient</TableHead>
                  <TableHead>Mobile</TableHead>
                  <TableHead className="text-right">History</TableHead>
                  {canDeletePatient && <TableHead className="text-right">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredPatients.map((p) => {
                  const isConfirming = confirmDeleteId === p.id;
                  return (
                    <Fragment key={p.id}>
                      <TableRow
                        onClick={() => setSelectedPatient(p)}
                        className="cursor-pointer transition-colors hover:bg-[#f6f5f4]/70"
                      >
                        <TableCell className="text-[13px] font-medium text-[#757575] tabular-nums">{p.mrn}</TableCell>
                        <TableCell className="font-medium">{p.name}</TableCell>
                        <TableCell className="tabular-nums">{p.phone}</TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex gap-1.5">
                            <Badge variant="blue">{p._count.queueTokens} {p._count.queueTokens === 1 ? 'visit' : 'visits'}</Badge>
                            <Badge variant="neutral">{p._count.invoices} {p._count.invoices === 1 ? 'bill' : 'bills'}</Badge>
                          </div>
                        </TableCell>
                        {canDeletePatient && (
                          <TableCell className="text-right">
                            <Button
                              type="button"
                              variant="subtle"
                              size="sm"
                              aria-label={`Delete ${p.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmDeleteId(isConfirming ? null : p.id);
                              }}
                              className="min-h-[44px] min-w-[44px] px-2.5 text-[var(--color-vermillion)] hover:bg-[#e32d14]/10"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </TableCell>
                        )}
                      </TableRow>
                      {canDeletePatient && isConfirming && (
                        <TableRow className="animate-reveal-mask bg-[#e32d14]/5">
                          <TableCell colSpan={5} className="py-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                              <span className="font-medium text-[var(--color-charcoal)]">
                                Delete <strong>{p.name}</strong> ({p.mrn})? Only patients with no visit or billing records can be deleted.
                              </span>
                              <div className="flex items-center gap-2">
                                <Button
                                  type="button"
                                  variant="subtle"
                                  size="sm"
                                  onClick={() => setConfirmDeleteId(null)}
                                >
                                  Cancel
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  disabled={deletePatient.isPending}
                                  onClick={() => deletePatient.mutate(p.id)}
                                  className="bg-[var(--color-vermillion)] text-white hover:bg-[#c8230e]"
                                >
                                  {deletePatient.isPending ? 'Deleting…' : 'Confirm Delete'}
                                </Button>
                              </div>
                            </div>
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
          )}
          {(data?.totalPages ?? 1) > 1 && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-black/[0.06] pt-3 text-[13px] text-[var(--color-graphite)]">
              <span className="tabular-nums">
                Page {data?.page ?? page} of {data?.totalPages ?? 1} · {data?.total ?? 0} patients
              </span>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="subtle" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                  Previous
                </Button>
                <Button size="sm" variant="subtle" disabled={page >= (data?.totalPages ?? 1)} onClick={() => setPage((p) => p + 1)}>
                  Next
                </Button>
              </div>
            </div>
          )}
        </Card>

        <Sheet open={openNew} onOpenChange={setOpenNew}>
          <SheetContent>
            <SheetHeader>
              <SheetTitle>Register or Update Patient</SheetTitle>
              <SheetDescription>Enter 10-digit mobile to auto-recall existing patient records.</SheetDescription>
            </SheetHeader>
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                savePatient.mutate();
              }}
            >
              <PhoneInput autoFocus value={phone} onChange={setPhone} onPatientFound={handleFound} />
              <Input placeholder="Full Name" value={name} onChange={(e) => setName(e.target.value)} required />
              <div className="grid grid-cols-2 gap-3">
                <Select value={gender || 'UNSPECIFIED'} onValueChange={(v) => setGender(v === 'UNSPECIFIED' ? '' : v)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Gender (optional)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="UNSPECIFIED">Gender (optional)</SelectItem>
                    <SelectItem value="Male">Male</SelectItem>
                    <SelectItem value="Female">Female</SelectItem>
                    <SelectItem value="Other">Other</SelectItem>
                  </SelectContent>
                </Select>
                <Input type="number" inputMode="numeric" min={0} max={120} placeholder="Age (optional)" value={age} onChange={(e) => setAge(e.target.value)} />
              </div>
              <Input placeholder="Blood Group (optional, e.g. O+)" maxLength={10} value={bloodGroup} onChange={(e) => setBloodGroup(e.target.value)} />
              <Input placeholder="Known Allergies (optional)" maxLength={200} value={allergies} onChange={(e) => setAllergies(e.target.value)} />
              {formError && (
                <p role="alert" className="rounded-[8px] bg-[#e32d14]/10 px-3 py-2 text-[13px] font-medium text-[var(--color-vermillion)]">
                  {formError}
                </p>
              )}
              <Button type="submit" className="w-full" disabled={savePatient.isPending || !isValidPhone10(phone)}>
                {savePatient.isPending ? 'Saving…' : 'Save Patient Record'}
              </Button>
            </form>
          </SheetContent>
        </Sheet>

        <Sheet open={Boolean(selectedPatient)} onOpenChange={(open) => !open && setSelectedPatient(null)}>
          <SheetContent>
            {selectedPatient && (
              <>
                <SheetHeader>
                  <SheetTitle>{selectedPatient.name}</SheetTitle>
                  <SheetDescription>
                    {selectedPatient.mrn} · {selectedPatient.phone}
                    {selectedPatient.age != null ? ` · ${selectedPatient.age} yrs` : ''}
                    {selectedPatient.gender ? ` · ${selectedPatient.gender}` : ''}
                  </SheetDescription>
                </SheetHeader>

                <div className="mt-4 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="subtle"
                    onClick={async () => {
                      try {
                        const res = await fetch('/api/whatsapp/send', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            phone: selectedPatient.phone,
                            patientName: selectedPatient.name,
                          }),
                        });
                        const d = await res.json().catch(() => ({}));
                        if (d.status === 'SENT') {
                          toast.success('WhatsApp message sent');
                        } else if (d.whatsappUrl) {
                          window.open(d.whatsappUrl, '_blank', 'noopener,noreferrer');
                          toast.success('Opened WhatsApp link (manual send)');
                        } else {
                          toast.error(d.error || 'WhatsApp send failed');
                        }
                      } catch {
                        toast.error('Could not send WhatsApp message');
                      }
                    }}
                  >
                    <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    Resend WhatsApp
                  </Button>
                  <Link href="/app/billing" className="inline-flex min-h-[44px] items-center rounded-[8px] border border-black/15 px-3.5 py-2 text-[14px] font-medium hover:bg-[var(--color-paper-warmth)]">
                    New Bill
                  </Link>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      try {
                        const res = await fetch(
                          `/api/billing?patientId=${encodeURIComponent(selectedPatient.id)}&limit=1`,
                          { cache: 'no-store' }
                        );
                        const d = await res.json();
                        const inv = (d?.invoices ?? [])[0];
                        if (!inv) {
                          toast.error('No invoice found for this patient yet.');
                          return;
                        }
                        window.open(`/api/billing/${inv.id}/pdf`, '_blank', 'noopener');
                      } catch {
                        toast.error('Could not open invoice PDF.');
                      }
                    }}
                  >
                    Invoice PDF
                  </Button>
                </div>

                <Tabs defaultValue="demographics" className="mt-5">
                  <TabsList className="w-full justify-start overflow-x-auto">
                    <TabsTrigger value="demographics">Demographics</TabsTrigger>
                    <TabsTrigger value="visits">Visits ({selectedPatient._count.queueTokens})</TabsTrigger>
                    <TabsTrigger value="bills">Bills ({selectedPatient._count.invoices})</TabsTrigger>
                  </TabsList>
                  <TabsContent value="demographics" className="space-y-3 text-[14px]">
                    <div className="rounded-[8px] border border-black/[0.08] p-3.5 space-y-2">
                      <div className="flex justify-between"><span className="text-[#615d59]">MRN</span><span className="font-medium tabular-nums">{selectedPatient.mrn}</span></div>
                      <div className="flex justify-between"><span className="text-[#615d59]">Mobile</span><span className="font-medium tabular-nums">{selectedPatient.phone}</span></div>
                      <div className="flex justify-between"><span className="text-[#615d59]">Language</span><span className="font-medium">{selectedPatient.preferredLang || 'en'}</span></div>
                    </div>
                  </TabsContent>
                  <TabsContent value="visits" className="text-[14px] text-[#615d59]">
                    Total OPD visits recorded: <span className="font-semibold text-[#111111] tabular-nums">{selectedPatient._count.queueTokens}</span>
                  </TabsContent>
                  <TabsContent value="bills" className="space-y-2.5 text-[14px]">
                    {patientBills.length === 0 ? (
                      <p className="text-[#615d59]">No invoices generated yet.</p>
                    ) : (
                      patientBills.map((inv) => (
                        <div
                          key={inv.id}
                          className="flex items-center justify-between gap-2 rounded-[8px] border border-black/[0.08] px-3 py-2.5"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-[#111111] tabular-nums">{inv.invoiceNo}</div>
                            <div className="text-[12px] text-[#615d59] tabular-nums">
                              ₹{inv.total} · {inv.status}
                              {inv.paymentMethod ? ` (${inv.paymentMethod})` : ''}
                            </div>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => window.open(`/api/billing/${inv.id}/pdf`, '_blank', 'noopener')}
                          >
                            PDF
                          </Button>
                        </div>
                      ))
                    )}
                  </TabsContent>
                </Tabs>
              </>
            )}
          </SheetContent>
        </Sheet>
      </div>
    </AppShell>
  );
}
