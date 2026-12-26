import { forwardRef, type ComponentPropsWithoutRef } from 'react';
import { ToggleGroup } from '@base-ui/react/toggle-group';
import { Toggle } from '@base-ui/react/toggle';
import { cn } from './utils';

type ChoiceGroupProps = Omit<ToggleGroup.Props, 'value' | 'defaultValue' | 'onValueChange' | 'multiple'> & {
  type: 'single';
  value: string;
  onValueChange(value: string): void;
};

export function ChoiceGroup({ type, value, onValueChange, ...props }: ChoiceGroupProps) {
  return (
    <ToggleGroup
      {...props}
      data-slot="choice-group"
      data-type={type}
      value={value ? [value] : []}
      onValueChange={([next]) => {
        if (next !== undefined) onValueChange(next);
      }}
    />
  );
}

export const ChoiceItem = forwardRef<
  HTMLButtonElement,
  Omit<ComponentPropsWithoutRef<typeof Toggle>, 'className'> & { className?: string }
>(function ChoiceItem({ className, ...props }, ref) {
  return (
    <Toggle
      {...props}
      ref={ref}
      data-slot="choice-item"
      className={cn(
        'ui-kit-choice inline-flex items-center justify-center gap-2 rounded-md border-0 bg-transparent px-3 py-2 font-sans text-sm font-medium text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-pressed:bg-secondary data-pressed:text-foreground disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
        className,
      )}
    />
  );
});
