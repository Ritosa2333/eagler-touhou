import { forwardRef } from 'react';
import { Tabs as Primitive } from '@base-ui/react/tabs';
import { cn } from './utils';

export const Tabs = forwardRef<HTMLDivElement, Primitive.Root.Props>(function Tabs(props, ref) {
  return <Primitive.Root {...props} ref={ref} data-slot="tabs" />;
});
export const TabsContent = forwardRef<HTMLDivElement, Primitive.Panel.Props>(function TabsContent(props, ref) {
  return <Primitive.Panel {...props} ref={ref} data-slot="tabs-content" />;
});

type ListProps = Omit<Primitive.List.Props, 'className'> & { className?: string };
export const TabsList = forwardRef<HTMLDivElement, ListProps>(function TabsList({ className, ...props }, ref) {
  return (
    <Primitive.List
      activateOnFocus
      {...props}
      ref={ref}
      data-slot="tabs-list"
      className={cn('ui-tabs-list', className)}
    />
  );
});

type TriggerProps = Omit<Primitive.Tab.Props, 'className'> & { className?: string };
export const TabsTrigger = forwardRef<HTMLButtonElement, TriggerProps>(function TabsTrigger(
  { className, ...props },
  ref,
) {
  return <Primitive.Tab {...props} ref={ref} data-slot="tabs-trigger" className={cn('ui-tabs-trigger', className)} />;
});
