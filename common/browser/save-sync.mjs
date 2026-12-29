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

// A second room must never have an IDBFS mount. Even a later FS.syncfs()
// from another subsystem would reconcile its old snapshot over the owner.
export async function loadTemporarySave({filesystem,idbfs,namespace,indexedDB}){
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
   tx.objectStore(store).openCursor().onsuccess=event=>{
    const cursor=event.target.result;
    if(!cursor)return;
    try{
     const {key,value}=cursor;
     // No links, absolute aliases, dot components or paths outside this mount.
     if(typeof key==='string'&&key.startsWith(namespace+'/')&&
        !key.slice(namespace.length+1).split('/').some(part=>!part||part==='.'||part==='..'||/[\\\0]/.test(part))&&
        filesystem.isFile(value.mode)){
      filesystem.mkdirTree(key.slice(0,key.lastIndexOf('/')));
      filesystem.writeFile(key,value.contents,{canOwn:true});
     }
     cursor.continue();
    }catch(error){reject(error);tx.abort();}
   };
  });
 }catch(error){
  throw Error('读取临时存档失败：'+(error?.message??error),{cause:error});
 }finally{db?.close();}
}
