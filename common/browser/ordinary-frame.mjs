// Milliseconds. Like AdvanceOrdinaryFrame, ordinary play can advance once per
// wake-up. Keep the phase of the next deadline, never the missed whole steps.
// Replay seeking, room correction and explicit fast-forward have other clocks.
// An early callback can borrow time. Keep that negative phase so the next
// callback cannot use the same part of the interval a second time.
export function ordinaryFrame(accumulated, interval, earlyTolerance = 0) {
  const due = Math.floor((accumulated + earlyTolerance + 1e-7) / interval);
  if (due < 1) return {steps: 0, remainder: accumulated};
  return {steps: 1, remainder: Math.max(-earlyTolerance, accumulated - due * interval)};
}
