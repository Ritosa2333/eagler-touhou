import {test} from 'node:test';
import assert from 'node:assert/strict';
import {REQUIRED, encodeContent, decodeContent} from '../formats/th04-content.mjs';
import {installAssets} from '../../ports/th04/web/data.mjs';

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

test('th04 imports valid legacy solo saves without changing the package or room files', () => {
    const assets = new Map([[REQUIRED[0], archive('ST00.BB')], [REQUIRED[1], archive('_ED000.TXT')]]);
    const root = '/savesth04';
    const score = new Uint8Array(1960), config = new Uint8Array([2,3,2,2,1,0,0,0,0,10]);
    const saved = new Map([['MIKO.CFG',config], ['GENSOU.SCR',score]]);
    const files = new Map();
    const FS = {mkdirTree(){}, chdir(){}, writeFile:(path,bytes)=>files.set(path,bytes),
        readdir:path=>{assert.equal(path,root);return [...saved.keys()];},
        readFile:path=>saved.get(path.slice(root.length+1))};
    installAssets({FS},assets,root);
    assert.deepEqual(files.get('/data/GENSOU.SCR'),score);
    assert.deepEqual(files.get('/data/MIKO.CFG'),config);
    assert.equal(assets.size,2);
    files.clear();
    installAssets({FS},assets);
    assert.equal(files.size,2);
    saved.set('MIKO.CFG',new Uint8Array(1));
    installAssets({FS},assets,root);
    assert.equal(files.has('/data/MIKO.CFG'),false);
    assert.deepEqual(files.get('/data/GENSOU.SCR'),score);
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
