// IDBFS keeps cached database handles even after a browser closes them.
// Recover the handle, never the database contents or the in-memory filesystem.
export function createSaveSync(getModule){
 let pending=Promise.resolve();
 const attempt=(module,populate)=>new Promise((resolve,reject)=>
  module.FS.syncfs(populate,error=>error?reject(error):resolve()));
 return populate=>{
  const current=pending.then(async()=>{
   const module=getModule();
   try{await attempt(module,populate);}
   catch(error){
    if(error?.name!=='InvalidStateError')throw error;
    const idbfs=module.IDBFS;
    let reopened=false;
    for(const [name,database] of Object.entries(idbfs?.dbs??{})){
     try{database.transaction([idbfs.DB_STORE_NAME],'readonly');}
     catch(probeError){
      if(probeError?.name!=='InvalidStateError')continue;
      if(idbfs.dbs[name]!==database)continue;
      delete idbfs.dbs[name];
      database.close();
      reopened=true;
     }
    }
    if(!reopened)throw error;
    // Keep the original direction: a flush must never reload over unsaved data.
    await attempt(module,populate);
   }
  });
  pending=current.catch(()=>{});
  return current;
 };
}

export const saveMigrationStore='migration';

/** @param {string} namespace @param {boolean} multiplayer */
export function saveWriterKey(namespace,multiplayer){
 return (multiplayer?'eagler:multiplayer-save:':'eagler:solo-save:')+namespace;
}

// When an upgrade is blocked, even an ordinary open from a third tab can
// queue behind it without receiving any event. A live holder may report
// contention early. A message can never grant access to a database.
function contentionChannel(key) {
  try {return new window.BroadcastChannel(key + ':contention');}
  catch {return null;}
}

/** @param {IDBDatabase} db */
export function watchWriterConnection(db) {
  const owner = new AbortController();
  let channel;
  db.onclose = () => owner.abort();
  db.onversionchange = () => {
    if (channel || owner.signal.aborted) return;
    channel = contentionChannel(db.name);
    if (channel) channel.onmessage = event => {
      if (!owner.signal.aborted && event.data === 'query') channel.postMessage('busy');
    };
  };
  owner.signal.addEventListener('abort', () => {
    channel?.close();
    db.close();
  }, {once:true});
  return owner;
}

// A frozen tab can miss any localStorage heartbeat and later flush stale
// files. An open connection excludes version upgrades until its owner leaves.
// This upgrade is confined to the coordination database, never IDBFS.
/**
 * @param {IDBFactory} factory
 * @param {string} key
 * @param {boolean} trackMigration
 * @returns {Promise<IDBDatabase | null>}
 */
export function claimWriterConnection(factory, key, trackMigration) {
  return new Promise(resolve => {
    let settled = false;
    let channel;
    const finish = (db) => {
      if (settled) {db?.close(); return;}
      settled = true;
      clearTimeout(timeout);
      clearTimeout(probe);
      channel?.close();
      resolve(db);
    };
    // A cold first open can take seconds even with no other tab. A known
    // conflict still returns onblocked immediately. Bound the whole attempt
    // if a frozen holder never receives versionchange or releases its queue.
    const timeout = setTimeout(() => finish(null), 5000);
    const probe = setTimeout(() => {
      channel = contentionChannel(key);
      if (!channel) return;
      channel.onmessage = event => {if (event.data === 'busy') finish(null);};
      channel.postMessage('query');
    }, 250);
    function open(version) {
      let request;
      try {request = factory.open(key, version);}
      catch {finish(null); return;}
      let upgraded = false;
      request.onerror = event => {event.preventDefault(); finish(null);};
      request.onblocked = () => finish(null);
      request.onupgradeneeded = () => {
        if (settled) {request.transaction?.abort(); return;}
        if (trackMigration && !request.result.objectStoreNames.contains(saveMigrationStore))
          request.result.createObjectStore(saveMigrationStore);
        upgraded = true;
      };
      request.onsuccess = () => {
        const db = request.result;
        if (upgraded) {finish(db); return;}
        db.close();
        if (settled) return;
        // An existing database needs one upgrade. A peer that got the same
        // version first is the only writer, even if our open also succeeded.
        if (version === undefined) open(db.version + 1);
        else finish(null);
      };
    }
    open();
  });
}

// The browser may forcibly close a coordination database (for example when
// clearing site data). Bind the mount once: a stale document must never borrow
// a later game's permission, even during pagehide or a direct FS.syncfs call.
function roomWriterSignal(host,game,epoch){
 // A legacy caller checked only when starting a sync. Let the parent
 // distinguish that case before the player enters a room.
 return host.__eaglerRoomSaveSignalV1?.(game,epoch,'reconcile');
}
export function roomSaveBackend(idbfs,host,game,epoch){
 if(typeof host.__eaglerRoomSaveSignalV1!=='function')return idbfs;
 return guardedBackend(idbfs,roomWriterSignal(host,game,epoch));
}

// Older launchers expose a room-only callback even for a solo document.
// An explicitly refused claim must not fall back to that callback or IDBFS.
export function soloSaveBackend(idbfs,host,game,epoch){
 if(typeof host.__eaglerSoloSaveSignalV1!=='function')return idbfs;
 return guardedBackend(idbfs,host.__eaglerSoloSaveSignalV1(game,epoch));
}

