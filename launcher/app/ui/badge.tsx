import { forwardRef } from 'react';
import { useRender } from '@base-ui/react/use-render';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './utils';

const badgeVariants = cva('ui-badge', {
  variants: {
    variant: { secondary: 'ui-badge-secondary', outline: 'ui-badge-outline', destructive: 'ui-badge-destructive' },
  },
  defaultVariants: { variant: 'secondary' },
});
type BadgeProps = useRender.ComponentProps<'span'> & VariantProps<typeof badgeVariants>;

export const Badge = forwardRef<HTMLSpanElement, BadgeProps>(function Badge(
  { className, variant = 'secondary', render, ...props },
  ref,
) {
  return useRender({
    defaultTagName: 'span',
    render,
    ref,
    state: { slot: 'badge', variant },
    props: { ...props, className: cn(badgeVariants({ variant }), className) },
  });
});
