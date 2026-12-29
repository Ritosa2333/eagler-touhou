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

// The browser may forcibly close a coordination database (for example when
// clearing site data). Bind the mount once: a stale document must never borrow
// a later game's permission, even during pagehide or a direct FS.syncfs call.
export function roomSaveBackend(idbfs,host,game,epoch){
 if(typeof host.__eaglerRoomSaveSignalV1!=='function')return idbfs;
 // A legacy caller checked only when starting a sync. Let the parent
 // distinguish that case before the player enters a room.
 return guardedBackend(idbfs,host.__eaglerRoomSaveSignalV1(game,epoch,'reconcile'));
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

// A second room must never have an IDBFS mount. Even a later FS.syncfs()
// from another subsystem would reconcile its old snapshot over the owner.
export async function loadTemporarySave({filesystem,idbfs,namespace,indexedDB,include=()=>true}){
 if(!['/savesth08-multiplayer','/savesth09mp','/savesth10-multiplayer'].includes(namespace))
  throw Error('Invalid multiplayer save namespace');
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
