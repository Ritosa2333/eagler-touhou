// These SDL renderers need a new instance after a lost WebGL context. A browser
// restore event alone does not recreate their programs, textures or framebuffers.
export function bindWebGLPresentation(canvas, message, onLoss) {
  let lost = false, context;
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    if (lost) return;
    lost = true;
    onLoss(message);
  });
  function current() {
    if (lost) return false;
    // Check synchronously too, before the queued loss event. Older modules
    // have no presented argument or may report a successful SDL swap here.
    context ??= canvas.getContext('webgl2');
    return !context?.isContextLost();
  }
  return {
    get lost() { return lost; },
    confirmed(presented = true) { return Boolean(presented) && current(); },
    requireCurrent() { if (!current()) throw Error(message); },
  };
}
