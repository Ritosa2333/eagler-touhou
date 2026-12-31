import { useRef } from 'react';
import { Slider as Primitive } from '@base-ui/react/slider';
import { cn } from './utils';

type SliderProps = Omit<
  Primitive.Root.Props<number>,
  'className' | 'value' | 'defaultValue' | 'onValueChange' | 'onValueCommitted'
> & {
  className?: string;
  value: number;
  inverted?: boolean;
  onValueChange(value: number): void;
  onValueCommit?(value: number): void;
  onValueCancel?(): void;
  'aria-label': string;
};

/** Preview while dragging, release on cancel, and commit each keyboard adjustment immediately. */
export function Slider({
  value,
  min = 0,
  max = 100,
  step = 1,
  inverted,
  onValueChange,
  onValueCommit,
  onValueCancel,
  className,
  'aria-label': label,
  'aria-valuetext': valueText,
  'aria-describedby': description,
  ...props
}: SliderProps) {
  const start = useRef(value);
  // Mobile chat measures scroll from the top. Base UI vertical sliders start at the bottom.
  const convert = (next: number) => (inverted ? max + min - next : next);
  return (
    <Primitive.Root
      {...props}
      data-slot="slider"
      className={cn('ui-kit-slider', className)}
      min={min}
      max={max}
      step={step}
      largeStep={step * 10}
      value={convert(value)}
      onPointerDownCapture={(event) => {
        start.current = value;
        props.onPointerDownCapture?.(event);
      }}
      onValueChange={(next, details) => {
        if (props.disabled) return details.cancel();
        onValueChange(convert(next));
      }}
      onValueCommitted={(next, { event, reason }) => {
        const result = convert(next);
        if (
          event.type === 'pointercancel' ||
          event.type === 'touchcancel' ||
          ((reason === 'drag' || reason === 'track-press') && result === start.current)
        ) {
          onValueCancel?.();
        } else {
          onValueCommit?.(result);
        }
      }}
    >
      <Primitive.Control data-slot="slider-control" className="ui-kit-slider-control">
        <Primitive.Track data-slot="slider-track" className="ui-kit-slider-track">
          <Primitive.Indicator data-slot="slider-range" className="ui-kit-slider-range" />
        </Primitive.Track>
        <Primitive.Thumb
          data-slot="slider-thumb"
          className="ui-kit-slider-thumb"
          aria-label={label}
          aria-valuetext={valueText ?? (inverted ? String(value) : undefined)}
          aria-describedby={description}
          onKeyDown={(event) => {
            if (!inverted || props.disabled || (event.key !== 'Home' && event.key !== 'End')) return;
            event.preventDefault();
            const target = event.key === 'Home' ? min : max;
            if (target === value) return;
            onValueChange(target);
            onValueCommit?.(target);
          }}
        />
      </Primitive.Control>
    </Primitive.Root>
  );
}
