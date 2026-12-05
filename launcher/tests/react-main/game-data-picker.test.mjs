import assert from 'node:assert/strict';
import {test} from 'vitest';
import {JSDOM} from 'jsdom';
import {createBrowserPorts, originalGameFileAccept} from '../../app/services/browser-ports.ts';

for (const [device, userAgent, maxTouchPoints, ios] of [
  ['iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5, true],
  ['desktop-mode iPad', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', 5, true],
  ['Mac', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', 0, false],
]) {
  test(`game data picker on ${device}: select DAT, ZIP and RAR together and cancel the next selection`, async () => {
    const {window} = new JSDOM('<input type="file" id="fileInput" accept=".rpy">');
    try {
      const {document, navigator} = window;
      Object.defineProperties(navigator, {userAgent: {value: userAgent}, maxTouchPoints: {value: maxTouchPoints}});
      const ports = createBrowserPorts({window, document, baseUrl: 'https://launcher.invalid/'});
      const input = document.querySelector('#fileInput');
      const files = ['th08.dat', 'game.zip', 'game.rar'].map(name => new window.File(['fixture'], name));
      let opened;
      input.addEventListener('click', () => {opened = {accept: input.getAttribute('accept'), multiple: input.multiple};});
      const selection = ports.gameDataPicker.pickFiles({accept: originalGameFileAccept});
      assert.equal(opened.multiple, true);
      if (ios) assert.equal(opened.accept, null);
      else for (const extension of ['.dat', '.zip', '.rar']) assert.ok(opened.accept.split(',').includes(extension));
      Object.defineProperty(input, 'files', {value: files});
      input.dispatchEvent(new window.Event('change'));
      assert.deepEqual(await selection, files);

      const canceled = ports.gameDataPicker.pickFiles({accept: originalGameFileAccept});
      input.dispatchEvent(new window.Event('cancel'));
      assert.deepEqual(await canceled, []);
      const single = ports.gameDataPicker.pickFile({accept: '.zip,.dat,application/zip'});
      assert.deepEqual(opened, {accept: ios ? null : '.zip,.dat,application/zip', multiple: false});
      input.dispatchEvent(new window.Event('cancel'));
      assert.equal(await single, null);

      const replay = ports.pickFile('.rpy');
      assert.deepEqual(opened, {accept: '.rpy', multiple: false});
      input.dispatchEvent(new window.Event('cancel'));
      await replay;
    } finally {
      window.close();
    }
  });
}
