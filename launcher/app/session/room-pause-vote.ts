import {useLayoutEffect, useRef, useState} from 'react';
import type {RuntimeService} from '../services/runtime';

const escape = {code: 'Escape', key: 'Escape', keyCode: 27, inputSource: 'virtual', launcherOwnsFocus: false} as const;
export const roomPauseShortcut = 'eagler-room-pause-shortcut';

type PauseVoteOptions = {
  runtime: RuntimeService | null;
  epoch: number | null | undefined;
  enabled: boolean;
  canVote: boolean;
  serial: number;
  requestVote(): void;
};

export function useRoomPauseVote(options: PauseVoteOptions) {
  const latest = useRef(options);
  latest.current = options;
  const paused = useRef<{epoch: PauseVoteOptions['epoch']; serial: number} | null>(null);
  const suppressed = useRef(new Set<string>());
  const [visible, setVisible] = useState(false);

  function matches() {
    const {enabled, epoch, serial} = latest.current;
    return enabled && paused.current !== null && paused.current.epoch === epoch && paused.current.serial === serial;
  }

  function open() {
    const {epoch, serial} = latest.current;
    paused.current = {epoch, serial};
    setVisible(true);
    sendEscape();
  }

  function sendEscape() {
    const {runtime, epoch} = latest.current;
    if (runtime?.postInput('keyboard', {...escape, down: true})) {
      window.setTimeout(() => {
        if (runtime.getSnapshot().epoch === epoch) runtime.postInput('keyboard', {...escape, down: false});
      }, 80);
    }
  }

  function resume() {
    if (!matches()) return;
    paused.current = null;
    setVisible(false);
    sendEscape();
    document.getElementById('gameFrame')?.focus({preventScroll: true});
  }

  const {runtime, epoch, enabled} = options;
  useLayoutEffect(() => {
    if (!enabled || !runtime) return;
    function stop(event: Event) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }

    function handleKey(raw: Event) {
      const {detail} = raw as CustomEvent<{event: KeyboardEvent; down: boolean}>;
      const event = detail.event;
      const code = event.code || event.key;
      if (!detail.down) {
        if (suppressed.current.delete(code)) raw.preventDefault();
        return;
      }
      if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
      if (code !== 'Escape' && code !== 'KeyR' && code !== 'r') return;
      if (matches()) {
        suppressed.current.add(code);
        raw.preventDefault();
        if (event.repeat) return;
        if (code === 'Escape') resume();
        else if (latest.current.canVote) latest.current.requestVote();
        return;
      }
      if (code !== 'Escape' || event.repeat || !latest.current.canVote) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('input,textarea,select,button,[contenteditable],[role="dialog"],[role="menu"]')) return;
      raw.preventDefault();
      suppressed.current.add(code);
      open();
    }

    function handleTouch(event: Event) {
      const button = (event.target as HTMLElement | null)?.closest?.('#touchEscape');
      if (!button || !latest.current.canVote) return;
      stop(event);
      if (matches()) {
        resume();
      } else open();
    }

    window.addEventListener(roomPauseShortcut, handleKey);
    window.addEventListener('pointerdown', handleTouch, true);
    const cleanSuppressed = suppressed.current;
    return () => {
      window.removeEventListener(roomPauseShortcut, handleKey);
      window.removeEventListener('pointerdown', handleTouch, true);
      cleanSuppressed.clear();
    };
  }, [runtime, epoch, enabled]);

  return {open: visible && matches(), resume};
}
