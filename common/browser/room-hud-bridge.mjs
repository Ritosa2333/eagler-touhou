/** Carry room snapshots and user actions across the Wasm boundary. */
export function createRoomHudBridge({module, bottomInset, onReturn, clearKeys, heap = () => module.HEAPU8}) {
  let active = false, expanded = false, editor = null;
  const encode = new TextEncoder();
  const buffer = module._eagler_room_hud_buffer();

  // SDL's browser backend only receives keypress. IMEs and software keyboards
  // commit text through an editable element; ImGui still owns the draft.
  function beginEditing() {
    clearKeys();
    const input = document.createElement('input');
    editor = input;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.autocapitalize = 'off';
    input.maxLength = 500;
    input.setAttribute('aria-label', 'Chat');
    input.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:1px;opacity:0;pointer-events:none;font-size:16px';
    const commit = () => {
      if (editor !== input || !input.value) return;
      const bytes = encode.encode(input.value.slice(0, 500));
      const memory = heap();
      memory.set(bytes, buffer);
      memory[buffer + bytes.length] = 0;
      module._eagler_room_hud_text(buffer);
      input.value = '';
    };
    input.addEventListener('keydown', event => {
      if (event.isComposing || event.keyCode === 229) event.stopPropagation();
    });
    input.addEventListener('keypress', event => event.stopPropagation());
    input.addEventListener('input', event => { if (!event.isComposing) commit(); });
    input.addEventListener('compositionend', commit);
    document.body.append(input);
    input.focus({preventScroll:true});
  }

  function endEditing() {
    const input = editor;
    editor = null;
    if (!input) return;
    const restore = document.activeElement === input;
    input.remove();
    if (restore) module.canvas.focus({preventScroll:true});
  }

  return Object.freeze({
    open(onChat) {
      if (!module.FS.analyzePath('/unifont.otf').exists || typeof onChat !== 'function') return false;
      if (active) return false;
      module.sendRoomHudChat = onChat;
      module._eagler_room_hud_open(bottomInset);
      active = true;
      return true;
    },
    update({round, canSend, slots = [], messages}) {
      if (!active) return;
      module._eagler_room_hud_begin(round, Number(canSend));
      for (const [slot, id] of slots.entries()) {
        const bytes = encode.encode(id);
        if (bytes.length > 64) continue;
        heap().set(bytes, buffer);
        module._eagler_room_hud_favorite(slot, buffer, bytes.length);
      }
      for (const {sender, text, remainingMs} of messages.slice(-50)) {
        const name = encode.encode(sender), body = encode.encode(text);
        if (!name.length || name.length > 512 || !body.length || body.length > 2048) continue;
        const memory = heap();
        memory.set(name, buffer);
        memory.set(body, buffer + name.length);
        module._eagler_room_hud_message(buffer, name.length, buffer + name.length, body.length, remainingMs ?? -1);
      }
      module._eagler_room_hud_commit();
    },
    ownsKey(event) {
      // SDL receives DOM keyboard events in the bubble phase, after the game mapper.
      return active && (editor !== null || /^Alt(Left|Right)$/.test(event.code) ||
        expanded && /^(Digit[1-9]|ArrowLeft|ArrowRight|Escape)$/.test(event.code));
    },
    frame() {
      if (!active) return;
      const input = module._eagler_room_hud_input();
      if (input && !expanded) clearKeys();
      expanded = input !== 0;
      const typing = input === 2;
      if (typing && !editor) beginEditing();
      if (!typing && editor) endEditing();
      if (module._eagler_room_hud_return_requested()) queueMicrotask(onReturn);
    },
    close() {
      if (!active) return;
      module._eagler_room_hud_close();
      delete module.sendRoomHudChat;
      active = expanded = false;
      endEditing();
    },
  });
}
