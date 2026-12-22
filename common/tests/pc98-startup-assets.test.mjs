import {test} from 'node:test';
import assert from 'node:assert/strict';
import {REQUIRED, encodeContent, decodeContent} from '../../ports/th04/web/data.mjs';

// A PF directory with a single one-byte member. No retail assets are needed.
function archive(marker) {
    const bytes = new Uint8Array(49);
    bytes[0] = 32;
    const entry = bytes.subarray(16, 48);
    entry[0] = 1;
    entry.set(new TextEncoder().encode(marker), 3);
    entry[16] = 1;
    entry[20] = 48;
    let key = 0;
    for (const [index, value] of entry.entries()) {
        entry[index] = value ^ key;
        key = (key - value) & 255;
    }
    return bytes;
}

test('th04 requires distinct gameplay and ending archives', async () => {
    const game = [REQUIRED[0], archive('ST00.BB')];
    await assert.rejects(encodeContent([game]), /Missing TH04 content/);
    await assert.rejects(encodeContent([game, game]), /Duplicate asset/);
    await assert.rejects(encodeContent([game, [REQUIRED[1], game[1]]]), /格式不正确/);
});

test('th04 native import verifies both archives and isolates loaded bytes', async () => {
    const files = new Map([[REQUIRED[0], archive('ST00.BB')], [REQUIRED[1], archive('_ED000.TXT')]]);
    const data = await encodeContent(files);
    const loaded = await decodeContent(data);
    assert.deepEqual(loaded, files);
    loaded.get(REQUIRED[0]).fill(0);
    assert.deepEqual(await decodeContent(data), files);
    await assert.rejects(decodeContent(data.slice(0, -1)));
    for (const offset of [data.length - 50, data.length - 1]) {
        const corrupt = data.slice();
        corrupt[offset] ^= 1;
        await assert.rejects(decodeContent(corrupt), /Invalid TH04 content/);
    }
});
