import type { HostedKeySpec, TouchRuntimeContext } from "./touch-runtime-protocol.mjs";

export const hostedKeyCodes: Record<string, [string, number]> = {
  KeyZ: ["z", 90], KeyX: ["x", 88], KeyC: ["c", 67], KeyU: ["u", 85], ShiftLeft: ["shift", 16], ShiftRight: ["shift", 16],
  Escape: ["escape", 27], ArrowUp: ["arrowup", 38], ArrowDown: ["arrowdown", 40],
  ArrowLeft: ["arrowleft", 37], ArrowRight: ["arrowright", 39],
  Numpad8: ["arrowup", 38], Numpad2: ["arrowdown", 40], Numpad4: ["arrowleft", 37],
  Numpad6: ["arrowright", 39], Numpad7: ["numpad7", 103], Numpad9: ["numpad9", 105],
  Numpad1: ["numpad1", 97], Numpad3: ["numpad3", 99],
  ControlLeft: ["control", 17], ControlRight: ["control", 17], KeyQ: ["q", 81],
  KeyS: ["s", 83], Home: ["home", 36], Enter: ["enter", 13], NumpadEnter: ["enter", 13],
  KeyD: ["d", 68], KeyR: ["r", 82], Tab: ["tab", 9], Backspace: ["backspace", 8],
  F1: ["f1", 112], F2: ["f2", 113], F3: ["f3", 114], F4: ["f4", 115],
  F5: ["f5", 116], F6: ["f6", 117], F7: ["f7", 118], F12: ["f12", 123],
};

export const mappingKeyCodes: Record<string, [string, number]> = {...hostedKeyCodes,
  KeyW: ['w',87], KeyA: ['a',65], KeyJ: ['j',74], KeyK: ['k',75], KeyL: ['l',76], KeyH: ['h',72], Space: [' ',32],
  KeyT: ['t',84], KeyF: ['f',70], KeyB: ['b',66],
  Numpad8: ['arrowup',104],Numpad2: ['arrowdown',98],Numpad4: ['arrowleft',100],Numpad6: ['arrowright',102]};
mappingKeyCodes.Numpad5=['numpad5',101];
for(let n=65;n<=90;n++)mappingKeyCodes['Key'+String.fromCharCode(n)]=[String.fromCharCode(n).toLowerCase(),n];
for(let n=0;n<=9;n++)mappingKeyCodes['Digit'+n]=[String(n),48+n];
for(let n=0;n<=9;n++)if(!mappingKeyCodes['Numpad'+n])mappingKeyCodes['Numpad'+n]=[String(n),96+n];
Object.assign(mappingKeyCodes,{Minus:['-',189],Period:['.',190],NumpadSubtract:['-',109],NumpadDecimal:['.',110],
  NumpadAdd:['+',107],NumpadMultiply:['*',106],NumpadDivide:['/',111],
  Delete:['delete',46],Insert:['insert',45],End:['end',35],PageUp:['pageup',33],PageDown:['pagedown',34],
  Equal:['=',187],BracketLeft:['[',219],BracketRight:[']',221],Semicolon:[';',186],
  Quote:["'",222],Backquote:['`',192],Backslash:['\\',220],Comma:[',',188],Slash:['/',191],
  CapsLock:['capslock',20],NumLock:['numlock',144],ScrollLock:['scrolllock',145],
  PrintScreen:['printscreen',44],Pause:['pause',19],ContextMenu:['contextmenu',93]});
for(let n=1;n<=12;n++)mappingKeyCodes['F'+n]=['f'+n,111+n];

export interface HostedKeyboardEvent extends HostedKeySpec {
  type: string;
  repeat?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  launcherOwnsFocus?: boolean;
}
interface KeyOwner { identity: string; family: string; spec: HostedKeySpec; }
type KeyboardContext = Pick<TouchRuntimeContext, "target" | "game" | "epoch" | "launched" | "spectator">;

function describe(event: HostedKeySpec, codes: Record<string, [string, number]>): KeyOwner | null {
  const code = Object.hasOwn(codes, event.code) ? event.code : "";
  const key = String(event.key || "").toLowerCase().replace(/^esc$/, "escape");
  const values = Object.values(codes);
  const family = code ? codes[code]![0] : values.find(([name]) => name === key)?.[0] ?? values.find(([, number]) => number === event.keyCode)?.[0];
  if (!family) return null;
  // A physical modifier side is stronger evidence than a WebView's location.
  const location = code.endsWith("Left") && /^(Shift|Control)/.test(code) ? 1
    : code.endsWith("Right") && /^(Shift|Control)/.test(code) ? 2
    : code.startsWith("Numpad") ? 3 : Number.isInteger(event.location) ? event.location! : 0;
  return { family, identity: code || `${family}:${location}`,
    spec: {code: code || event.code || "", key: event.key || "", keyCode: event.keyCode || 0, location} };
}

// Host protocol ownership: releases carry the original DOWN identity so every
// adapter, including older shells, can retire the owner it actually installed.
export class HostedKeyboard {
  private readonly codes: Record<string, [string, number]>;
  constructor(codes = hostedKeyCodes) { this.codes = codes; }
  private owners = new Map<string, KeyOwner>();
  private retiredFamilies = new Set<string>();
  private context: KeyboardContext | null = null;

  recognizes(event: HostedKeySpec): boolean { return !!describe(event, this.codes); }

  clear(): void {
    for (const owner of this.owners.values()) this.retiredFamilies.add(owner.family);
    this.owners.clear(); this.context = null;
  }

  forward(event: HostedKeyboardEvent, context: KeyboardContext, launcherOwnsFocus: boolean): HostedKeySpec[] {
    if (this.context?.target !== context.target || this.context?.game !== context.game ||
        this.context?.epoch !== context.epoch) this.clear();
    this.context = context;
    if (!context.launched || !context.target || context.epoch <= 0 || context.spectator) {
      this.clear(); return [];
    }
    const key = describe(event, this.codes);
    if (!key) return [];
    const exact = this.owners.get(key.identity);
    const candidates = [...this.owners.values()].filter(owner => owner.family === key.family);
    const sameSide = candidates.filter(owner => owner.spec.location === key.spec.location);
    const down = event.type === "keydown";
    if (down) {
      if (launcherOwnsFocus || event.altKey || event.metaKey) return [];
      const existing = exact || (!Object.hasOwn(this.codes, event.code)
        ? sameSide.length === 1 ? sameSide[0] : !key.spec.location && candidates.length === 1 ? candidates[0] : undefined
        : undefined);
      // A repeat after blur/reset cannot recreate an owner without a fresh DOWN.
      if (event.repeat && !existing) return [];
      if (existing) return [existing.spec];
      this.retiredFamilies.delete(key.family);
      this.owners.set(key.identity, key);
      return [key.spec];
    }
    let released = exact ? [exact] : sameSide;
    if (!released.length) released = candidates.filter(owner => !owner.spec.location && !Object.hasOwn(this.codes, owner.spec.code));
    if (!released.length && !Object.hasOwn(this.codes, event.code) && !key.spec.location) released = candidates;
    for (const owner of released) this.owners.delete(owner.identity);
    if (released.length) {
      this.retiredFamilies.add(key.family);
      return released.map(owner => owner.spec);
    }
    // Preserve release-only vendor-keyboard events over the game. Launcher UI
    // and spectators must never create input, even when no DOWN was observed.
    return launcherOwnsFocus || this.retiredFamilies.has(key.family) ? [] : [key.spec];
  }
}
