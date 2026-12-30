import { createGameZoomController } from '../../src/launcher/game-zoom.mts';
import {
  touchLayoutControlMeta,
  touchLayoutControlNames,
  type TouchLayoutProfile,
} from '../../src/launcher/touch-layout-model.mts';
import { effectiveControlScale, effectivePlacement, fitJoystickDefaults } from '../components/settings/touch-layout-geometry';
import { createPlayerTouch } from './player-touch';
import { createPlayerKeyboard } from './player-keyboard';
import { createPlayerGamepad } from './player-gamepad';
import type { BrowserSession } from '../session/browser-session';
import type { Translate } from '../i18n';
import type { RuntimeWindow, RuntimeLauncherControlContext } from './runtime';
import type { SettingsSnapshot } from '../models/game-settings';
import { PRODUCT_GAMES } from '../../src/contracts/product-catalog.mts';
import { touchFunction } from '../../src/launcher/touch-function-key.mts';
import catalog from '../../../native/assets/touch_layout_catalog.json' with { type: 'json' };

// Older runtimes continue using the browser controls and the same editor.
export function configureGameDisplay(target: RuntimeWindow, controls: RuntimeLauncherControlContext,
  settings: SettingsSnapshot, fireEnabled: boolean,
  onChange: (music: number, effects: number, fire?: boolean) => void) {
  const module = target.Module, configure = target.core?.eagler_touch_configure;
  if (!module) return false;
  const {game, options, launcherControls} = controls;
  module.eaglerPixelPerfect = settings.options.pixelPerfectEnabled;
  if (!configure) return false;
  if (!options.touchEnabled || options.netplaySpectator || options.replayViewer) {
    configure(0, 0);
    return false;
  }
  const defaults = game === 'th075' ? catalog.profiles.th075 : catalog.profiles.shared;
  const profiles = Object.fromEntries((['portrait', 'landscape'] as const).map(direction => {
    const profile = launcherControls.touchLayout?.profiles[direction];
    const controls = Object.fromEntries(touchLayoutControlNames.map(name =>
      [name, {...defaults[direction].controls[name], ...profile?.controls[name]}]));
    return [direction, {controls, viewport: profile?.viewport ?? {x: 0}, custom: !!profile}];
  }));
  const action = touchFunction(game), locale = settings.context.uiLocale;
  const {bgmVolume, sfxVolume} = settings.options;
  const {touchLayout: _, ...buttons} = launcherControls;
  const {touchMovementMode, touchFocusMode, touchSensitivity, doubleTapBombEnabled} = options;
  const config = {schema: 'eagler-touhou/native-touch/1', profiles, bgmVolume, sfxVolume, fireEnabled,
    functionKey: action ? {keyCode: action.key.keyCode, label: action.label, hold: action.mode === 'hold'} : {},
    fontPrefix: locale === 'ja' ? '/fonts/touch-jp' : '/fonts/touch-sc',
    locale: locale === 'ja' ? 2 : locale === 'en' ? 1 : 0, density: target.devicePixelRatio ?? 1,
    magnifierEnabled: buttons.magnifierEnabled,
    options: {...buttons, touchMovementMode, touchFocusMode, touchSensitivity, doubleTapBombEnabled}};
  if (!module.FS) return false;
  module.FS.writeFile('/touch.json', new TextEncoder().encode(JSON.stringify(config)), {canOwn: true});
  if (!configure(1, Number(PRODUCT_GAMES[game].touchFire.mode === 'held-key'))) return false;
  module.onTouchPreferences = onChange;
  return true;
}

