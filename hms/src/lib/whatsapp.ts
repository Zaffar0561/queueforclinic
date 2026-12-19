import crypto from 'node:crypto';
import { padToken } from '@/lib/domain';

/**
 * Transactional-only WhatsApp policy:
 * Only dispatch OPD booking confirmations (token + live tracking + invoice PDF)
 * to patients who just booked. Never send bulk promotional or cold messages.
 */
export const WHATSAPP_CAPS = { BASIC: 60, PRO: 150, ULTRA: 400 } as const;

const recentDispatches = new Map<string, number>();
const DEDUPE_WINDOW_MS = 10 * 60_000;

function isDuplicateDispatch(key: string): boolean {
  const now = Date.now();
  const prev = recentDispatches.get(key);
  if (prev && now - prev < DEDUPE_WINDOW_MS) return true;
  if (recentDispatches.size > 500) {
    for (const [k, ts] of recentDispatches) {
      if (now - ts >= DEDUPE_WINDOW_MS) recentDispatches.delete(k);
    }
  }
  recentDispatches.set(key, now);
  return false;
}

export interface InboundMessage {
  waId: string;
  profileName: string;
  text: string;
  buttonId: string;
  clinicSlug: string;
}

export function parseInboundWhatsApp(body: unknown): InboundMessage | null {
  const b = body as Record<string, unknown> | null;
  const entry = Array.isArray(b?.entry) ? (b.entry[0] as Record<string, unknown>) : null;
  const change = Array.isArray(entry?.changes) ? (entry.changes[0] as Record<string, unknown>) : null;
  const value = (change?.value as Record<string, unknown>) ?? null;
  const msg = Array.isArray(value?.messages) ? (value.messages[0] as Record<string, unknown>) : null;
  if (!msg) return null;

  const contacts = Array.isArray(value?.contacts) ? (value.contacts[0] as Record<string, unknown>) : {};
  const waId = String(msg.from ?? '').replace(/\D/g, '');
  const textObj = msg.text as Record<string, unknown> | undefined;
  const text = String(textObj?.body ?? '').slice(0, 200);
  const interactive = msg.interactive as Record<string, unknown> | undefined;
  const btnReply = interactive?.button_reply as Record<string, unknown> | undefined;
  const buttonId = String(btnReply?.id ?? '');

  let clinicSlug = '';
  const fromText = text.match(/^\s*BOOK-([a-zA-Z0-9-]{1,64})\s*$/);
  if (fromText) clinicSlug = fromText[1];
  const fromButton = buttonId.match(/^(?:BOOK|NAME)\|([a-zA-Z0-9-]{1,64})/);
  if (!clinicSlug && fromButton) clinicSlug = fromButton[1];

  const profile = contacts?.profile as Record<string, unknown> | undefined;

  return {
    waId,
    profileName: String(profile?.name ?? '').slice(0, 60),
    text,
    buttonId,
    clinicSlug,
  };
}

export function fmtWait(mins: number): string {
  const m = Math.max(0, Math.round(mins));
  if (m <= 1) return 'any moment now';
  return `about ${m} min`;
}

const DEFAULT_INVOICE_SIG_TTL_SEC = 7 * 24 * 3600; // 7 days

function getSigningSecret(): string {
  const secret =
    process.env.INVOICE_SIGNING_SECRET ||
    process.env.AUTH_SECRET ||
    process.env.NEXTAUTH_SECRET;
  if (secret && secret.trim().length > 0) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('INVOICE_SIGNING_SECRET or AUTH_SECRET must be configured in production');
  }
  return 'dev-only-invoice-signing-secret';
}

export function signInvoicePublicAccess(
  invoiceId: string,
  ttlSec: number = DEFAULT_INVOICE_SIG_TTL_SEC
): string {
  const exp = Math.floor(Date.now() / 1000) + Math.max(60, ttlSec);
  const expB36 = exp.toString(36);
  const mac = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`inv:${invoiceId}:${exp}`)
    .digest('hex')
    .slice(0, 24);
  return `${expB36}.${mac}`;
}

export function verifyInvoicePublicAccess(invoiceId: string, token: string): boolean {
  if (!token) return false;
  const dot = token.indexOf('.');
  if (dot <= 0) return false;
  const expB36 = token.slice(0, dot);
  const mac = token.slice(dot + 1);
  const exp = parseInt(expB36, 36);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;

  let expected: string;
  try {
    expected = crypto
      .createHmac('sha256', getSigningSecret())
      .update(`inv:${invoiceId}:${exp}`)
      .digest('hex')
      .slice(0, 24);
  } catch {
    return false;
  }

  const expBuf = Buffer.from(expected);
  const macBuf = Buffer.from(mac);
  if (expBuf.length !== macBuf.length) return false;
  return crypto.timingSafeEqual(expBuf, macBuf);
}

export function buildAppBaseUrl(fallbackOrigin?: string): string {
  // Order matters. NEXT_PUBLIC_APP_URL is the address patients are given, so it wins.
  // Next comes the origin of the request that is being served right now, which is always
  // the host the patient or clinic is actually on. AUTH_URL is Auth.js config only and can
  // be left pointing at an old deployment, so it must never override a live request origin.
  const configured = (process.env.NEXT_PUBLIC_APP_URL || '').trim().replace(/\/+$/, '');
  if (configured && !configured.includes('localhost')) {
    return configured;
  }
  if (fallbackOrigin && fallbackOrigin.trim()) {
    return fallbackOrigin.trim().replace(/\/+$/, '');
  }
  const authUrl = (process.env.AUTH_URL || '').trim().replace(/\/+$/, '');
  if (authUrl) {
    return authUrl;
  }
  return 'http://localhost:3000';
}