function guardedBackend(idbfs,signal){
 const lost=()=>new DOMException('Save writer was released','AbortError');
 if(!signal||signal.aborted)throw lost();
 return Object.assign(Object.create(idbfs),{
  syncfs(mount,populate,done){
   if(signal.aborted)return done(lost());
   // IDBFS.syncfs scans keys asynchronously, then reconcile opens a
   // readwrite transaction synchronously. Check ownership at that boundary
   // without changing the SDK object used by other mounts.
   return idbfs.getLocalSet(mount,(error,local)=>{
    if(error)return done(error);
    idbfs.getRemoteSet(mount,(error,remote)=>{
     if(signal.aborted)return done(lost());
     if(error)return done(error);
     idbfs.reconcile(populate?remote:local,populate?local:remote,done);
    });
   });
  },
 });
}

// Launchers that only coordinated TH08–10 also exposed both callbacks,
// returning null for every other game. Let this document own the same
// coordination connection, never an unguarded mount. The iframe's own
// factory ties the lifetime to this document, even if its parent stays open.
async function legacyWriterSignal(namespace,multiplayer){
 const key=saveWriterKey(namespace,multiplayer);
 const db=await claimWriterConnection(indexedDB,key,false);
 if(!db)throw Error('存档正在使用或无法锁定。请刷新启动页后重试。');
 return watchWriterConnection(db).signal;
}

// IDBFS names are case-sensitive. Fold only for a game's file policy: a
// listed name, including its optional replay folder, identifies one file.
export function checkedSavePath(value,prefix,allowed,message='存档路径无效'){
 const name=String(value).replaceAll('\\','/').replace(prefix,'');
 if(!allowed.test(name.toLowerCase()))throw Error(message);
 return name;
}

// Keep one storage policy for this document, including background saves
// and a return to the room preview before another run.
export function createSaveMount(getModule,{query,game,epoch,host}){
 const temporary=query.has('temporarySave');
 const managed=query.has('saveOwner');
 const sync=temporary?async()=>{}:createSaveSync(getModule);
 return {
  temporary,sync,
  status:temporary?{temporarySave:true,temporarySaveVersion:1}:{},
  checkCommand(command){
   if(temporary&&(command==='write'||command==='remove'))
    throw Error('临时存档不能导入或删除文件。请在主页面管理存档。');
  },
  async mount(namespace,multiplayer=false){
   if(temporary&&(managed||query.getAll('temporarySave').length!==1||query.get('temporarySave')!=='1'))
    throw Error('无效的临时存档参数。');
   if(managed&&(query.getAll('saveOwner').length!==1||query.get('saveOwner')!=='1'))
    throw Error('无效的存档参数。');
   const {FS,IDBFS}=getModule();
   FS.mkdirTree(namespace);
   if(temporary){
    await loadTemporarySave({filesystem:FS,idbfs:IDBFS,namespace,indexedDB,multiplayer});
    return;
   }
   let signal=multiplayer?roomWriterSignal(host,game,epoch):host.__eaglerSoloSaveSignalV1?.(game,epoch);
   // A managed document may never replace a lost grant, including during
   // a delayed mount after a newer runtime took over the iframe.
   if(!managed&&!signal)signal=await legacyWriterSignal(namespace,multiplayer);
   FS.mount(guardedBackend(IDBFS,signal),{},namespace);
   await sync(true);
  },
 };
}

// A temporary document must never have an IDBFS mount. Even a later FS.syncfs()
// from another subsystem would reconcile its old snapshot over the owner.
export async function loadTemporarySave({filesystem,idbfs,namespace,indexedDB,multiplayer=true,include=()=>true}){
 const allowed=multiplayer
  ? ['/savesth08-multiplayer','/savesth09mp','/savesth10-multiplayer','/savesth11mp','/savesth15mp','/savesth17mp']
  : ['/savesth11','/savesth15','/savesth17','/savesth20'];
 if(!allowed.includes(namespace))throw Error('Invalid temporary save namespace');
 let db;
 try{
  db=await new Promise((resolve,reject)=>{
   // Do not request IDBFS's version or create a database on an empty profile.
   const request=indexedDB.open(namespace);
   let missing=false;
   request.onupgradeneeded=()=>{
    missing=true;
    request.transaction.abort();
   };
   request.onerror=event=>{
    event.preventDefault();
    if(missing&&request.error?.name==='AbortError')resolve(null);
    else reject(request.error);
   };
   request.onsuccess=()=>resolve(request.result);
  });
  if(!db)return;
  await new Promise((resolve,reject)=>{
   const store=idbfs.DB_STORE_NAME;
   const tx=db.transaction(store,'readonly');
   tx.oncomplete=()=>resolve();
   tx.onabort=()=>reject(tx.error);
   const files=tx.objectStore(store),keys=[];
   // Finish the key scan before issuing reads. Interleaving gets would reset
   // cursor prefetch, and a value cursor would decode even excluded saves.
   files.openKeyCursor().onsuccess=event=>{
    const cursor=event.target.result;
    try{
     if(cursor){
      const {key}=cursor;
      if(typeof key==='string'&&key.startsWith(namespace+'/')){
       const path=key.slice(namespace.length+1);
       if(!path.split('/').some(part=>!part||part==='.'||part==='..'||/[\\\0]/.test(part))&&include(path))
        keys.push(key);
      }
      cursor.continue();
      return;
     }
     // Queue every selected file while the same readonly transaction is live.
     for(const key of keys)files.get(key).onsuccess=read=>{
      try{
       const value=read.target.result;
       if(!filesystem.isFile(value.mode))return;
       filesystem.mkdirTree(key.slice(0,key.lastIndexOf('/')));
       filesystem.writeFile(key,value.contents,{canOwn:true});
      }catch(error){reject(error);tx.abort();}
     };
    }catch(error){reject(error);tx.abort();}
   };
  });
 }catch(error){
  throw Error('读取临时存档失败：'+(error?.message??error),{cause:error});
 }finally{db?.close();}
}
