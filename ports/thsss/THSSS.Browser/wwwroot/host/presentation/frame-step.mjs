import { ordinaryFrame } from "./ordinary-frame.mjs";

export const LOGIC_STEP_MS = 1000 / 60;

export function advanceFrame({ acc, deltaMs, unlocked }) {
  // Carry a rounded timestamp's early tick into the next deadline.
  const { steps, remainder } = ordinaryFrame(acc + Math.max(0, deltaMs), LOGIC_STEP_MS, 1);
  return { acc: remainder, steps, draw: unlocked || steps > 0 };
}
