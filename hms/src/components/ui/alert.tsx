import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { cn } from '@/lib/utils';

const alertVariants = cva(
  'relative flex w-full items-start gap-3 rounded-[8px] border px-4 py-3.5 text-[14px] leading-relaxed',
  {
    variants: {
      variant: {
        info: 'border-[#1F6C9F]/20 bg-[#E1F3FE] text-[#1F6C9F]',
        success: 'border-[#346538]/20 bg-[#EDF3EC] text-[#346538]',
        warning: 'border-[#956400]/20 bg-[#FBF3DB] text-[#956400]',
        danger: 'border-[#9F2F2D]/20 bg-[#FDEBEC] text-[#9F2F2D]',
      },
    },
    defaultVariants: {
      variant: 'info',
    },
  }
);

const variantIcons = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  danger: AlertCircle,
} as const;

export interface AlertProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof alertVariants> {
  hideIcon?: boolean;
}

export function Alert({
  className,
  variant = 'info',
  hideIcon = false,
  children,
  ...props
}: AlertProps) {
  const resolvedVariant = variant ?? 'info';
  const Icon = variantIcons[resolvedVariant];
  const role = resolvedVariant === 'danger' || resolvedVariant === 'warning' ? 'alert' : 'status';

  return (
    <div role={role} className={cn(alertVariants({ variant: resolvedVariant }), className)} {...props}>
      {!hideIcon && <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
      <div className="min-w-0 flex-1 space-y-1">{children}</div>
    </div>
  );
}

export function AlertTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h5 className={cn('text-[14px] font-semibold leading-snug', className)} {...props} />;
}

export function AlertDescription({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('text-[13px] leading-relaxed opacity-90', className)} {...props} />;
}