const keyboardUiSelector = 'input,select,textarea,button,dialog,[role=dialog],[role=menu]';
function chatKeyboardPort(session: BrowserSession) {
  return {
    chat: session.room.quickChat,
    chatOwnsTarget: (target: EventTarget | null) =>
      target instanceof Element && !!target.closest('.mp-quick-chat') && !target.closest('[role=menu]'),
    chatTextTarget: (target: EventTarget | null) =>
      target instanceof Element && !!target.closest('.mp-quick-chat input'),
    launcherOwnsTarget: (target: EventTarget | null) =>
      !!target && 'closest' in target && typeof target.closest === 'function' && !!target.closest(keyboardUiSelector),
  };
}
export function bindSpectatorChatKeyboard({
  session,
  document,
  window,
}: {
  session: BrowserSession;
  document: Document;
  window: Window;
}) {
  const runtime = session.getRuntime(),
    frame = document.getElementById('gameFrame') as HTMLIFrameElement | null;
  if (!runtime || !frame) throw Error('Runtime frame must be attached before chat shortcuts');
  return createPlayerKeyboard({
    runtime,
    window,
    document,
    frame,
    ...chatKeyboardPort(session),
    shortcutsOnly: true,
    android: false,
    playerOpen: () => session.getSnapshot().playerOpen,
    releaseHeldTouchFire() {},
    cancelTouchFunction() {},
    isPlayerFullscreen: session.nativeTouch.isFullscreen,
    toggleFullscreen: () => {
      void session.togglePlayerFullscreen();
    },
  });
}

/** Main7088–7095/9523–9526: observe actual orientation and safe-zone changes;
 * an explicit successful lock also waits two frames for settled viewport metrics.
 * This is the same binding used below, with injectable browser scheduling. */
export function bindPlayerLayoutUpdates({
  window,
  safeZone,
  applyLayout,
}: {
  window: Pick<
    Window,
    | 'addEventListener'
    | 'removeEventListener'
    | 'requestAnimationFrame'
    | 'cancelAnimationFrame'
    | 'visualViewport'
    | 'screen'
  > & { ResizeObserver?: typeof ResizeObserver };
  safeZone: Element;
  applyLayout(): void;
}) {
  let disposed = false;
  const viewport = window.visualViewport,
    orientation = window.screen.orientation;
  type Pending = { frame: number | null; resolve(value: boolean): void; reject(error: unknown): void };
  const pending = new Set<Pending>();
  const refresh = () => {
    if (!disposed) applyLayout();
  };
  window.addEventListener('resize', refresh, { passive: true });
  viewport?.addEventListener('resize', refresh, { passive: true });
  orientation?.addEventListener?.('change', refresh);
  const observer = typeof window.ResizeObserver === 'function' ? new window.ResizeObserver(refresh) : null;
  observer?.observe(safeZone);
  function relayoutAfterOrientation(): Promise<boolean> {
    if (disposed) return Promise.resolve(false);
    return new Promise<boolean>((resolve, reject) => {
      const task: Pending = { frame: null, resolve, reject };
      pending.add(task);
      task.frame = window.requestAnimationFrame(() => {
        task.frame = null;
        if (disposed) {
          pending.delete(task);
          resolve(false);
          return;
        }
        task.frame = window.requestAnimationFrame(() => {
          task.frame = null;
          pending.delete(task);
          if (disposed) {
            resolve(false);
            return;
          }
          try {
            applyLayout();
            resolve(true);
          } catch (error) {
            reject(error);
          }
        });
      });
    });
  }
  return {
    relayoutAfterOrientation,
    dispose() {
      if (disposed) return;
      disposed = true;
      window.removeEventListener('resize', refresh);
      viewport?.removeEventListener('resize', refresh);
      orientation?.removeEventListener?.('change', refresh);
      observer?.disconnect();
      for (const task of pending) {
        if (task.frame !== null) window.cancelAnimationFrame(task.frame);
        task.resolve(false);
      }
      pending.clear();
    },
  };
}
/** Main2816: shared saved-layout presentation for gameplay and boot preview. */
export function applySavedPlayerTouchLayout(
  player: HTMLElement,
  safe: HTMLElement,
  profile: TouchLayoutProfile | null,
) {
  const controls = touchLayoutControlNames.map((name) => ({
    name,
    node: player.querySelector<HTMLElement>(`#${touchLayoutControlMeta[name].id}`)!,
  }));
  if (!profile) {
    player.classList.remove('touch-layout-custom');
    for (const { node } of controls)
      for (const property of ['--touch-layout-x', '--touch-layout-y', '--touch-layout-scale', 'z-index'])
        node.style.removeProperty(property);
    fitJoystickDefaults(player, safe.getBoundingClientRect());
    return;
  }
  const hostRect = player.getBoundingClientRect(),
    safeRect = safe.getBoundingClientRect();
  if (!hostRect.width || !hostRect.height || !safeRect.width || !safeRect.height) return;
  player.classList.add('touch-layout-custom');
  for (const { name, node } of controls) {
    const item = profile.controls[name];
    if (!item) continue;
    const position = effectivePlacement(node, item, safeRect);
    node.style.setProperty('--touch-layout-x', `${safeRect.left - hostRect.left + position.x * safeRect.width}px`);
    node.style.setProperty('--touch-layout-y', `${safeRect.top - hostRect.top + position.y * safeRect.height}px`);
    node.style.setProperty('--touch-layout-scale', String(effectiveControlScale(node, item, safeRect)));
    node.style.zIndex = String(
      31 + (Number.isFinite(item.priority) ? item.priority : touchLayoutControlMeta[name].priority),
    );
  }
}
/** Bounded DOM binding for the permanent player. Input protocol, preferences,
 * native window identity and iframe/save lifetime stay with existing owners. */
