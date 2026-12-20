import type { Metadata, Viewport } from 'next';
import { Providers } from '@/components/providers';
import './globals.css';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  title: 'QueueForClinic · OPD Queue & Clinic Billing',
  description: 'Minimal-clicks OPD Queue, Live Patient Tracking & Billing workspace for clinics',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-[100dvh] bg-[var(--color-paper-warmth)] text-[var(--color-charcoal)]">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
