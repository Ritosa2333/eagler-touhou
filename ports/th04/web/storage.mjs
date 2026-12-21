// Keep native game progress separate from the replaceable original assets.
export const SAVE_ROOT = '/savesth04';

export function userPath(value) {
    if (typeof value !== 'string' || value.length > 240) throw Error('Invalid user path');
    const path = value.startsWith(SAVE_ROOT + '/') ? value.slice(SAVE_ROOT.length + 1) : value;
    if (!/^(?:APS\.csv|th04_game\.cfg|th04_score\.dat|thprac-th04\.ini|practice-progress\.dat|replay\/(?:[^/\\:]+\/)?[^/\\:]+\.rpy)$/i.test(path) || path.split('/').some(part=>part==='.'||part==='..'))
        throw Error('Invalid TH04 user path');
    return path;
}

export function validateUserFile(path, bytes) {
    path = userPath(path);
    if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > 32 * 1024 * 1024)
        throw Error('Invalid user file bytes');
    if (/\.rpy$/i.test(path) && (bytes.length < 340 || String.fromCharCode(...bytes.subarray(0, 4)) !== 'RPY '))
        throw Error('Invalid TH04 replay');
    if (path === 'th04_game.cfg' && (bytes.length < 52 || bytes.length > 4096))
        throw Error('Invalid TH04 configuration');
    if (path === 'th04_score.dat' && ![1500, 1518].includes(bytes.length))
        throw Error('Invalid TH04 score file');
    if (path === 'thprac-th04.ini' && (bytes.length > 65536 || bytes.includes(0)))
        throw Error('Invalid practice configuration');
    return bytes;
}

// Room instances have a transient filesystem. Read just the solo config,
// without mounting the solo save directory or synchronizing room writes.
export function roomDisplayConfig({IDBFS}) {
    return new Promise((resolve,reject)=>{
        IDBFS.getDB(SAVE_ROOT,(error,db)=>{
            if(error)return reject(error);
            const table=IDBFS.DB_STORE_NAME;
            const request=db.transaction(table,'readonly').objectStore(table).get(SAVE_ROOT+'/th04_game.cfg');
            request.onerror=()=>reject(request.error);
            request.onsuccess=()=>resolve(request.result?.contents);
        });
    });
}

export function createStore(module, players=1, validateReplay) {
    const fs = module.FS;
    function physical(path) {
        if(players===1)return SAVE_ROOT+'/'+userPath(path);
        if(!/^replay\/(?:[^/\\:]+\/)?th04mp_(?:\d{2}|ud[a-z0-9]{4})\.rpy$/i.test(path)||path.split('/').some(part=>part==='.'||part==='..'))throw Error('TH04 录像路径无效');
        return '/savesth04mp/'+path;
    }
    let pending = Promise.resolve();
    function sync(populate) {
        const task = pending.then(() => new Promise((resolve, reject) => {
            fs.syncfs(populate, error => error ? reject(error) : resolve());
        }));
        pending = task.catch(() => {});
        return task;
    }
    return {
        async initialize() {
            const mount = players>1 ? '/savesth04mp' : SAVE_ROOT;
            fs.mkdirTree(mount);
            fs.mount(module.IDBFS, {autoPersist:true}, mount);
            if (mount !== SAVE_ROOT) fs.symlink(mount,SAVE_ROOT);
            await sync(true);
            fs.mkdirTree(SAVE_ROOT + '/replay');
        },
        sync: () => sync(false),
        read(path) { return fs.readFile(physical(path)); },
        write(path, bytes) {
            const full = physical(path);
            if(players===1)validateUserFile(path,bytes);
            else validateReplay(bytes);
            fs.mkdirTree(full.slice(0, full.lastIndexOf('/')));
            fs.writeFile(full, bytes);
        },
        remove(path) { fs.unlink(physical(path)); },
        list() {
            const result = [];
            function walk(prefix, depth) {
                for (const name of fs.readdir(SAVE_ROOT + prefix)) {
                    if (name === '.' || name === '..') continue;
                    const path = prefix + '/' + name;
                    const stat = fs.lstat(SAVE_ROOT + path);
                    if (fs.isDir(stat.mode) && depth < 2) walk(path, depth + 1);
                    else if (fs.isFile(stat.mode)) {
                        // Ignore transient .tmp files from the native atomic writer.
                        try { physical(path.slice(1)); } catch { continue; }
                        result.push({path: path.slice(1), size: stat.size, modifiedAt: stat.mtime.getTime()});
                    }
                }
            }
            walk('', 0);
            return result;
        },
    };
}