export function bindPlayerInput({
  session,
  document,
  window,
  translate: t,
  legacyTouch = true,
}: {
  session: BrowserSession;
  document: Document;
  window: Window;
  translate: Translate;
  legacyTouch?: boolean;
}) {
  const attachedRuntime = session.getRuntime();
  if (!attachedRuntime) throw new Error('Runtime frame must be attached before input');
  const runtime = attachedRuntime;
  const element = <T extends HTMLElement = HTMLElement>(id: string) => {
    const value = document.getElementById(id);
    if (!value) throw new Error(`Missing original Player element: ${id}`);
    return value as T;
  };
  const player = element('player'),
    frame = element<HTMLIFrameElement>('gameFrame'),
    viewport = element('gameViewport');
  const android = /\bAndroid\b/i.test(window.navigator.userAgent);
  const ios =
    /iPad|iPhone|iPod/i.test(window.navigator.userAgent) ||
    (/Macintosh/i.test(window.navigator.userAgent) && window.navigator.maxTouchPoints > 1);
  const editing = () => session.touchLayout.getSnapshot().isEditing;
  const orientation = () =>
    (window.visualViewport?.width || document.documentElement.clientWidth || player.clientWidth) >=
    (window.visualViewport?.height || document.documentElement.clientHeight || player.clientHeight)
      ? 'landscape'
      : 'portrait';
  const nativeTouch = () => runtime.getSnapshot().nativeTouch === true;
  const profile = () => session.touchLayout.getSnapshot().saved?.profiles[orientation()] ?? null;
  const refocus = () => {
    if (!runtime.getSnapshot().roomInputPending && document.activeElement !== frame) frame.focus({ preventScroll: true });
  };
  const toggle = legacyTouch ? element('gameZoomToggle') : null;
  const safe = legacyTouch ? element('touchLayoutSafeZone') : null;
  function bindLegacyControls(toggle: HTMLElement) {
    const directSurface = element('touchDirectSurface');
    const zoom = createGameZoomController({
      player,
      frame,
      viewport,
      toggle,
      toggleLabel: toggle.querySelector('strong')!,
      scaleLabel: element('gameZoomScale'),
      directSurface,
      getBaseOffset: () => ({ x: nativeTouch() ? 0 : (profile()?.viewport.x ?? 0) * player.clientWidth, y: 0 }),
      getResetLabel: () => t('action.reset'),
      isAvailable: () =>
        !nativeTouch() && !!session.getActiveSettings()?.options.magnifierEnabled &&
        (session.mobile || window.navigator.maxTouchPoints > 0) &&
        runtime.getSnapshot().launched &&
        !editing(),
      minScale: 1,
      maxScale: 3,
    });
    const touch = createPlayerTouch({
      runtime,
      fireState: session.touchFireState,
      getSettings: session.getActiveSettings,
      editing,
      controlsBlocked: () => nativeTouch() || player.classList.contains('browser-practice-open'),
      playerOpen: () => session.getSnapshot().playerOpen,
      iosWebKitTouch: ios,
      refocus,
      zoom,
      document,
      window,
      elements: {
        frame,
        directSurface,
        fire: element('touchFire'),
        focus: element('touchFocus'),
        functionKey: element('touchFunction'),
        escape: element('touchEscape'),
        bomb: element('touchBomb'),
        restart: element('touchRestart'),
        joystick: element('touchJoystick'),
        joystickKnob: element('touchJoystickKnob'),
        thpracBackspace: element('touchThpracBackspace'),
        thpracKeys: [...player.querySelectorAll<HTMLElement>('[data-thprac-key]')],
      },
    });
    return {zoom, touch};
  }
  const controls = toggle ? bindLegacyControls(toggle) : null;
  const zoom = controls?.zoom, touch = controls?.touch;
  const keyboard = createPlayerKeyboard({
    runtime,
    window,
    document,
    frame,
    preferences: session.keyboardPreferences,
    th19Preferences: session.th19Keyboard,
    th075Preferences: session.th075Keyboard,
    th09Local: session.th09LocalInput,
    playerOpen: () => session.getSnapshot().playerOpen,
    roomPauseShortcut: (event,down) => !window.dispatchEvent(new CustomEvent('eagler-room-pause-shortcut',
      {cancelable:true,detail:{event,down}})),
    android,
    ...chatKeyboardPort(session),
    releaseHeldTouchFire: () => touch?.releaseHeldTouchFire(),
    cancelTouchFunction: () => touch?.cancelTouchFunction(),
    isPlayerFullscreen: session.nativeTouch.isFullscreen,
    toggleFullscreen: () => {
      void session.togglePlayerFullscreen();
    },
  });
  const gamepad = createPlayerGamepad({
    runtime,
    model: session.gamepad,
    th075Model: session.th075Gamepad,
    th19Model: session.th19Gamepad,
    th09Local: session.th09LocalInput,
    window,
    document,
    playerOpen: () => session.getSnapshot().playerOpen && !editing(),
  });
  let currentNative: ReturnType<typeof runtime.getMidiEventContext> = null,
    startedEpoch: number | null = null,
    requestedEpoch: number | null = null;
  function applyLayout() {
    if (!safe?.isConnected) return;
    applySavedPlayerTouchLayout(player, safe, profile());
    if (runtime.getSnapshot().launched) zoom?.applyTransform();
  }
  const lockCodes = [
    'Escape',
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    'KeyZ',
    'KeyX',
    'ShiftLeft',
    'ShiftRight',
    'Enter',
    'Tab',
    'Backspace',
    'F1',
    'F2',
    'F3',
    'F4',
    'F5',
    'F6',
    'F7',
    'KeyU',
    'KeyR',
    'F12',
  ];
  const nativeKeyboard = (
    window.navigator as Navigator & { keyboard?: { lock?(codes: string[]): Promise<void>; unlock?(): void } }
  ).keyboard;
  let nativeBound = false;
  let wasFullscreen = false;
  // Fullscreen precedes Runtime preparation. Lock Escape at that boundary,
  // including long DATA/font startup, so a short press remains game input.
  const fullscreen = () => {
    zoom?.cancelGesture();
    const isFullscreen = session.nativeTouch.isFullscreen();
    const exitedFullscreen = wasFullscreen && !isFullscreen;
    wasFullscreen = isFullscreen;
    const {playerOpen, touchHelpOpen} = session.getSnapshot();
    if (isFullscreen && playerOpen && !editing()) {
      void nativeKeyboard?.lock?.(lockCodes).catch(() => {});
      if (!(ios && touch?.hasDirectPointers())) refocus();
    } else if (!isFullscreen) {
      nativeKeyboard?.unlock?.();
      // The browser can leave focus on the fullscreen button after exit.
      const active = document.activeElement;
      if (
        exitedFullscreen && playerOpen && !editing() && !touchHelpOpen && runtime.getSnapshot().launched &&
        (active === document.body || active?.id === 'fullscreenToggle') && !(ios && touch?.hasDirectPointers())
      ) refocus();
    }
  };
  document.addEventListener('fullscreenchange', fullscreen);
  document.addEventListener('webkitfullscreenchange', fullscreen);
  function sync() {
    const next = runtime.getMidiEventContext(),
      snapshot = runtime.getSnapshot();
    player.toggleAttribute('data-native-touch', nativeTouch());
    if (next?.document !== currentNative?.document || next?.epoch !== currentNative?.epoch || nativeTouch() !== nativeBound) {
      nativeBound = nativeTouch();
      zoom?.uninstallInputBridge();
      currentNative = next;
      if (next && !nativeTouch()) zoom?.bindInputWindow(next.target as Window);
    }
    if (snapshot.phase === 'launching' && !snapshot.roomInputPending && snapshot.epoch !== requestedEpoch) {
      requestedEpoch = snapshot.epoch;
      keyboard.startFocusRelay();
    }
    if (snapshot.launched && !snapshot.roomInputPending && snapshot.epoch !== startedEpoch) {
      startedEpoch = snapshot.epoch;
      if (session.getActiveSettings()?.gameId === 'th03') touch?.resetTh03Fire();
      zoom?.applyTransform(1, 0, 0);
      touch?.syncControls();
      keyboard.startFocusRelay();
      fullscreen();
    }
    if (!snapshot.launched || snapshot.roomInputPending) startedEpoch = null;
    if (!snapshot.ready) requestedEpoch = null;
    zoom?.refreshUi();
  }
  const unsubscribe = runtime.subscribe(sync),
    unsubscribeEvents = touch && runtime.subscribeEvents((message) => {
      if (message.event === 'first-frame' && runtime.getSnapshot().launched && !runtime.getSnapshot().roomInputPending) touch?.syncControls();
    });
  const unsubscribeLayout = safe && session.touchLayout.subscribe(applyLayout);
  if (safe) window.addEventListener('room-touch-surface-change', applyLayout);
  const reset = (event: Event) => {
    if (!runtime.getSnapshot().launched) return;
    event.preventDefault();
    event.stopPropagation();
    zoom?.reset();
    refocus();
  };
  const layoutUpdates = safe && bindPlayerLayoutUpdates({ window, safeZone: safe, applyLayout });
  toggle?.addEventListener('click', reset);
  sync();
  fullscreen();
  applyLayout();
  return {
    touch,
    keyboard,
    zoom,
    relayoutAfterOrientation: layoutUpdates?.relayoutAfterOrientation,
    dispose() {
      player.removeAttribute('data-native-touch');
      layoutUpdates?.dispose();
      document.removeEventListener('fullscreenchange', fullscreen);
      document.removeEventListener('webkitfullscreenchange', fullscreen);
      nativeKeyboard?.unlock?.();
      unsubscribe();
      unsubscribeEvents?.();
      unsubscribeLayout?.();
      window.removeEventListener('room-touch-surface-change', applyLayout);
      gamepad.dispose();
      keyboard.dispose();
      touch?.dispose();
      zoom?.uninstallInputBridge();
      zoom?.cancelGesture();
      if (zoom) viewport.style.removeProperty('transform');
      toggle?.removeEventListener('click', reset);
    },
  };
}
