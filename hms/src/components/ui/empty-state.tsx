import { Inbox, Stethoscope, Users, type LucideIcon } from 'lucide-react';
import { AnimatedIcon } from '@/components/ui/animated-icon';
import { Button } from '@/components/ui/button';

interface EmptyStateProps {
  icon?: LucideIcon;
  mood?: 'wave' | 'calm' | 'search' | 'celebrate';
  illustration?: 'mascot' | 'reception' | 'doctor';
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({
  icon,
  illustration = 'mascot',
  title,
  description,
  actionLabel,
  onAction,
}: EmptyStateProps) {
  const IconComponent =
    icon ??
    (illustration === 'reception'
      ? Users
      : illustration === 'doctor'
        ? Stethoscope
        : Inbox);

  return (
    <div className="flex flex-col items-center justify-center rounded-[12px] border border-dashed border-black/[0.08] bg-[var(--color-paper-warmth)] px-6 py-12 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-[12px] border border-black/[0.08] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        <AnimatedIcon
          icon={IconComponent}
          motion="hover-scale"
          className="h-5 w-5 text-[var(--color-notion-blue)]"
          aria-hidden="true"
        />
      </div>

      <h3 className="text-[17px] font-semibold text-[var(--color-ink-black)]">{title}</h3>
      <p className="mt-1.5 max-w-md text-[14px] leading-[1.45] text-[var(--color-graphite)]">
        {description}
      </p>
      {actionLabel && onAction && (
        <Button className="mt-5" onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </div>
  );
}
