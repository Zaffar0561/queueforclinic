// Free error monitoring hook: set ERROR_WEBHOOK_URL (e.g. Sentry/Discord/Telegram relay) to receive alerts. No-op if unset.
export function reportError(err: unknown, context?: string) {
  console.error(context ?? 'error', err);
  const url = process.env.ERROR_WEBHOOK_URL;
  if (!url) return;
  const message = err instanceof Error ? err.message : String(err);
  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(5_000),
    body: JSON.stringify({ text: `QueueForClinic error${context ? ` (${context})` : ''}: ${message}` }),
  }).catch(() => {});
}
