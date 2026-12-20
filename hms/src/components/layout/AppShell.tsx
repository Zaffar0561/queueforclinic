'use client';

import Link from 'next/link';
import { useEffect, useLayoutEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { signOut } from 'next-auth/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Activity,
  BarChart3,
  Command as CommandIcon,
  CreditCard,
  KeyRound,
  LayoutGrid,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Power,
  Settings,
  Shield,
  Stethoscope,
  UserCog,
  Users,
} from 'lucide-react';
import { AnimatedIcon, AnimatedIconSwap } from '@/components/ui/animated-icon';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { CommandPalette } from '@/components/layout/CommandPalette';
import { usePermissions, type MePermissionsResponse } from '@/lib/use-permissions';
import { cn } from '@/lib/utils';

const NAV_LINKS = [
  { href: '/app/dashboard', label: 'Workspace', moduleKey: null, icon: LayoutGrid },
  { href: '/app/desk', label: 'Queue Desk', moduleKey: 'OPD_QUEUE', icon: Activity },
  { href: '/app/doctor', label: 'Doctor OPD', moduleKey: 'OPD_QUEUE', icon: Stethoscope },
  { href: '/app/patients', label: 'Patients', moduleKey: 'PATIENT_MASTER', icon: Users },
  { href: '/app/billing', label: 'Billing', moduleKey: 'OPD_BILLING', icon: CreditCard },
  { href: '/app/analytics', label: 'Analytics', moduleKey: 'OPD_QUEUE', icon: BarChart3 },
  { href: '/app/settings', label: 'Settings', moduleKey: 'SETTINGS', icon: Settings },
  { href: '/app/profile', label: 'My Profile', moduleKey: null, icon: UserCog },
  { href: '/app/change-password', label: 'Change Password', moduleKey: null, icon: KeyRound },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const qc = useQueryClient();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [sidebarReady, setSidebarReady] = useState(false);
  const [opdPromptOpen, setOpdPromptOpen] = useState(false);
  const [nowLabel, setNowLabel] = useState('');

  useEffect(() => {
    const fmt = () =>
      new Intl.DateTimeFormat('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
        weekday: 'short',
        day: '2-digit',
        month: 'short',
      }).format(new Date());
    setNowLabel(fmt());
    const id = setInterval(() => setNowLabel(fmt()), 15_000);
    return () => clearInterval(id);
  }, []);

  const { data, isSuperAdmin, isDoctor, can, canAccessPage } = usePermissions();

  const canViewOpdStatus = !isSuperAdmin && can('OPD_QUEUE', 'canRead');
  const canToggleOpd = !isSuperAdmin && !isDoctor && can('OPD_QUEUE', 'canUpdate');
  const opdBookingOpen = data?.clinic?.opdBookingOpen ?? true;
  const visibleLinks = NAV_LINKS.filter((l) => canAccessPage(l.href));

  const toggleOpdMutation = useMutation({
    mutationFn: async (nextOpen: boolean) => {
      const res = await fetch('/api/queue', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'TOGGLE_OPD_BOOKING', opdBookingOpen: nextOpen }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(
          typeof body?.error === 'string'
            ? body.error
            : 'Could not update OPD booking status'
        );
      }
      return res.json();
    },
    onSuccess: (_res, nextOpen) => {
      qc.setQueryData<MePermissionsResponse>(['me-permissions'], (old) =>
        old && old.clinic ? { ...old, clinic: { ...old.clinic, opdBookingOpen: nextOpen } } : old
      );
      qc.invalidateQueries({ queryKey: ['me-permissions'] });
      qc.invalidateQueries({ queryKey: ['public-queue'] });
      setOpdPromptOpen(false);
      toast.success(nextOpen ? 'OPD Booking is now LIVE for patients' : 'OPD Booking paused');
    },
    onError: (err: Error) => toast.error(err.message || 'Could not update OPD booking status'),
  });

  useEffect(() => {
    if (canToggleOpd && data?.clinic && data.clinic.opdBookingOpen === false) {
      try {
        const dismissed = sessionStorage.getItem('qf_opd_prompt_dismissed');
        if (!dismissed) setOpdPromptOpen(true);
      } catch {
        setOpdPromptOpen(true);
      }
    }
  }, [canToggleOpd, data?.clinic]);

  useLayoutEffect(() => {
    try {
      const saved = localStorage.getItem('qf_sidebar_collapsed');
      if (saved === '1') setCollapsed(true);
    } catch {
      // ignore
    }
    setSidebarReady(true);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const handleChange = () => {
      if (mq.matches) setMobileOpen(false);
    };
    handleChange();
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  const toggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('qf_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  return (
    <div className="flex min-h-[100dvh] bg-[var(--color-paper-warmth)] text-[var(--color-charcoal)]">
      <CommandPalette />

      {/* Desktop Left Sidebar */}
      <aside
        className={cn(
          'sticky top-0 hidden h-screen shrink-0 flex-col border-r border-black/[0.08] bg-[var(--color-pure-white)] md:flex',
          sidebarReady && 'transition-[width] duration-200',
          collapsed ? 'w-[72px]' : 'w-60'
        )}
      >
        {/* Brand Header */}
        <div
          className={cn(
            'flex h-16 items-center border-b border-black/[0.06]',
            collapsed ? 'justify-center px-2' : 'justify-between px-3.5'
          )}
        >
          {!collapsed && (
            <Link
              href={isSuperAdmin ? '/superadmin' : '/app/dashboard'}
              className="flex min-w-0 items-center gap-2.5 text-[15px] font-semibold tracking-[-0.015em] text-[var(--color-ink-black)]"
            >
              {data?.clinic?.logoUrl ? (
                <img
                  src={data.clinic.logoUrl}
                  alt={data.clinic.name}
                  className="h-8 w-8 shrink-0 rounded-lg border border-black/[0.08] bg-white object-contain p-0.5"
                />
              ) : (
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--color-notion-blue)] text-[13px] font-bold text-white">
                  {(data?.clinic?.name ?? 'QF').slice(0, 2).toUpperCase()}
                </span>
              )}
              <span className="truncate">{data?.clinic?.name ?? 'QueueForClinic'}</span>
            </Link>
          )}
          <button
            type="button"
            onClick={toggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[var(--color-stone)] hover:bg-[var(--color-paper-warmth)] hover:text-[var(--color-charcoal)] cursor-pointer"
          >
            <AnimatedIconSwap
              active={collapsed}
              iconA={PanelLeftClose}
              iconB={PanelLeftOpen}
              className="h-4 w-4"
            />
          </button>
        </div>

        {/* Quick Command Search */}
        {!collapsed && (
          <div className="px-3 pt-3">
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('open-command-palette'))}
              className="flex w-full items-center justify-between rounded-[8px] border border-black/[0.08] bg-[var(--color-paper-warmth)] px-3 py-2 text-[12px] text-[var(--color-graphite)] transition hover:border-[var(--color-notion-blue)]/40 hover:text-[var(--color-notion-blue)] cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <CommandIcon className="h-3.5 w-3.5" /> Quick jump…
              </span>
              <kbd className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[var(--color-stone)]">
                ⌘K
              </kbd>
            </button>
          </div>
        )}

        {/* Sidebar Navigation Links */}
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Sidebar Navigation">
          {isSuperAdmin ? (
            <>
              <Link
                href="/superadmin"
                title="Hospitals"
                className={cn(
                  'group flex min-h-[42px] items-center gap-3 rounded-[9px] px-3 text-[14px] font-medium transition-colors',
                  pathname === '/superadmin'
                    ? 'bg-[var(--color-sky-tint)] text-[var(--color-notion-blue)] font-semibold'
                    : 'text-black/65 hover:bg-[var(--color-paper-warmth)] hover:text-black',
                  collapsed && 'justify-center px-0'
                )}
              >
                <AnimatedIcon icon={Shield} className="h-4 w-4 shrink-0" />
                {!collapsed && <span>Hospitals</span>}
              </Link>
              <Link
                href="/superadmin/new"
                title="Add Hospital"
                className={cn(
                  'group flex min-h-[42px] items-center gap-3 rounded-[9px] px-3 text-[14px] font-medium transition-colors',
                  pathname === '/superadmin/new'
                    ? 'bg-[var(--color-sky-tint)] text-[var(--color-notion-blue)] font-semibold'
                    : 'text-black/65 hover:bg-[var(--color-paper-warmth)] hover:text-black',
                  collapsed && 'justify-center px-0'
                )}
              >
                <AnimatedIcon icon={Plus} className="h-4 w-4 shrink-0" />
                {!collapsed && <span>Add Hospital</span>}
              </Link>
            </>
          ) : (
            visibleLinks.map((l) => {
              const active = pathname.startsWith(l.href);
              return (
                <Link
                  key={l.href}
                  href={l.href}
                  title={l.label}
                  className={cn(
                    'group flex min-h-[42px] items-center gap-3 rounded-[9px] px-3 text-[14px] font-medium transition-colors',
                    active
                      ? 'bg-[var(--color-sky-tint)] text-[var(--color-notion-blue)] font-semibold'
                      : 'text-black/65 hover:bg-[var(--color-paper-warmth)] hover:text-black',
                    collapsed && 'justify-center px-0'
                  )}
                >
                  <AnimatedIcon icon={l.icon} className="h-4 w-4 shrink-0" />
                  {!collapsed && <span className="truncate">{l.label}</span>}
                </Link>
              );
            })
          )}
        </nav>

        {/* Sidebar Footer: OPD Toggle, User & Sign Out */}
        <div className="border-t border-black/[0.06] p-3 space-y-2.5">
          {canViewOpdStatus && (
            <div
              className={cn(
                'flex items-center justify-between rounded-[9px] border px-3 py-2 transition-colors',
                opdBookingOpen
                  ? 'border-emerald-500/25 bg-emerald-500/5'
                  : 'border-amber-500/30 bg-amber-500/10',
                collapsed && 'justify-center px-1.5'
              )}
              title={
                canToggleOpd
                  ? opdBookingOpen
                    ? 'OPD Booking is Open'
                    : 'OPD Booking is Paused'
                  : `OPD Booking is ${opdBookingOpen ? 'Open' : 'Paused'} (managed by Reception / Admin)`
              }
            >
              {!collapsed && (
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold text-[var(--color-ink-black)]">
                    OPD Booking
                  </div>
                  <div
                    className={cn(
                      'text-[11px] font-medium',
                      opdBookingOpen ? 'text-emerald-700' : 'text-amber-700'
                    )}
                  >
                    {opdBookingOpen ? 'Live & Accepting' : 'Paused'}
                  </div>
                </div>
              )}
              {canToggleOpd ? (
                <Switch
                  aria-label="Toggle OPD Booking"
                  checked={opdBookingOpen}
                  disabled={toggleOpdMutation.isPending}
                  onCheckedChange={(checked) => toggleOpdMutation.mutate(checked)}
                />
              ) : (
                <span
                  aria-label={opdBookingOpen ? 'OPD Booking Live' : 'OPD Booking Paused'}
                  className={cn(
                    'h-2.5 w-2.5 shrink-0 rounded-full',
                    opdBookingOpen ? 'bg-emerald-500' : 'bg-amber-500'
                  )}
                />
              )}
            </div>
          )}

          {!collapsed && data?.user && (
            <div className="rounded-[9px] bg-[var(--color-paper-warmth)] px-3 py-2">
              <div className="truncate text-[13px] font-semibold text-[var(--color-ink-black)]">
                {data.user.name}
              </div>
              <div className="mt-1 flex items-center gap-1.5">
                <Badge variant="neutral" className="text-[10px]">
                  {data.user.role === 'DOCTOR' ? 'Doctor / Admin' : data.user.role === 'CLINIC_ADMIN' ? 'Doctor / Admin' : data.user.role.replace('_', ' ')}
                </Badge>
                {data.clinic && (
                  <Badge variant="marigold" className="text-[10px]">
                    {data.clinic.plan}
                  </Badge>
                )}
              </div>
            </div>
          )}
          <Button
            variant="subtle"
            size="sm"
            className={cn('w-full', collapsed ? 'justify-center px-0' : 'justify-start')}
            onClick={() => signOut({ callbackUrl: '/login' })}
            title="Sign out"
          >
            <AnimatedIcon icon={LogOut} className="h-3.5 w-3.5 shrink-0" />
            {!collapsed && <span>Sign out</span>}
          </Button>
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Top Bar */}
        <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-black/[0.08] bg-[var(--color-pure-white)]/90 px-4 backdrop-blur-md md:hidden">
          <div className="flex items-center gap-3">
            <Button
              variant="subtle"
              size="icon"
              className="h-10 w-10"
              aria-label="Open navigation menu"
              onClick={() => setMobileOpen(true)}
            >
              <Menu className="h-4 w-4" />
            </Button>
            <Link
              href={isSuperAdmin ? '/superadmin' : '/app/dashboard'}
              className="truncate text-[15px] font-semibold tracking-[-0.015em] text-[var(--color-ink-black)]"
            >
              {data?.clinic?.name ?? 'QueueForClinic'}
            </Link>
          </div>
          <Button
            variant="subtle"
            size="sm"
            onClick={() => signOut({ callbackUrl: '/login' })}
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </Button>
        </header>

        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetContent className="max-w-xs">
            <SheetHeader>
              <SheetTitle>{data?.clinic?.name ?? 'QueueForClinic'}</SheetTitle>
            </SheetHeader>
            <nav className="flex flex-col gap-1.5">
              {isSuperAdmin ? (
                <>
                  <Link
                    href="/superadmin"
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      'flex min-h-[44px] items-center gap-3 rounded-[8px] px-3.5 text-[15px] font-medium',
                      pathname === '/superadmin'
                        ? 'bg-[var(--color-sky-tint)] text-[var(--color-notion-blue)]'
                        : 'text-black/70 hover:bg-[var(--color-paper-warmth)]'
                    )}
                  >
                    <Shield className="h-4 w-4" />
                    Hospitals
                  </Link>
                  <Link
                    href="/superadmin/new"
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      'flex min-h-[44px] items-center gap-3 rounded-[8px] px-3.5 text-[15px] font-medium',
                      pathname === '/superadmin/new'
                        ? 'bg-[var(--color-sky-tint)] text-[var(--color-notion-blue)]'
                        : 'text-black/70 hover:bg-[var(--color-paper-warmth)]'
                    )}
                  >
                    <Plus className="h-4 w-4" />
                    Add Hospital
                  </Link>
                </>
              ) : (
                visibleLinks.map((l) => {
                  const active = pathname.startsWith(l.href);
                  const Icon = l.icon;
                  return (
                    <Link
                      key={l.href}
                      href={l.href}
                      onClick={() => setMobileOpen(false)}
                      className={cn(
                        'flex min-h-[44px] items-center gap-3 rounded-[8px] px-3.5 text-[15px] font-medium transition-colors',
                        active
                          ? 'bg-[var(--color-sky-tint)] text-[var(--color-notion-blue)]'
                          : 'text-[var(--color-charcoal)] hover:bg-[var(--color-paper-warmth)]'
                      )}
                    >
                      <Icon className="h-4 w-4" />
                      {l.label}
                    </Link>
                  );
                })
              )}
              <Button
                variant="subtle"
                className="mt-4 min-h-[44px] justify-start"
                onClick={() => signOut({ callbackUrl: '/login' })}
              >
                <LogOut className="h-4 w-4" />
                Sign out
              </Button>
            </nav>
          </SheetContent>
        </Sheet>

        <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 py-4 sm:px-8 sm:py-5">
          {nowLabel && (
            <div className="mb-2.5 flex justify-end">
              <div className="inline-flex items-center gap-2 rounded-full border border-black/[0.06] bg-[#ffffff]/85 px-3.5 py-1.5 text-[12px] shadow-[0_1px_2px_rgba(0,0,0,0.03)] backdrop-blur-md tabular-nums">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                <span className="font-semibold text-[#111111]">{nowLabel.split(',').slice(-1)[0]?.trim() || nowLabel}</span>
                <span className="text-black/20">·</span>
                <span className="text-[#615d59]">{nowLabel.split(',').slice(0, -1).join(',')}</span>
              </div>
            </div>
          )}
          {children}
        </main>
      </div>

      {/* Start OPD Booking Alert Dialog on Sign-In when paused */}
      <Dialog
        open={opdPromptOpen}
        onOpenChange={(open) => {
          setOpdPromptOpen(open);
          if (!open) {
            try {
              sessionStorage.setItem('qf_opd_prompt_dismissed', '1');
            } catch {
              // ignore
            }
          }
        }}
      >
        <DialogContent className="max-w-sm text-center">
          <DialogHeader className="items-center text-center">
            <div className="mb-1 flex h-11 w-11 items-center justify-center rounded-[12px] border border-black/[0.08] bg-[var(--color-sky-tint)]">
              <AnimatedIcon
                icon={Activity}
                motion="pulse"
                className="h-5 w-5 text-[var(--color-notion-blue)]"
                aria-hidden="true"
              />
            </div>
            <DialogTitle>Start OPD Booking?</DialogTitle>
            <DialogDescription>
              Online QR &amp; WhatsApp patient booking is currently paused for{' '}
              <strong>{data?.clinic?.name}</strong>. Enable it now, or toggle it anytime from the sidebar.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Button
              type="button"
              variant="subtle"
              onClick={() => {
                setOpdPromptOpen(false);
                try {
                  sessionStorage.setItem('qf_opd_prompt_dismissed', '1');
                } catch {
                  // ignore
                }
              }}
            >
              Keep Paused
            </Button>
            <Button
              type="button"
              disabled={toggleOpdMutation.isPending}
              onClick={() => toggleOpdMutation.mutate(true)}
            >
              <Power className="h-4 w-4" />
              {toggleOpdMutation.isPending ? 'Starting…' : 'Start OPD Now'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
