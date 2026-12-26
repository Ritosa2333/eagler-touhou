import { forwardRef, type ComponentPropsWithoutRef } from 'react';
import { Checkbox } from '@base-ui/react/checkbox';
import { Switch } from '@base-ui/react/switch';
import { CheckIcon } from 'lucide-react';
import { Button as KitButton, ButtonBase, type ButtonProps as KitButtonProps } from './button';

export type ButtonVariant =
  | 'action'
  | 'primary'
  | 'quiet'
  | 'toolbar'
  | 'tab'
  | 'choice'
  | 'icon'
  | 'danger'
  | 'unstyled';
export type ButtonProps = Omit<KitButtonProps, 'variant'> & { variant?: ButtonVariant };
const buttonAppearance = {
  action: 'outline',
  primary: 'default',
  danger: 'destructive',
  quiet: 'ghost',
  icon: 'ghost',
  toolbar: 'toolbar',
} as const;

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'action', className = '', type = 'button', size, ...props },
  ref,
) {
  if (variant === 'tab' || variant === 'choice' || variant === 'unstyled') {
    return (
      <ButtonBase
        {...props}
        ref={ref}
        type={type}
        className={`${variant === 'unstyled' ? 'ui-control' : 'ui-button ui-control'} ${className}`.trim()}
        data-ui-variant={variant}
      />
    );
  }
  return (
    <KitButton
      {...props}
      ref={ref}
      type={type}
      variant={buttonAppearance[variant]}
      size={size ?? (variant === 'icon' ? 'icon' : variant === 'toolbar' ? 'lg' : 'default')}
      data-ui-variant={variant}
      className={`ui-button ui-control ${className}`}
    />
  );
});

type CheckProps = Omit<ComponentPropsWithoutRef<typeof Checkbox.Root>, 'className'> & { className?: string };
export const Check = forwardRef<HTMLButtonElement, CheckProps>(function Check({ className = '', ...props }, ref) {
  return (
    <Checkbox.Root
      nativeButton
      render={<button type="button" />}
      {...props}
      data-slot="checkbox"
      ref={ref}
      className={`ui-checkbox ${className}`.trim()}
    >
      <Checkbox.Indicator data-slot="checkbox-indicator">
        <CheckIcon aria-hidden="true" />
      </Checkbox.Indicator>
    </Checkbox.Root>
  );
});

type ToggleProps = Omit<ComponentPropsWithoutRef<typeof Switch.Root>, 'className'> & { className?: string };
export const Toggle = forwardRef<HTMLButtonElement, ToggleProps>(function Toggle({ className = '', ...props }, ref) {
  return (
    <Switch.Root
      nativeButton
      render={<button type="button" />}
      {...props}
      data-slot="switch"
      ref={ref}
      className={`ui-switch ${className}`.trim()}
    >
      <Switch.Thumb data-slot="switch-thumb" className="ui-switch-thumb" />
    </Switch.Root>
  );
});
