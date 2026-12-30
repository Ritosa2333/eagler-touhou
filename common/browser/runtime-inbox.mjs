// Firefox and WebKit can return just the frames in Error.stack. Preserve
// the explanation sent to the player as well as the diagnostic trace.
export function runtimeErrorText(reason) {
  const message = String(reason?.message || reason);
  const stack = reason?.stack;
  if (typeof stack !== 'string' || !stack) return message;
  return stack.includes(message) ? stack : message + '\n' + stack;
}

// Live input stays synchronous. Queue background saves with the file and lifecycle commands.
export function installRuntimeInbox(target, host, {
  protocol, game, epoch, origin, initialized, command, error, immediateTouch = false, capture,
}) {
  let pending = Promise.resolve();
  function enqueue(task) {
    pending = pending.then(task).catch(error);
  }

  async function dispatch(message, context) {
    const {request} = message;
    try {
      const result = await command(message, context);
      if (typeof request === 'string') {
        host.postMessage({protocol, game, epoch, request, ok: true, ...result}, origin);
      }
    } catch (reason) {
      if (typeof request === 'string') {
        host.postMessage({protocol, game, epoch, request, ok: false, error: String(reason), errno: reason?.errno}, origin);
      } else error(reason);
    }
  }

  if (Number.isSafeInteger(epoch) && epoch > 0) {
    target.addEventListener('message', event => {
      const message = event.data;
      if (event.source !== host || event.origin !== origin || message?.protocol !== protocol ||
          message.game !== game || message.epoch !== epoch || typeof message.command !== 'string') return;
      const name = message.command;
      if (name === 'keyboard' || name === 'keyboard-clear' ||
          (immediateTouch && (name === 'direct-touch' || name === 'touch-controls' || name === 'touch-cancel'))) {
        void dispatch(message);
        return;
      }
      const context = capture?.();
      enqueue(async () => {
        if (await initialized() !== false) await dispatch(message, context);
      });
    });
  }
  return enqueue;
}
