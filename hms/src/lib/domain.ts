import type { ModuleKey, PlanTier, UserRole } from '@prisma/client';

export const PLAN_ENTITLEMENTS: Record<
  PlanTier,
  {
    priceMonthlyInr: number;
    maxDoctors: number;
    dailyTokenCap: number;
    defaultModules: ModuleKey[];
  }
> = {
  BASIC: {
    priceMonthlyInr: 2499,
    maxDoctors: 1,
    dailyTokenCap: 60,
    defaultModules: ['OPD_QUEUE', 'PATIENT_MASTER', 'OPD_BILLING', 'WHATSAPP_QR', 'SETTINGS'],
  },
  PRO: {
    priceMonthlyInr: 4999,
    maxDoctors: 2,
    dailyTokenCap: 150,
    defaultModules: ['OPD_QUEUE', 'PATIENT_MASTER', 'OPD_BILLING', 'WHATSAPP_QR', 'SETTINGS'],
  },
  ULTRA: {
    priceMonthlyInr: 8999,
    maxDoctors: 4,
    dailyTokenCap: 400,
    defaultModules: ['OPD_QUEUE', 'PATIENT_MASTER', 'OPD_BILLING', 'WHATSAPP_QR', 'SETTINGS'],
  },
};

// Online payment + WhatsApp Cloud API are Ultra-only AND superadmin-toggle controlled.
// Basic/Pro: patients pay at clinic, receptionist sends via wa.me.
export const isPaymentEnabledPlan = (plan: PlanTier | string | null | undefined) => plan === 'ULTRA';
export const isPaymentEnabled = (c: { plan?: string | null; paymentGatewayEnabled?: boolean | null } | null | undefined) =>
  c?.plan === 'ULTRA' && c?.paymentGatewayEnabled === true;
export const isCloudApiEnabled = (c: { plan?: string | null; whatsappCloudApiEnabled?: boolean | null } | null | undefined) =>
  c?.plan === 'ULTRA' && c?.whatsappCloudApiEnabled === true;
export const INDIAN_MOBILE_ERROR = 'Enter a valid Indian mobile number (10 digits starting 6, 7, 8 or 9)';

export const MODULE_CATALOG: Array<{
  key: ModuleKey;
  label: string;
  erpDomain: string;
  description: string;
  href: string;
  v1Implemented: boolean;
}> = [
  {
    key: 'OPD_QUEUE',
    label: 'OPD Queue & Reception',
    erpDomain: 'OPD · Queue Control',
    description: 'Walk-in & online tokens, doctor status, live calling.',
    href: '/app/desk',
    v1Implemented: true,
  },
  {
    key: 'PATIENT_MASTER',
    label: 'Patient Master',
    erpDomain: 'OPD · Patient Registry',
    description: 'Phone-deduplicated MRN registry and visit history.',
    href: '/app/patients',
    v1Implemented: true,
  },
  {
    key: 'OPD_BILLING',
    label: 'OPD Billing & Invoices',
    erpDomain: 'Accounts · OPD Invoice',
    description: 'Cash & online fee invoices with hospital branding.',
    href: '/app/billing',
    v1Implemented: true,
  },
  {
    key: 'WHATSAPP_QR',
    label: 'WhatsApp & Online Booking',
    erpDomain: 'Integrations · Messaging',
    description: 'Public live queue booking, fee checkout & WhatsApp links.',
    href: '/app/settings',
    v1Implemented: true,
  },
  {
    key: 'SETTINGS',
    label: 'Hospital Profile & Shifts',
    erpDomain: 'Admin · Branding & Timings',
    description: 'Logo branding, shift timings, and staff access.',
    href: '/app/settings',
    v1Implemented: true,
  },
];

export type PermissionAction = 'canRead' | 'canCreate' | 'canUpdate' | 'canDelete';

export interface ModulePermissionInput {
  moduleKey: ModuleKey;
  canRead: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
}

export const RECEPTIONIST_PRESETS: Record<
  'SENIOR_RECEPTIONIST' | 'FRONT_DESK' | 'BILLING_DESK',
  {
    label: string;
    description: string;
    permissions: ModulePermissionInput[];
  }
