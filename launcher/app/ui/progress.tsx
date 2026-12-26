import { forwardRef } from 'react';
import { Progress as Primitive } from '@base-ui/react/progress';
import { cn } from './utils';

type IndicatorProps = Omit<Primitive.Indicator.Props, 'className'> & { className?: string };
export const ProgressIndicator = forwardRef<HTMLDivElement, IndicatorProps>(function ProgressIndicator(
  { className, ...props },
  ref,
) {
  return (
    <Primitive.Indicator
      ref={ref}
      data-slot="progress-indicator"
      className={cn('ui-progress-indicator', className)}
      {...props}
    />
  );
});

type ProgressProps = Omit<Primitive.Root.Props, 'className' | 'min'> & {
  className?: string;
  smooth?: boolean;
  inline?: boolean;
};
export const Progress = forwardRef<HTMLDivElement, ProgressProps>(function Progress(
  { className, value, max = 100, smooth, inline, children, ...props },
  ref,
) {
  const limit = Number.isFinite(max) && max > 0 ? max : 100;
  const current = typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(limit, value)) : null;
  // Transform animation needs a full-width bar. Base UI handles normal widths.
  const style = smooth && current !== null ? { width: '100%', transform: `scaleX(${current / limit})` } : undefined;
  return (
    <Primitive.Root
      render={inline ? <span /> : undefined}
      {...props}
      ref={ref}
      value={current}
      max={limit}
      data-slot="progress"
      data-smooth={smooth || undefined}
      className={cn('ui-progress', className)}
    >
      {children ?? <ProgressIndicator render={inline ? <span /> : undefined} style={style} />}
    </Primitive.Root>
  );
});
