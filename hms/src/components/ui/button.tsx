import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

export const buttonVariants = cva(
  'group rubberband-tap inline-flex items-center justify-center gap-2 whitespace-nowrap font-medium transition-[transform,background-color,color,border-color] duration-200 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0075de] disabled:pointer-events-none disabled:opacity-45 touch-manipulation cursor-pointer',
  {
    variants: {
      variant: {
        primary: 'rounded-full bg-[#0075de] text-[#ffffff] hover:bg-[#0066c4]',
        ghost: 'rounded-full bg-[#e6f3fe] text-[#0075de] hover:bg-[#d5ebfd]',
        subtle: 'rounded-full border border-black/10 bg-[#ffffff] text-[#111111] hover:bg-[#f6f5f4]',
        outline: 'rounded-[4px] border border-black/85 bg-transparent text-[#111111] hover:bg-black/5',
        link: 'rounded-[8px] bg-transparent text-[#0075de] hover:underline px-1.5 py-1',
        danger: 'rounded-[8px] border border-[#e32d14]/35 bg-[#e32d14]/5 text-[#e32d14] hover:bg-[#e32d14]/10',
      },
      size: {
        default: 'min-h-[44px] px-5 py-2.5 text-[15px] font-semibold leading-none',
        sm: 'min-h-[44px] px-4 py-2 text-[14px] font-semibold leading-none',
        lg: 'min-h-[48px] px-6 py-3 text-[15px] font-semibold leading-none',
        icon: 'h-11 w-11 rounded-[8px]',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button
      ref={ref}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
);
Button.displayName = 'Button';
