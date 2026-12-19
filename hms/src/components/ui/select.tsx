'use client';

import * as React from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

interface SelectContextValue {
  value: string;
  onValueChange: (val: string) => void;
  open: boolean;
  setOpen: React.Dispatch<React.SetStateAction<boolean>>;
  disabled?: boolean;
  labels: Map<string, string>;
  registerLabel: (val: string, label: string) => void;
}

const SelectContext = React.createContext<SelectContextValue | null>(null);

export interface SelectProps {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  disabled?: boolean;
  children: React.ReactNode;
}

export function Select({
  value: controlledValue,
  defaultValue = '',
  onValueChange,
  disabled,
  children,
}: SelectProps) {
  const [uncontrolledValue, setUncontrolledValue] = React.useState(defaultValue);
  const [open, setOpen] = React.useState(false);
  const [labels] = React.useState(() => new Map<string, string>());
  const [, forceUpdate] = React.useReducer((x) => x + 1, 0);
  const containerRef = React.useRef<HTMLDivElement>(null);

  const isControlled = controlledValue !== undefined;
  const value = isControlled ? controlledValue : uncontrolledValue;

  const handleValueChange = React.useCallback(
    (next: string) => {
      if (!isControlled) setUncontrolledValue(next);
      onValueChange?.(next);
      setOpen(false);
    },
    [isControlled, onValueChange]
  );

  const registerLabel = React.useCallback((val: string, label: string) => {
    if (labels.get(val) !== label) {
      labels.set(val, label);
      forceUpdate();
    }
  }, [labels]);

  React.useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <SelectContext.Provider
      value={{ value, onValueChange: handleValueChange, open, setOpen, disabled, labels, registerLabel }}
    >
      <div ref={containerRef} className="relative w-full">
        {children}
      </div>
    </SelectContext.Provider>
  );
}

export const SelectTrigger = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement>
>(({ className, children, ...props }, ref) => {
  const ctx = React.useContext(SelectContext);
  if (!ctx) throw new Error('SelectTrigger must be used inside Select');

  return (
    <button
      ref={ref}
      type="button"
      role="combobox"
      aria-expanded={ctx.open}
      disabled={ctx.disabled || props.disabled}
      onClick={() => ctx.setOpen((o) => !o)}
      className={cn(
        'flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-2 rounded-[8px] border border-black/15 bg-[#ffffff] px-3.5 text-left text-[15px] text-[#111111] transition-colors hover:border-black/25 focus:border-[#0075de] focus:outline-none disabled:cursor-not-allowed disabled:bg-[#f6f5f4] disabled:opacity-60',
        className
      )}
      {...props}
    >
      <span className="truncate">{children}</span>
      <ChevronDown
        className={cn('h-4 w-4 shrink-0 text-[#615d59] transition-transform duration-150', ctx.open && 'rotate-180')}
        aria-hidden="true"
      />
    </button>
  );
});
SelectTrigger.displayName = 'SelectTrigger';

export function SelectValue({ placeholder = 'Select...' }: { placeholder?: string }) {
  const ctx = React.useContext(SelectContext);
  if (!ctx) throw new Error('SelectValue must be used inside Select');
  const label = ctx.labels.get(ctx.value);
  return (
    <span className={cn(!label && !ctx.value && 'text-[#757575]')}>
      {label || ctx.value || placeholder}
    </span>
  );
}

export function SelectContent({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  const ctx = React.useContext(SelectContext);
  if (!ctx) throw new Error('SelectContent must be used inside Select');
  if (!ctx.open) {
    return <div className="hidden">{children}</div>;
  }

  return (
    <div
      role="listbox"
      className={cn(
        'absolute left-0 top-[calc(100%+4px)] z-[100] max-h-64 w-full overflow-y-auto rounded-[8px] border border-black/10 bg-[#ffffff] p-1 shadow-[0_6px_20px_rgba(0,0,0,0.08)]',
        className
      )}
    >
      {children}
    </div>
  );
}

export function SelectItem({
  value,
  children,
  className,
  disabled,
}: {
  value: string;
  children: React.ReactNode;
  className?: string;
  disabled?: boolean;
}) {
  const ctx = React.useContext(SelectContext);
  if (!ctx) throw new Error('SelectItem must be used inside Select');

  const textLabel = typeof children === 'string' ? children : value;
  React.useEffect(() => {
    ctx.registerLabel(value, textLabel);
  }, [ctx, value, textLabel]);

  const selected = ctx.value === value;

  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      disabled={disabled}
      onClick={() => ctx.onValueChange(value)}
      className={cn(
        'flex w-full cursor-pointer items-center justify-between rounded-[6px] px-3 py-2 text-left text-[14px] text-[#111111] transition-colors hover:bg-[#f6f5f4] disabled:cursor-not-allowed disabled:opacity-50',
        selected && 'bg-[#e6f3fe] font-medium text-[#0075de]',
        className
      )}
    >
      <span className="truncate">{children}</span>
      {selected && <Check className="h-4 w-4 shrink-0 text-[#0075de]" aria-hidden="true" />}
    </button>
  );
}
