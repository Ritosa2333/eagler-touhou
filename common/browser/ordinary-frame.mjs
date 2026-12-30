// Milliseconds. Like AdvanceOrdinaryFrame, ordinary play can advance once per
// wake-up. Keep the phase of the next deadline, never the missed whole steps.
// Replay seeking, room correction and explicit fast-forward have other clocks.
export function ordinaryFrame(accumulated, interval) {
  const due = Math.floor((accumulated + 1e-7) / interval);
  if (due < 1) return {steps: 0, remainder: accumulated};
  return {steps: 1, remainder: Math.max(0, accumulated - due * interval)};
}
