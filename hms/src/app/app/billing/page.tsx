'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CreditCard, FileDown, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '@/components/layout/AppShell';
import { AnimatedIcon } from '@/components/ui/animated-icon';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { PhoneInput, type LookedUpPatient } from '@/components/ui/phone-input';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { TableRowsSkeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { fetchJson } from '@/lib/fetch-json';
import { usePermissions } from '@/lib/use-permissions';
import { useQueueStream } from '@/lib/use-queue-stream';

interface BillingResponse {
  clinic: {
    upiId: string;
    name: string;
    countryCode: string;
    logoUrl?: string;
    brandColor?: string;
  };
  invoices: Array<{
    id: string;
    invoiceNo: string;
    total: number;
    status: 'UNPAID' | 'PARTIAL' | 'PAID';
    paymentMethod: string | null;
    createdAt?: string;
    source?: string;
    patient: { name: string; phone: string; mrn: string };
    queueToken?: { tokenNumber: number; shift: string } | null;
  }>;
  total?: number;
  page?: number;
  totalPages?: number;
  totalRevenue?: number;
  paidRevenue?: number;
}

export default function BillingPage() {
  const qc = useQueryClient();
  const { can } = usePermissions();
  const canCreateBilling = can('OPD_BILLING', 'canCreate');
  const canUpdateBilling = can('OPD_BILLING', 'canUpdate');
  const [newOpen, setNewOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [phone, setPhone] = useState('');
  const [selectedPatient, setSelectedPatient] = useState<LookedUpPatient | null>(null);
  const [discount, setDiscount] = useState(0);
  const [items, setItems] = useState<Array<{ label: string; qty: number; rate: number }>>([
    { label: 'OPD Procedure / Dressing', qty: 1, rate: 500 },
  ]);

  useQueueStream({ queryKey: ['billing'] });

  const { data, isLoading, isError, error, refetch } = useQuery<BillingResponse>({
    queryKey: ['billing', page],
    queryFn: () => fetchJson<BillingResponse>(`/api/billing?page=${page}&limit=50`, { cache: 'no-store' }),
    refetchInterval: 5000,
  });

  const createInvoice = useMutation({
    mutationFn: async () => {
      if (!selectedPatient) throw new Error('Enter a registered 10-digit patient mobile number');
      const res = await fetch('/api/billing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patientId: selectedPatient.id,
          items: items.filter((i) => i.label.trim()),
          discount,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(typeof body?.error === 'string' ? body.error : 'Could not create invoice');
      }
      return res.json();
    },
    onSuccess: () => {
      setNewOpen(false);
      setPhone('');
      setSelectedPatient(null);
      setDiscount(0);
      setItems([{ label: 'OPD Procedure / Dressing', qty: 1, rate: 500 }]);
      toast.success('Invoice created');
      return qc.refetchQueries({ queryKey: ['billing'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const settle = useMutation({
    mutationFn: async (payload: { invoiceId: string; paymentMethod: 'UPI' | 'CASH' | 'CARD' }) => {
      const res = await fetch('/api/billing', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(typeof body?.error === 'string' ? body.error : 'Could not settle invoice');
      }
      return res.json();
    },
    onSuccess: () => {
      toast.success('Invoice marked as paid');
      return qc.refetchQueries({ queryKey: ['billing'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[13px] text-[#757575]">
              Accounts · Sales Invoice · UPI: <code className="text-[#111111]">{data?.clinic.upiId || 'Not set'}</code>
            </p>
            <h1 className="text-[32px] font-bold tracking-[-0.02em] text-[#000000]">
              OPD Billing &amp; PDF Invoices{' '}
              <span className="text-[16px] font-medium text-[var(--color-graphite)] tabular-nums">
                ({data?.total ?? (data?.invoices ?? []).length} total · ₹{data?.paidRevenue ?? 0} collected / ₹{data?.totalRevenue ?? (data?.invoices ?? []).reduce((s, i) => s + i.total, 0)})
              </span>
            </h1>
          </div>
          {canCreateBilling && (
            <Button onClick={() => setNewOpen(true)}>
              <AnimatedIcon icon={Plus} className="h-4 w-4" />
              New Invoice
            </Button>
          )}
        </div>

        <Card surface="white">
          {isError ? (
            <div className="flex flex-wrap items-center justify-between gap-3 py-6">
              <p className="text-[14px] text-red-700">
                {error instanceof Error ? error.message : 'Failed to load invoices.'}
              </p>
              <Button size="sm" variant="subtle" onClick={() => refetch()}>
                Retry
              </Button>
            </div>
          ) : isLoading ? (
            <TableRowsSkeleton rows={6} cols={5} />
          ) : (data?.invoices ?? []).length === 0 ? (
            <EmptyState
              icon={CreditCard}
              title="No invoices generated yet"
              description="Invoices are automatically drafted when a Doctor completes an OPD consultation, or you can create a manual invoice."
              actionLabel={canCreateBilling ? 'New Invoice' : undefined}
              onAction={canCreateBilling ? () => setNewOpen(true) : undefined}
            />
          ) : (
            <>
              <div className="space-y-3 md:hidden">
                {(data?.invoices ?? []).map((inv) => {
                  return (
                    <div key={inv.id} className="rounded-[12px] border border-black/[0.08] p-3.5 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold tabular-nums text-[14px]">{inv.invoiceNo}</div>
                          <div className="text-[13px] font-medium">{inv.patient.name}</div>
                          <div className="text-[11px] text-[#757575] tabular-nums">
                            {inv.patient.mrn} · {inv.source === 'QR' ? 'Online' : 'Offline Desk'}
                          </div>
                        </div>
                        <div className="text-right space-y-1">
                          <div className="text-[16px] font-semibold tabular-nums">₹{inv.total}</div>
                          <Badge variant={inv.status === 'PAID' ? 'success' : 'ember'}>
                            {inv.status}
                            {inv.paymentMethod ? ` · ${inv.paymentMethod}` : ''}
                          </Badge>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <a
                          href={`/api/billing/${inv.id}/pdf`}
                          target="_blank"
                          rel="noreferrer"
                          className={buttonVariants({ size: 'sm', variant: 'ghost' })}
                        >
                          <AnimatedIcon icon={FileDown} className="h-3.5 w-3.5" />
                          PDF
                        </a>
                        {canUpdateBilling && inv.status !== 'PAID' && (
                          <>
                            <Button
                              size="sm"
                              onClick={() => settle.mutate({ invoiceId: inv.id, paymentMethod: 'UPI' })}
                            >
                              <AnimatedIcon icon={Check} className="h-3.5 w-3.5" />
                              UPI
                            </Button>
                            <Button
                              size="sm"
                              variant="subtle"
                              onClick={() => settle.mutate({ invoiceId: inv.id, paymentMethod: 'CASH' })}
                            >
                              Cash
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Invoice</TableHead>
                      <TableHead>Patient</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(data?.invoices ?? []).map((inv) => {
                      return (
                        <TableRow key={inv.id}>
                          <TableCell>
                            <div className="font-semibold tabular-nums">{inv.invoiceNo}</div>
                            <div className="text-[11px] text-[#757575]">
                              {inv.source === 'QR' ? 'Online' : 'Offline Desk'}
                              {inv.queueToken ? ` · Token #${String(inv.queueToken.tokenNumber).padStart(3, '0')}` : ''}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="font-medium">{inv.patient.name}</div>
                            <div className="text-[12px] text-[#757575] tabular-nums">{inv.patient.mrn}</div>
                          </TableCell>
                          <TableCell>
                            <Badge variant={inv.status === 'PAID' ? 'success' : 'ember'}>
                              {inv.status}
                              {inv.paymentMethod ? ` · ${inv.paymentMethod}` : ''}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right text-[17px] font-semibold tabular-nums">
                            ₹{inv.total}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="inline-flex flex-wrap justify-end gap-2">
                              <a
                                href={`/api/billing/${inv.id}/pdf`}
                                target="_blank"
                                rel="noreferrer"
                                className={buttonVariants({ size: 'sm', variant: 'ghost' })}
                              >
                                <AnimatedIcon icon={FileDown} className="h-3.5 w-3.5" />
                                PDF
                              </a>
                              {canUpdateBilling && inv.status !== 'PAID' && (
                                <>
                                  <Button
                                    size="sm"
                                    onClick={() => settle.mutate({ invoiceId: inv.id, paymentMethod: 'UPI' })}
                                  >
                                    <AnimatedIcon icon={Check} className="h-3.5 w-3.5" />
                                    UPI
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="subtle"
                                    onClick={() => settle.mutate({ invoiceId: inv.id, paymentMethod: 'CASH' })}
                                  >
                                    Cash
                                  </Button>
                                </>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
          {(data?.totalPages ?? 1) > 1 && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-black/[0.06] pt-3 text-[13px] text-[var(--color-graphite)]">
              <span className="tabular-nums">
                Page {data?.page ?? page} of {data?.totalPages ?? 1} · {data?.total ?? 0} invoices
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

        <Sheet open={newOpen} onOpenChange={setNewOpen}>
          <SheetContent>
            <SheetHeader>
              <SheetTitle>Create Manual Invoice</SheetTitle>
              <SheetDescription>Look up a registered patient by 10-digit mobile number.</SheetDescription>
            </SheetHeader>
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                createInvoice.mutate();
              }}
            >
              <PhoneInput
                autoFocus
                value={phone}
                onChange={setPhone}
                onPatientFound={setSelectedPatient}
              />

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-medium text-[#111111]">Line Items</span>
                  <Button
                    type="button"
                    variant="subtle"
                    size="sm"
                    onClick={() => setItems([...items, { label: '', qty: 1, rate: 0 }])}
                  >
                    <Plus className="h-3.5 w-3.5" /> Add
                  </Button>
                </div>
                {items.map((item, idx) => (
                  <div key={idx} className="grid grid-cols-12 items-center gap-2">
                    <Input
                      className="col-span-7"
                      placeholder="Service / Item"
                      value={item.label}
                      onChange={(e) => {
                        const copy = [...items];
                        copy[idx].label = e.target.value;
                        setItems(copy);
                      }}
                      required
                    />
                    <Input
                      type="number"
                      inputMode="numeric"
                      className="col-span-4 tabular-nums"
                      placeholder="₹"
                      value={item.rate}
                      onChange={(e) => {
                        const copy = [...items];
                        copy[idx].rate = Number(e.target.value) || 0;
                        setItems(copy);
                      }}
                      required
                    />
                    <button
                      type="button"
                      aria-label="Remove line item"
                      onClick={() => setItems(items.filter((_, i) => i !== idx))}
                      className="col-span-1 flex h-10 items-center justify-center rounded-[8px] text-[#757575] hover:bg-black/5"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>

              <div>
                <label className="mb-1 block text-[12px] font-medium text-[#615d59]">Discount (₹)</label>
                <Input
                  type="number"
                  inputMode="numeric"
                  className="tabular-nums"
                  value={discount}
                  onChange={(e) => setDiscount(Number(e.target.value) || 0)}
                />
              </div>

              <Button
                type="submit"
                className="w-full"
                disabled={createInvoice.isPending || !selectedPatient}
              >
                {createInvoice.isPending ? 'Creating…' : 'Create Invoice'}
              </Button>
            </form>
          </SheetContent>
        </Sheet>
      </div>
    </AppShell>
  );
}