> = {
  SENIOR_RECEPTIONIST: {
    label: 'Senior Receptionist (Full OPD + Timings)',
    description: 'Queue, walk-in patients, cash/online billing, WhatsApp, doctor status & shift timings.',
    permissions: [
      { moduleKey: 'OPD_QUEUE', canRead: true, canCreate: true, canUpdate: true, canDelete: true },
      { moduleKey: 'PATIENT_MASTER', canRead: true, canCreate: true, canUpdate: true, canDelete: false },
      { moduleKey: 'OPD_BILLING', canRead: true, canCreate: true, canUpdate: true, canDelete: false },
      { moduleKey: 'WHATSAPP_QR', canRead: true, canCreate: true, canUpdate: true, canDelete: false },
      { moduleKey: 'SETTINGS', canRead: true, canCreate: false, canUpdate: true, canDelete: false },
    ],
  },
  FRONT_DESK: {
    label: 'Front Desk (Queue & Walk-in Only)',
    description: 'Manage OPD queue, register walk-ins, collect consultation fee & send WhatsApp.',
    permissions: [
      { moduleKey: 'OPD_QUEUE', canRead: true, canCreate: true, canUpdate: true, canDelete: false },
      { moduleKey: 'PATIENT_MASTER', canRead: true, canCreate: true, canUpdate: false, canDelete: false },
      { moduleKey: 'OPD_BILLING', canRead: true, canCreate: true, canUpdate: false, canDelete: false },
      { moduleKey: 'WHATSAPP_QR', canRead: true, canCreate: true, canUpdate: false, canDelete: false },
      { moduleKey: 'SETTINGS', canRead: false, canCreate: false, canUpdate: false, canDelete: false },
    ],
  },
  BILLING_DESK: {
    label: 'Billing & Cash Counter',
    description: 'View queue, collect cash/UPI payments, and print branded invoices.',
    permissions: [
      { moduleKey: 'OPD_QUEUE', canRead: true, canCreate: false, canUpdate: false, canDelete: false },
      { moduleKey: 'PATIENT_MASTER', canRead: true, canCreate: false, canUpdate: false, canDelete: false },
      { moduleKey: 'OPD_BILLING', canRead: true, canCreate: true, canUpdate: true, canDelete: false },
      { moduleKey: 'WHATSAPP_QR', canRead: true, canCreate: true, canUpdate: false, canDelete: false },
      { moduleKey: 'SETTINGS', canRead: false, canCreate: false, canUpdate: false, canDelete: false },
    ],
  },
};

export interface ShiftTimingSlot {
  start: string;
  end: string;
  enabled: boolean;
}

export type ShiftTimingsMap = Record<'Morning' | 'Evening', ShiftTimingSlot>;

export const DEFAULT_SHIFT_TIMINGS: ShiftTimingsMap = {
  Morning: { start: '09:30', end: '13:30', enabled: true },
  Evening: { start: '17:30', end: '20:30', enabled: true },
};

function fmtTime12h(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function formatOpdHoursFromShifts(shifts: Partial<ShiftTimingsMap> | null | undefined): string {
  const merged = { ...DEFAULT_SHIFT_TIMINGS, ...(shifts ?? {}) };
  const parts: string[] = [];
  if (merged.Morning?.enabled) {
    parts.push(`Morning ${fmtTime12h(merged.Morning.start)} - ${fmtTime12h(merged.Morning.end)}`);
  }
  if (merged.Evening?.enabled) {
    parts.push(`Evening ${fmtTime12h(merged.Evening.start)} - ${fmtTime12h(merged.Evening.end)}`);
  }
  return parts.join(' · ') || 'OPD Closed';
}

export function buildDefaultRolePermissions(clinicId: string) {
  const rows: Array<{
    clinicId: string;
    role: UserRole;
    moduleKey: ModuleKey;
    canRead: boolean;
    canCreate: boolean;
    canUpdate: boolean;
    canDelete: boolean;
  }> = [];

  const roles: UserRole[] = ['CLINIC_ADMIN', 'DOCTOR', 'RECEPTIONIST'];

  for (const role of roles) {
    for (const mod of MODULE_CATALOG) {
      if (role === 'CLINIC_ADMIN' || role === 'DOCTOR') {
        rows.push({
          clinicId,
          role,
          moduleKey: mod.key,
          canRead: true,
          canCreate: true,
          canUpdate: true,
          canDelete: true,
        });
      } else if (role === 'RECEPTIONIST') {
        const frontDesk = ['OPD_QUEUE', 'PATIENT_MASTER', 'OPD_BILLING', 'WHATSAPP_QR'].includes(mod.key);
        rows.push({
          clinicId,
          role,
          moduleKey: mod.key,
          canRead: frontDesk || mod.key === 'SETTINGS',
          canCreate: frontDesk,
          canUpdate: frontDesk || mod.key === 'SETTINGS',
          canDelete: false,
        });
      }
    }
  }

  return rows;
}

export function isClinicPaused(
  clinic: { status: string; renewsAt: Date | string; graceDays: number },
  nowMs = Date.now()
): boolean {
  if (clinic.status === 'SUSPENDED') return true;
  const renewDate = typeof clinic.renewsAt === 'string' ? new Date(clinic.renewsAt) : clinic.renewsAt;
  const graceEnd = renewDate.getTime() + clinic.graceDays * 86_400_000;
  return Number.isFinite(graceEnd) && nowMs > graceEnd;
}

export function padToken(n: number): string {
  return String(n).padStart(3, '0');
}

export function formatInvoiceNo(
  clinicName: string,
  dateKey: string,
  patientMrn: string,
  seq = 1
): string {
  const prefix =
    String(clinicName || 'HMS')
      .replace(/[^a-zA-Z0-9]/g, '')
      .slice(0, 4)
      .toUpperCase() || 'HMS';
  const compactDate = String(dateKey || '').replace(/-/g, '') || new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const patientNo = String(patientMrn || '00000').replace(/^MRN-?/i, '').replace(/[^a-zA-Z0-9]/g, '') || '00000';
  return seq > 1
    ? `${prefix}-${compactDate}-${patientNo}-${seq}`
    : `${prefix}-${compactDate}-${patientNo}`;
}

export function normalizePhone10(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

export function isValidPhone10(raw: string): boolean {
  const digits = normalizePhone10(raw);
  return /^[6-9][0-9]{9}$/.test(digits) && !/^(\d)\1{9}$/.test(digits);
}

export function isValidEmail(raw: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(raw || '').trim());
}

export function isValidUpiId(raw: string): boolean {
  const v = String(raw || '').trim();
  return v === '' || /^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/.test(v);
}

export function isValidSlug(raw: string): boolean {
  return /^[a-z0-9-]{2,40}$/.test(String(raw || '').trim());
}

export function sanitizeDigits(raw: string, maxLen = 10): string {
  const digits = String(raw || '').replace(/\D/g, '');
  // Strip +91 / leading 0 when pasting a full Indian number
  return (digits.length > maxLen ? digits.slice(-maxLen) : digits).slice(0, maxLen);
}

export function isValidPaymentRef(method: 'UPI' | 'CARD' | 'CASH', raw: string): boolean {
  const v = String(raw || '').trim();
  if (method === 'CASH') return true;
  if (method === 'UPI') {
    // 12-digit UTR, alphanumeric txn ref (8-35 chars), or payer UPI ID (name@bank)
    return /^\d{12}$/.test(v) || /^[A-Za-z0-9._-]{8,35}$/.test(v) || /^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/.test(v);
  }
  // CARD: 4-16 alphanumeric approval / last-4 reference
  return /^[A-Za-z0-9]{4,16}$/.test(v);
}

export function dateKeyFor(date: Date, timeZone = 'Asia/Kolkata'): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // fallback below
  }
  return date.toISOString().slice(0, 10);
}

