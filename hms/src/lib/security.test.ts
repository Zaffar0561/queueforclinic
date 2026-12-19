import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { dateKeyFor, isSafeLogoUrl } from '@/lib/domain';
import { claimWebhookEvent, deriveWebhookEventKey } from '@/lib/payment-intent';
import { checkRateLimit, checkSharedRateLimit, getClientIp } from '@/lib/rate-limit';
import {
  isWhatsAppCloudConfigured,
  resolvePublicBaseUrl,
  signInvoicePublicAccess,
  verifyInvoicePublicAccess,
  verifyMetaSignature,
} from '@/lib/whatsapp';

describe('invoice public access signing', () => {
  it('verifies a freshly signed token and rejects tampering or wrong invoiceId', () => {
    const token = signInvoicePublicAccess('inv_123', 300);
    expect(verifyInvoicePublicAccess('inv_123', token)).toBe(true);
    expect(verifyInvoicePublicAccess('inv_999', token)).toBe(false);
    expect(verifyInvoicePublicAccess('inv_123', `${token}x`)).toBe(false);
    expect(verifyInvoicePublicAccess('inv_123', '')).toBe(false);
  });

  it('rejects expired tokens', () => {
    const pastExp = (Math.floor(Date.now() / 1000) - 10).toString(36);
    expect(verifyInvoicePublicAccess('inv_123', `${pastExp}.000000000000000000000000`)).toBe(false);
  });
});

describe('rate limiter & client IP extraction', () => {
  it('prefers trusted x-real-ip and rightmost x-forwarded-for hop', () => {
    const h1 = new Headers({ 'x-real-ip': '203.0.113.10', 'x-forwarded-for': '1.2.3.4, 203.0.113.10' });
    expect(getClientIp(h1)).toBe('203.0.113.10');

    const h2 = new Headers({ 'x-forwarded-for': '198.51.100.1, 203.0.113.99' });
    expect(getClientIp(h2)).toBe('203.0.113.99');
  });

  it('enforces sliding window limits', () => {
    const key = `test-rl-${Date.now()}`;
    expect(checkRateLimit(key, 2, 60_000).ok).toBe(true);
    expect(checkRateLimit(key, 2, 60_000).ok).toBe(true);
    const blocked = checkRateLimit(key, 2, 60_000);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThanOrEqual(1);
  });
});

describe('SSRF & logo URL safety', () => {
  it('allows public HTTPS URLs and safe raster data URIs', () => {
    expect(isSafeLogoUrl('https://cdn.example.com/logo.png')).toBe(true);
    expect(isSafeLogoUrl('data:image/png;base64,iVBORw0KGgo=')).toBe(true);
    const realisticLogoDataUri = `data:image/png;base64,${'A'.repeat(24_000)}`;
    expect(isSafeLogoUrl(realisticLogoDataUri)).toBe(true);
    expect(isSafeLogoUrl('/illustrations/doctors-empty.png', { allowRelative: true })).toBe(true);
    expect(isSafeLogoUrl('', { allowEmpty: true })).toBe(true);
  });

  it('blocks loopback, private IPs, metadata endpoints, credentials, and XSS schemes', () => {
    expect(isSafeLogoUrl('http://127.0.0.1:4001/health')).toBe(false);
    expect(isSafeLogoUrl('http://localhost:3000/api/queue')).toBe(false);
    expect(isSafeLogoUrl('http://169.254.169.254/latest/meta-data/')).toBe(false);
    expect(isSafeLogoUrl('http://10.0.0.1/internal.png')).toBe(false);
    expect(isSafeLogoUrl('http://192.168.1.5/logo.png')).toBe(false);
    expect(isSafeLogoUrl('http://[::1]/secret')).toBe(false);
    expect(isSafeLogoUrl('https://user:pass@cdn.example.com/logo.png')).toBe(false);
    expect(isSafeLogoUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeLogoUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false);
    expect(isSafeLogoUrl('//evil.example.com/logo.png', { allowRelative: true })).toBe(false);
    // P0: https only, no IP literals (incl. IPv4-mapped IPv6 hex), no rebinding hosts
    expect(isSafeLogoUrl('http://cdn.example.com/logo.png')).toBe(false);
    expect(isSafeLogoUrl('https://[::ffff:a9fe:a9fe]/latest/meta-data/')).toBe(false);
    expect(isSafeLogoUrl('https://8.8.8.8/logo.png')).toBe(false);
    expect(isSafeLogoUrl('https://127.0.0.1.nip.io/logo.png')).toBe(false);
    expect(isSafeLogoUrl('https://localtest.me/logo.png')).toBe(false);
    expect(isSafeLogoUrl('/local.png', { allowRelative: false })).toBe(false);
  });

  it('buckets dates accurately in clinic timezone instead of UTC', () => {
    // 2026-12-17T20:00:00Z is 2026-12-18 01:30 AM in Asia/Kolkata
    const lateNightUtc = new Date('2026-12-17T20:00:00.000Z');
    expect(dateKeyFor(lateNightUtc, 'Asia/Kolkata')).toBe('2026-12-18');
    expect(dateKeyFor(lateNightUtc, 'UTC')).toBe('2026-12-17');
  });
});

