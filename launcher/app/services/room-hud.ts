import type {MultiplayerQuickChatModel} from '../../src/launcher/multiplayer-quick-chat-model.mts';

/** Optional same-origin game renderer. Only the launcher owns chat permissions and delivery. */
export interface RoomHud {
  open(send: (round: number, action: number, text: string) => void): boolean;
  update(view: {round: number; canSend: boolean; slots: readonly string[];
    messages: {sender: string; text: string; remainingMs?: number}[]}): void;
  close(): void;
}

export function bindRoomHud(chat: MultiplayerQuickChatModel, current: () => RoomHud | null) {
  let active: {hud: RoomHud; room: string; serial: number} | null = null;

  function detach() {
    const previous = active;
    active = null;
    previous?.hud.close();
  }
  function publish() {
    const state = chat.getSnapshot(), context = state.context;
    if (!active || !context?.runtimeHud || active.room !== context.room ||
        active.serial !== context.serial || active.hud !== current()) return;
    const messages = state.entries.filter(entry => !entry.delivery && !entry.rating && !state.muted.includes(entry.clientId))
      .map(entry => ({
        sender: entry.name || (entry.spectator ? '观战' : 'P' + (entry.seat + 1)),
        text: context.language === 'en' ? entry.phrase.en : entry.phrase.zh,
        ...(entry.expiredInGame && {remainingMs: 0}),
      }));
    active.hud.update({round: context.serial, canSend: state.registered, slots: state.slots, messages});
  }
  const unsubscribe = chat.subscribe(publish);
  return {
    attach(room: string, serial: number) {
      const hud = room && serial > 0 ? current() : null;
      if (active && active.hud === hud && active.room === room && active.serial === serial) return true;
      detach();
      if (!hud) return false;
      const binding = {hud, room, serial};
      if (!hud.open((round, action, text) => {
        const context = chat.getSnapshot().context;
        if (active !== binding || !context?.runtimeHud || room !== context.room ||
            round !== serial || round !== context.serial || hud !== current() || typeof text !== 'string') return;
        if (action === 0) chat.sendPhrase(text);
        else if (action === 1) chat.sendText(text);
      })) return false;
      active = binding;
      // Replacing the game document can leave the room snapshot unchanged.
      publish();
      return true;
    },
    dispose() {unsubscribe(); detach();},
  };
}
