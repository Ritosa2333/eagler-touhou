import { forwardRef } from 'react';
import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { useRender } from '@base-ui/react/use-render';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './utils';

const buttonVariants = cva(
  'ui-kit-button inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md border border-solid border-transparent font-sans text-sm font-medium no-underline outline-none transition-colors select-none touch-manipulation focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary/90',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/75',
        outline: 'border-[var(--kit-control-border)] bg-card text-foreground hover:bg-accent active:bg-secondary',
        toolbar:
          'border-[var(--kit-control-border)] bg-secondary font-semibold text-secondary-foreground hover:bg-[color-mix(in_srgb,var(--kit-secondary),var(--kit-foreground)_9%)] [&:is([data-active=true],[aria-expanded=true])]:border-ring [&:is([data-active=true],[aria-expanded=true])]:bg-[color-mix(in_srgb,var(--kit-secondary),var(--kit-foreground)_16%)]',
        ghost: 'bg-transparent text-muted-foreground hover:bg-accent hover:text-foreground',
        destructive: 'bg-destructive/10 text-destructive hover:bg-destructive/20',
        link: 'bg-transparent text-foreground underline-offset-4 hover:underline',
      },
      size: {
        sm: 'h-8 px-3 text-xs',
        default: 'h-9 px-4',
        lg: 'h-11 px-5',
        icon: 'size-11 p-0',
        'icon-sm': 'size-8 p-0',
        row: 'h-auto min-h-10 w-full justify-start gap-2.5 whitespace-normal px-2.5 py-2 text-left text-[13px] pointer-coarse:min-h-11 max-[780px]:min-h-11 [&>svg:last-child]:ml-auto',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);
type ButtonBaseProps = useRender.ComponentProps<'button'>;

// Keep link semantics for composed navigation and use native buttons for actions.
export const ButtonBase = forwardRef<HTMLButtonElement, ButtonBaseProps>(function ButtonBase(
  { render, type = 'button', ...props },
  ref,
) {
  return useRender({
    ref,
    render: render ?? <ButtonPrimitive type={type} />,
    props,
  });
});

export type ButtonProps = ButtonBaseProps & VariantProps<typeof buttonVariants>;
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'default', size = 'default', className, ...props },
  ref,
) {
  return (
    <ButtonBase
      ref={ref}
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
});