export interface BookingWhatsAppParams {
  clinicName: string;
  clinicSlug: string;
  countryCode: string;
  patientName: string;
  patientPhone: string;
  doctorName: string;
  tokenNumber: number;
  shift: string;
  dateKey: string;
  invoiceId?: string | null;
  invoiceNo?: string | null;
  invoicePdfBase64?: string | null;
  amountPaid?: number | null;
  paymentMethod?: string | null;
  baseUrl?: string;
  includeInvoice?: boolean;
}

export function buildBookingWhatsAppPayload(p: BookingWhatsAppParams) {
  const base = buildAppBaseUrl(p.baseUrl);
  const trackUrl = `${base}/track/${p.clinicSlug}?token=${p.tokenNumber}&dt=${encodeURIComponent(p.dateKey)}&shift=${encodeURIComponent(p.shift)}`;
  const invoiceUrl = p.includeInvoice && p.invoiceId
    ? `${base}/api/billing/${p.invoiceId}/pdf?sig=${signInvoicePublicAccess(p.invoiceId)}`
    : null;
  const messageText = [
    `Thank you for booking appointment in ${p.clinicName}`,
    `Name: ${p.patientName}`,
    `Token: #${padToken(p.tokenNumber)}`,
    `Link: ${trackUrl}`,
  ].join('\n');
  const digits = `${p.countryCode.replace(/\D/g, '') || '91'}${p.patientPhone.replace(/\D/g, '')}`;
  const whatsappUrl = `https://wa.me/${digits}?text=${encodeURIComponent(messageText)}`;
  return { trackUrl, invoiceUrl, messageText, whatsappUrl, recipientDigits: digits };
}

/** Canonical Meta Cloud API env: WHATSAPP_TOKEN + WHATSAPP_PHONE_ID only. */
export function isWhatsAppCloudConfigured(): boolean {
  return Boolean(process.env.WHATSAPP_TOKEN?.trim() && process.env.WHATSAPP_PHONE_ID?.trim());
}

export async function dispatchWhatsAppBookingConfirmation(p: BookingWhatsAppParams): Promise<{
  trackUrl: string;
  invoiceUrl: string | null;
  messageText: string;
  whatsappUrl: string;
  autoSent: boolean;
  provider: 'meta_cloud' | 'none';
}> {
  const payload = buildBookingWhatsAppPayload(p);
  const dedupeKey = `${p.clinicSlug}:${p.patientPhone}:${p.dateKey}:${p.tokenNumber}`;
  if (!p.tokenNumber || p.tokenNumber <= 0 || isDuplicateDispatch(dedupeKey)) {
    return { ...payload, autoSent: false, provider: 'none' };
  }

  // Meta WhatsApp Cloud API only (Ultra). Basic/Pro use wa.me links.
  const token = process.env.WHATSAPP_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_ID;
  const templateName = process.env.WHATSAPP_TEMPLATE_NAME;

  if (!token || !phoneId) {
    return { ...payload, autoSent: false, provider: 'none' };
  }

  try {
    const body = templateName
      ? {
          messaging_product: 'whatsapp',
          to: payload.recipientDigits,
          type: 'template',
          template: {
            name: templateName,
            language: { code: process.env.WHATSAPP_TEMPLATE_LANG || 'en' },
            components: [
              {
                type: 'body',
                parameters: [
                  { type: 'text', text: p.patientName },
                  { type: 'text', text: p.clinicName },
                  { type: 'text', text: `#${padToken(p.tokenNumber)}` },
                  { type: 'text', text: p.doctorName },
                  { type: 'text', text: p.shift },
                  { type: 'text', text: payload.trackUrl },
                  { type: 'text', text: payload.invoiceUrl || payload.trackUrl },
                ],
              },
            ],
          },
        }
      : {
          messaging_product: 'whatsapp',
          to: payload.recipientDigits,
          type: 'text',
          text: { preview_url: true, body: payload.messageText },
        };

    const res = await fetch(`https://graph.facebook.com/v20.0/${phoneId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify(body),
    });

    if (res.ok && payload.invoiceUrl) {
      await fetch(`https://graph.facebook.com/v20.0/${phoneId}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(15_000),
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: payload.recipientDigits,
          type: 'document',
          document: {
            link: payload.invoiceUrl,
            filename: p.invoiceNo ? `${p.invoiceNo}.pdf` : 'invoice.pdf',
            caption: `${p.clinicName} · OPD Invoice ${p.invoiceNo ?? ''}`.trim(),
          },
        }),
      }).catch(() => {});
    }

    return { ...payload, autoSent: res.ok, provider: 'meta_cloud' };
  } catch {
    return { ...payload, autoSent: false, provider: 'meta_cloud' };
  }
}

export function resolvePublicBaseUrl(fallbackOrigin: string): string {
  const configured = (process.env.NEXT_PUBLIC_APP_URL || '').trim().replace(/\/+$/, '');
  if (configured && !configured.includes('localhost')) return configured;
  return (fallbackOrigin || configured).replace(/\/+$/, '');
}

export function verifyMetaSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string | undefined = process.env.WHATSAPP_APP_SECRET
): boolean {
  if (!secret) return false;
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false;
  const expected = `sha256=${crypto.createHmac('sha256', secret).update(rawBody).digest('hex')}`;
  const expBuf = Buffer.from(expected);
  const sigBuf = Buffer.from(signatureHeader);
  if (expBuf.length !== sigBuf.length) return false;
  return crypto.timingSafeEqual(expBuf, sigBuf);
}
