import * as React from 'react';
import { cn } from '@/lib/utils';

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      'min-h-[44px] w-full rounded-[8px] border border-black/15 bg-[var(--color-pure-white)] px-3.5 text-[16px] text-[var(--color-charcoal)] placeholder:text-[var(--color-stone)] transition-colors focus:border-[var(--color-notion-blue)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-notion-blue)]/30 disabled:bg-[var(--color-paper-warmth)] disabled:opacity-60',
      className
    )}
    {...props}
  />
));
Input.displayName = 'Input';

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      'w-full rounded-[8px] border border-black/15 bg-[var(--color-pure-white)] p-3.5 text-[16px] text-[var(--color-charcoal)] placeholder:text-[var(--color-stone)] transition-colors focus:border-[var(--color-notion-blue)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-notion-blue)]/30 disabled:bg-[var(--color-paper-warmth)] disabled:opacity-60',
      className
    )}
    {...props}
  />
));
Textarea.displayName = 'Textarea';