export function todayKey(timeZone = 'Asia/Kolkata'): string {
  return dateKeyFor(new Date(), timeZone);
}

const PRIVATE_IPV4_RE =
  /^(?:127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.arpa') ||
    // DNS-rebinding style hosts that resolve to caller-chosen IPs
    host === 'localtest.me' ||
    host.endsWith('.localtest.me') ||
    host.endsWith('.nip.io') ||
    host.endsWith('.sslip.io') ||
    host.endsWith('.xip.io')
  ) {
    return true;
  }
  // No IP-literal logo hosts at all (covers IPv4-mapped IPv6 hex form
  // e.g. ::ffff:a9fe:a9fe = 169.254.169.254, and plain public IPs).
  if (host.includes(':') || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return true;
  if (PRIVATE_IPV4_RE.test(host)) return true;
  // Block IPv6 link-local (fe80::/10), unique-local (fc00::/7), and IPv4-mapped loopback/private
  if (host.includes(':')) {
    if (
      host.startsWith('fe8') ||
      host.startsWith('fe9') ||
      host.startsWith('fea') ||
      host.startsWith('feb') ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('::ffff:127.') ||
      host.startsWith('::ffff:10.') ||
      host.startsWith('::ffff:169.254.') ||
      host.startsWith('::ffff:192.168.')
    ) {
      return true;
    }
  }
  return false;
}

export const MAX_LOGO_DATA_URI_LEN = 700_000;

/**
 * Validates that a clinic logo URL is safe for browser rendering and server-side PDF fetching
 * (blocks javascript:, SVG/HTML data URIs, credentials in URLs, and loopback/private/metadata SSRF hosts).
 */
export function isSafeLogoUrl(
  raw: string | null | undefined,
  opts: { allowEmpty?: boolean; allowRelative?: boolean } = {}
): boolean {
  const { allowEmpty = true, allowRelative = false } = opts;
  const v = String(raw || '').trim();
  if (!v) return allowEmpty;

  if (/^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(v)) {
    return v.length <= MAX_LOGO_DATA_URI_LEN;
  }
  if (v.length > 2048) return false;
  if (allowRelative && v.startsWith('/') && !v.startsWith('//')) {
    return true;
  }

  let parsed: URL;
  try {
    parsed = new URL(v);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  if (isPrivateOrLocalHostname(parsed.hostname)) return false;
  return true;
}

export function computeAvgMins(
  tokens: Array<{ status: string; calledAt: Date | null; doneAt: Date | null }>,
  defaultMins = 10
): number {
  const durations = tokens
    .filter((t) => t.status === 'DONE' && t.calledAt && t.doneAt && t.doneAt > t.calledAt)
    .map((t) => (t.doneAt!.getTime() - t.calledAt!.getTime()) / 60_000)
    .filter((m) => m >= 1 && m <= 90);
  if (durations.length < 3) return Math.max(2, defaultMins || 10);
  const recent = durations.slice(-12);
  return Math.max(2, Math.round(recent.reduce((a, b) => a + b, 0) / recent.length));
}