describe('hardened auth, webhook & WhatsApp security', () => {
  it('enforces shared rate limits across instances and isolates login lockouts by IP', async () => {
    const sharedRows = new Map<string, { count: number; resetAtMs: number }>();
    const fakePgIncrement = async (key: string, nowMs: number, windowMs: number) => {
      const cur = sharedRows.get(key);
      if (!cur || cur.resetAtMs <= nowMs) {
        const next = { count: 1, resetAtMs: nowMs + windowMs };
        sharedRows.set(key, next);
        return next;
      }
      cur.count += 1;
      return cur;
    };

    const email = 'dr.sharma@sharma.hms';
    const attackerKey = `login:${email}:203.0.113.66`;
    const doctorKey = `login:${email}:198.51.100.12`;

    expect((await checkSharedRateLimit(attackerKey, 2, 60_000, fakePgIncrement)).ok).toBe(true);
    expect((await checkSharedRateLimit(attackerKey, 2, 60_000, fakePgIncrement)).ok).toBe(true);
    expect((await checkSharedRateLimit(attackerKey, 2, 60_000, fakePgIncrement)).ok).toBe(false);
    // Legitimate doctor on a different IP is not locked out
    expect((await checkSharedRateLimit(doctorKey, 2, 60_000, fakePgIncrement)).ok).toBe(true);
  });

  it('fails closed on WhatsApp Meta webhook signature when secret is missing', () => {
    const payload = JSON.stringify({ object: 'whatsapp_business_account' });
    expect(verifyMetaSignature(payload, null, '')).toBe(false);
    expect(verifyMetaSignature(payload, 'sha256=deadbeef', undefined)).toBe(false);

    const secret = 'wa_test_secret_12345';
    const validSig = `sha256=${crypto.createHmac('sha256', secret).update(payload).digest('hex')}`;
    expect(verifyMetaSignature(payload, validSig, secret)).toBe(true);
    expect(verifyMetaSignature(payload, `${validSig}0`, secret)).toBe(false);
  });

  it('deduplicates Razorpay and UPI bridge webhook events persistently', async () => {
    const claimed = new Set<string>();
    const insertOnce = async (id: string) => {
      if (claimed.has(id)) return false;
      claimed.add(id);
      return true;
    };

    const rzpKey = deriveWebhookEventKey({
      source: 'razorpay',
      headerEventId: 'evt_abc123',
      rawBody: '{"event":"payment.captured"}',
    });
    expect(await claimWebhookEvent(rzpKey, 'razorpay', insertOnce)).toBe(true);
    expect(await claimWebhookEvent(rzpKey, 'razorpay', insertOnce)).toBe(false);

    const bridgeBody = '{"providerRef":"QF123","utr":"435219876543"}';
    const bridgeKey = deriveWebhookEventKey({ source: 'bridge', rawBody: bridgeBody });
    expect(await claimWebhookEvent(bridgeKey, 'bridge', insertOnce)).toBe(true);
    expect(await claimWebhookEvent(bridgeKey, 'bridge', insertOnce)).toBe(false);
  });

  it('prefers public HTTPS URL over localhost for phone-ready WhatsApp links', () => {
    const prev = process.env.NEXT_PUBLIC_APP_URL;
    process.env.NEXT_PUBLIC_APP_URL = 'https://preview.trycloudflare.com/';
    expect(resolvePublicBaseUrl('http://localhost:3000')).toBe('https://preview.trycloudflare.com');
    process.env.NEXT_PUBLIC_APP_URL = 'http://localhost:3000';
    expect(resolvePublicBaseUrl('https://clinic.example.com')).toBe('https://clinic.example.com');
    process.env.NEXT_PUBLIC_APP_URL = prev;
  });
});

describe('P0 env contract', () => {
  it('WhatsApp Cloud configured only with canonical token + phone id', () => {
    const prevToken = process.env.WHATSAPP_TOKEN;
    const prevPhone = process.env.WHATSAPP_PHONE_ID;
    const prevLegacy = process.env.WHATSAPP_CLOUD_API_TOKEN;
    try {
      delete process.env.WHATSAPP_TOKEN;
      delete process.env.WHATSAPP_PHONE_ID;
      process.env.WHATSAPP_CLOUD_API_TOKEN = 'legacy-only';
      expect(isWhatsAppCloudConfigured()).toBe(false);
      process.env.WHATSAPP_TOKEN = 'token';
      expect(isWhatsAppCloudConfigured()).toBe(false);
      process.env.WHATSAPP_PHONE_ID = '123';
      expect(isWhatsAppCloudConfigured()).toBe(true);
    } finally {
      if (prevToken === undefined) delete process.env.WHATSAPP_TOKEN; else process.env.WHATSAPP_TOKEN = prevToken;
      if (prevPhone === undefined) delete process.env.WHATSAPP_PHONE_ID; else process.env.WHATSAPP_PHONE_ID = prevPhone;
      if (prevLegacy === undefined) delete process.env.WHATSAPP_CLOUD_API_TOKEN; else process.env.WHATSAPP_CLOUD_API_TOKEN = prevLegacy;
    }
  });
});
