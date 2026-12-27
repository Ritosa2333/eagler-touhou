import {REQUIRED, OPTIONAL, ASSET_NAMES, MAX_ASSET_BYTES, assetPath, checkAsset} from './th04-content.mjs';
export {REQUIRED, OPTIONAL, decodeContent} from './th04-content.mjs';

const cacheName = 'eagler-th04-assets-v1';

function cache(mode, run) {
    return new Promise((resolve, reject) => {
        const open = indexedDB.open(cacheName, 1);
        open.onupgradeneeded = () => open.result.createObjectStore('files');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            const db = open.result;
            try {
                const tx = db.transaction('files', mode);
                tx.onabort = () => reject(tx.error ?? Error('资源缓存失败'));
                const result = run(tx.objectStore('files'));
                tx.oncomplete = () => resolve(result);
            } catch (error) { reject(error); }
            finally { db.close(); }
        };
    });
}

export async function loadAssets() {
    const files = await cache('readonly', store => {
        const result = new Map();
        for (const name of ASSET_NAMES) {
            const req = store.get(name);
            req.onsuccess = () => { if (req.result) result.set(name, req.result); };
        }
        return result;
    });
    return files;
}

export async function importAssets(selection) {
    const pending = new Map();
    for (const file of selection) {
        if (!ASSET_NAMES.includes(file.name.normalize('NFC').toUpperCase())) continue;
        const name = assetPath(file.name);
        if (pending.has(name)) throw Error('重复选择：' + name);
        if (file.size > MAX_ASSET_BYTES) throw Error('资源过大：' + name);
        const bytes = new Uint8Array(await file.arrayBuffer());
        checkAsset(name, bytes);
        pending.set(name, bytes);
    }
    if (!pending.size) throw Error('请选择 TH04 的原版资源文件');
    await cache('readwrite', store => {
        for (const [name, bytes] of pending) store.put(bytes, name);
    });
    return loadAssets();
}

export const clearAssets = () => cache('readwrite', store => { store.clear(); });

export function installAssets(module, files, saveRoot) {
    for (const name of REQUIRED) if (!files.has(name)) throw Error('缺少 ' + name);
    const fs = module.FS;
    fs.mkdirTree('/data');
    for (const [name, bytes] of files) {
        const path = assetPath(name);
        checkAsset(path, bytes);
        fs.writeFile('/data/' + path, bytes);
    }
    if (saveRoot) {
        const saved = fs.readdir(saveRoot);
        for (const name of OPTIONAL) {
            if (files.has(name) || !saved.includes(name)) continue;
            const bytes = fs.readFile(saveRoot + '/' + name);
            try { checkAsset(name, bytes); } catch { continue; }
            fs.writeFile('/data/' + name, bytes);
        }
    }
    fs.chdir('/data');
}
