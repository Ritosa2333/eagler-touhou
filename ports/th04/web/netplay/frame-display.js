// The worker can release its sequence number immediately after presentation.
// A 2D canvas retains just the last delivered bitmap for a surface restore.
// The bitmap renderer takes ownership of the pixels on transfer instead.
export function createFrameDisplay(canvas) {
  let renderer, retained;
  try { renderer = canvas.getContext('bitmaprenderer', {alpha:false}); } catch {}
  const context = renderer || canvas.getContext('2d', {alpha:false});
  if (!context) throw Error('浏览器无法创建游戏画面');

  function clear() {
    retained?.close();
    retained = undefined;
  }
  function restore() {
    context.imageSmoothingEnabled = false;
    if (retained) context.drawImage(retained, 0, 0, 640, 400);
  }
  if (!renderer) {
    context.imageSmoothingEnabled = false;
    canvas.addEventListener('contextrestored', restore);
  }

  return {
    renderer: renderer ? 'bitmaprenderer' : '2d',
    draw(bitmap) {
      if (renderer) return renderer.transferFromImageBitmap(bitmap);
      context.drawImage(bitmap, 0, 0, 640, 400);
      clear();
      retained = bitmap;
    },
    release(bitmap) {
      if (bitmap !== retained) bitmap.close();
    },
    clear,
    stop() {
      canvas.removeEventListener('contextrestored', restore);
      clear();
    },
  };
}
