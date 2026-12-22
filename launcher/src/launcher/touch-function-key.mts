// Ordinary special input remains a C tap. Charge buttons use the game's own held key.
export const functionKeySpec = Object.freeze({ code: "KeyC", key: "c", keyCode: 67 });
export const th03ChargeKeySpec = Object.freeze({code:"ShiftLeft",key:"Shift",keyCode:16,location:1});
export const th19ChargeKeySpec = Object.freeze({code:"KeyX",key:"x",keyCode:88});
export const th128FreezeKeySpec = Object.freeze({code:"KeyZ",key:"z",keyCode:90});
export const functionKeyGames: ReadonlySet<string> = new Set(["th03", "th11", "th13", "th16", "th128", "th19", "hsob"]);
export const nativePracticeKeyGames: ReadonlySet<string> = new Set(["th02", "th04"]);

export function createFunctionKeyOwner(send: (down: boolean) => void,
  mode: "tap" | "hold" = "tap",
  schedule: (fn: () => void) => unknown = fn => setTimeout(fn, 50),
  cancel: (timer: unknown) => void = timer => clearTimeout(timer as ReturnType<typeof setTimeout>)) {
  let held = false, pointer: number | null = null, timer: unknown = null;
  let queued = 0;
  const releaseKey = () => { if (timer !== null) cancel(timer); timer = null;
    if (held) { held = false; send(false); } };
  const pulse = () => {
    held = true; send(true);
    timer = schedule(() => {
      timer = null; held = false; send(false);
      // Preserve a sampled UP between pulses. An immediate UP/DOWN pair can
      // collapse back into a hold before Runtime's next logical input sample.
      timer = schedule(() => {
        timer = null;
        if (queued > 0) { queued--; pulse(); }
      });
    });
  };
  const release = () => { pointer = null; queued = 0; releaseKey(); };
  return {
    down(id: number) { if (pointer !== null) return false;
      if (mode === "tap") {
        pointer = id;
        if (timer !== null) queued++; else pulse();
        return true;
      }
      if (timer !== null) cancel(timer); timer = null; pointer = id;
      if (!held) { held = true; send(true); }
      return true; },
    up(id: number) { if (pointer !== id) return; pointer = null;
      // Ensure a very short tap survives at least one 60 Hz sample. Long holds
      // remain held; cancellation/background always releases immediately.
      if (mode === "hold") timer = schedule(releaseKey); },
    lost(id: number) { if (pointer === id) release(); },
    cancel: release,
  };
}
