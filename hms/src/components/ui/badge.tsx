import * as React from 'react';
import { cn } from '@/lib/utils';

export function Badge({
  className,
  variant = 'neutral',
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & {
  variant?: 'neutral' | 'blue' | 'ember' | 'dark' | 'success' | 'marigold';
}) {
  const styles = {
    neutral: 'bg-black/[0.06] text-[var(--color-charcoal)]',
    blue: 'bg-[var(--color-sky-tint)] text-[#005fb8]',
    ember: 'bg-[#e32d14]/10 text-[#b42318]',
    dark: 'bg-[var(--color-midnight-ink)] text-white',
    success: 'bg-emerald-600/10 text-emerald-800',
    marigold: 'bg-[#ffb110]/25 text-[var(--color-charcoal)]',
  }[variant];

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-medium tabular-nums',
        styles,
        className
      )}
      {...props}
    />
  );
}
