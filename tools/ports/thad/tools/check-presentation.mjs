/** Compare the original game framebuffer with the displayed pixels from the very same frame. */
import assert from 'node:assert/strict';

async function inspectBlit(frame, outputWidth, outputHeight) {
  await frame.waitForFunction(([width, height]) => {
    const canvas = document.querySelector('#canvas');
    return canvas.width === width && canvas.height === height;
  }, [outputWidth, outputHeight], {timeout: 10_000});
  return frame.evaluate(() => {
    const canvas = document.querySelector('#canvas');
    const gl = canvas.getContext('webgl2');
    const blit = gl.blitFramebuffer;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        delete gl.blitFramebuffer;
        reject(Error('No presentation from the game framebuffer'));
      }, 7000);
      gl.blitFramebuffer = function (...args) {
        blit.apply(this, args);
        const [sx, sy, sw, sh, dx, dy, dw, dh, , filter] = args;
        const source = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
        if (!source || gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) ||
            sx || sy || dx || dy || dw !== gl.drawingBufferWidth || dh !== gl.drawingBufferHeight) return;
        clearTimeout(timer);
        delete gl.blitFramebuffer;
        let compared = 0, different = 0;
        if (dw >= sw && dh >= sh) {
          const original = new Uint8Array(sw * sh * 4);
          const display = new Uint8Array(dw * dh * 4);
          gl.readPixels(0, 0, sw, sh, gl.RGBA, gl.UNSIGNED_BYTE, original);
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
          try {
            gl.readPixels(0, 0, dw, dh, gl.RGBA, gl.UNSIGNED_BYTE, display);
          } finally {
            gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source);
          }
          for (let y = 0; y < dh; y++) {
            const v = (y + 0.5) * sh / dh;
            if (Number.isInteger(v)) continue; // An exact half-texel tie can select either adjacent pixel.
            for (let x = 0; x < dw; x++) {
              const u = (x + 0.5) * sw / dw;
              if (Number.isInteger(u)) continue;
              const a = (Math.floor(v) * sw + Math.floor(u)) * 4, b = (y * dw + x) * 4;
              compared++;
              if (original[a] !== display[b] || original[a + 1] !== display[b + 1] ||
                  original[a + 2] !== display[b + 2]) different++;
            }
          }
        }
        const rect = canvas.getBoundingClientRect();
        resolve({source: [sw, sh], display: [dw, dh], viewport: [innerWidth, innerHeight],
          rect: [rect.left, rect.top, rect.width, rect.height], filter: filter === gl.NEAREST ? 'nearest' : 'linear',
          compared, different});
      };
    });
  });
}

async function setPlayerFullscreen(page, enabled) {
  if (await page.evaluate(() => document.fullscreenElement?.id === 'player') === enabled) return;
  await page.locator('#fullscreenToggle').click();
  await page.waitForFunction(enabled => (document.fullscreenElement?.id === 'player') === enabled, enabled);
}

export async function checkPresentation(page, frame, inLauncher) {
  const previous = page.viewportSize();
  const initiallyFullscreen = inLauncher && await page.evaluate(() => document.fullscreenElement?.id === 'player');
  const results = [];
  try {
    for (const [width, height, outputWidth, outputHeight] of [
      [960, 720, 960, 720], [1280, 960, 1280, 960],
      [1920, 1080, 1440, 1080], [2560, 1920, 2560, 1920],
    ]) {
      const fullscreen = inLauncher && width >= 1920;
      if (inLauncher) await setPlayerFullscreen(page, fullscreen);
      await page.setViewportSize({width, height});
      await frame.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height], {timeout: 8000})
        .catch(async () => { throw Error('Expected ' + width + 'x' + height + ', got ' +
          await frame.evaluate(() => [innerWidth, innerHeight].join('x')) + ', fullscreen=' + fullscreen); });
      if (inLauncher) {
        assert.deepEqual(await page.locator('#gameFrame').boundingBox(), {x: 0, y: 0, width, height});
      }
      const result = await inspectBlit(frame, outputWidth, outputHeight);
      results.push({...result, fullscreen});
      assert.deepEqual(result.source, [1280, 960], 'Native game framebuffer size');
      assert.deepEqual(result.rect, [(width - outputWidth) / 2, (height - outputHeight) / 2, outputWidth, outputHeight]);
      if (outputWidth >= 1280) {
        assert.equal(result.filter, 'nearest', JSON.stringify(result));
        assert.ok(result.compared > 100_000 && result.different === 0, JSON.stringify(result));
      } else assert.equal(result.filter, 'linear');
    }
  } finally {
    await page.setViewportSize(previous);
    if (inLauncher) await setPlayerFullscreen(page, initiallyFullscreen);
  }
  return results;
}
