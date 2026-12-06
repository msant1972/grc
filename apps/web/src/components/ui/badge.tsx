import { cva, type VariantProps } from 'class-variance-authority';
import type { HTMLAttributes } from 'react';
import { cn } from '../../lib/utils';

/** Badges com a paleta semântica da secção 5.1 (cor principal sobre fundo suave). */
const badgeVariants = cva('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap', {
  variants: {
    tone: {
      primary: 'bg-primary-soft text-primary dark:text-blue-300',
      accent: 'bg-accent-soft text-accent dark:text-indigo-300',
      success: 'bg-success-soft text-success',
      warning: 'bg-warning-soft text-warning',
      high: 'bg-high-soft text-high',
      critical: 'bg-critical-soft text-critical',
      neutral: 'bg-neutral-soft text-neutral dark:text-slate-300',
    },
  },
  defaultVariants: { tone: 'neutral' },
});

export function Badge({ className, tone, ...props }: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
