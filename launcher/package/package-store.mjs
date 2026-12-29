import { validatePackageDescriptor } from "./package-descriptor.mjs";
import { packageInstallationKey, descriptorGameVersion } from "./game-version.mjs";
import { isGameId } from "../product-catalog.mjs";
import { sha256Hex } from "./package-integrity.mjs";

export const PACKAGE_STORE_DB = "eagler-touhou-package-store-v1";
export const PACKAGE_STORE_DB_VERSION = 3;
export const PACKAGE_OBJECTS = "objects";
export const PACKAGE_OBJECT_SHA256_INDEX = "sha256";
export const PACKAGE_GENERATIONS = "generations";
export const PACKAGE_INSTALLATIONS = "installations";
export const PACKAGE_LEASES = "leases";

const PENDING_STALE_MS = 2 * 60 * 1000;
const LEASE_STALE_MS = 7 * 24 * 60 * 60 * 1000;
// Chromium's structured clone caps one IndexedDB value at 127 MiB. Objects
// above this stay well clear of the ceiling and are persisted as Blobs.
const PACKAGE_OBJECT_ARRAYBUFFER_LIMIT = 96 * 1024 * 1024;

const GENERATION_ID = /^[a-z0-9][a-z0-9._:-]{0,127}$/i;

function assertExpectedGeneration(installation, expectedGenerationId) {
  if (expectedGenerationId !== undefined && (installation?.currentGeneration ?? null) !== expectedGenerationId) {
    throw new Error('Package changed before background update');
  }
}

function assertGame(game) {
  if (!isGameId(game)) throw new Error("invalid package game id");
}

function assertGenerationId(generationId) {
  if (typeof generationId !== "string" || !GENERATION_ID.test(generationId)) throw new Error("invalid package generation id");
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = event => resolve(event.target.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB request failed"));
  });
}

function hasStoredPackageBytes(value) {
  return value?.blob instanceof Blob || value?.data instanceof ArrayBuffer;
}

function normalizeStoredPackageObject(value) {
  if (!value || typeof value !== "object") return null;
  if (value.blob instanceof Blob) return value;
  if (!(value.data instanceof ArrayBuffer)) return null;
  let blob;
  return {
    ...value,
    get blob() { return blob ??= new Blob([value.data], { type: String(value.type || "application/octet-stream") }); },
  };
}

async function writePackageObjectRecord(id, value, indexedDBFactory) {
  await withPackageDb(async db => {
    const transaction = db.transaction([PACKAGE_OBJECTS], "readwrite");
    const done = transactionDone(transaction);
    const request = transaction.objectStore(PACKAGE_OBJECTS).put(value, id);
    await Promise.all([requestResult(request), done]);
  }, indexedDBFactory);
}

export async function readPackageObjects(objectIds, { indexedDBFactory } = {}) {
  const ids = [...new Set((objectIds || []).filter(id => typeof id === "string" && id))];
  if (!ids.length) return new Map();
  return withPackageDb(async db => {
    const transaction = db.transaction([PACKAGE_OBJECTS], "readonly");
    const done = transactionDone(transaction);
    const store = transaction.objectStore(PACKAGE_OBJECTS);
    const values = await Promise.all(ids.map(id => requestResult(store.get(id))));
    await done;
    const result = new Map();
    for (let index = 0; index < ids.length; index++) {
      const normalized = normalizeStoredPackageObject(values[index]);
      if (normalized) result.set(ids[index], normalized);
    }
    return result;
  }, indexedDBFactory);
}

function normalizeSha256(value) {
  const normalized = String(value || "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalized)) throw new Error("invalid package object SHA-256");
  return normalized;
}

export async function readPackageObjectKeys(objectIds, { indexedDBFactory } = {}) {
  const ids = [...new Set((objectIds || []).filter(id => typeof id === "string" && id))];
  if (!ids.length) return new Set();
  return withPackageDb(async db => {
    const transaction = db.transaction([PACKAGE_OBJECTS], "readonly");
    const done = transactionDone(transaction);
    const store = transaction.objectStore(PACKAGE_OBJECTS);
    const keys = await Promise.all(ids.map(id => requestResult(store.getKey(id))));
    await done;
    const result = new Set();
    for (let index = 0; index < ids.length; index++) {
      if (keys[index] !== undefined) result.add(ids[index]);
    }
    return result;
  }, indexedDBFactory);
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("IndexedDB transaction failed"));
    transaction.onabort = () => reject(transaction.error || new Error("IndexedDB transaction aborted"));
  });
}

function randomObjectId() {
  if (globalThis.crypto?.randomUUID) return `obj-${crypto.randomUUID()}`;
  const bytes = new Uint8Array(16);
  if (!globalThis.crypto?.getRandomValues) throw new Error("secure random source unavailable");
  crypto.getRandomValues(bytes);
  return `obj-${[...bytes].map(value => value.toString(16).padStart(2, "0")).join("")}`;
}

async function normalizePackageBinary(value, type = value?.type || "application/octet-stream") {
  const normalizedType = String(type || "application/octet-stream");
  let data = null;
  if (value instanceof ArrayBuffer) data = value;
  else if (ArrayBuffer.isView(value)) data = value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
  else if (value instanceof Blob) {
    // Keep an over-limit Blob as-is instead of materializing then copying it.
    if (value.size > PACKAGE_OBJECT_ARRAYBUFFER_LIMIT) return { blob: value, type: normalizedType, bytes: value.size };
    data = await value.arrayBuffer();
  }
  else throw new Error("package object must be binary data");
  // Chromium rejects a single IndexedDB value above 127 MiB ("serialized keys
  // and/or value are too large"), which a retail archive can exceed: TH20's
  // th20.data is 144 MiB, so an ArrayBuffer record could never be written.
  // IndexedDB stores a Blob out of line, so the same bytes persist unchanged.
  if (data.byteLength > PACKAGE_OBJECT_ARRAYBUFFER_LIMIT) {
    return { blob: new Blob([data], { type: normalizedType }), type: normalizedType, bytes: data.byteLength };
  }
  return { data, type: normalizedType, bytes: data.byteLength };
}

function assertOperationId(operationId) {
  if (typeof operationId !== "string" || !operationId || operationId.length > 128) throw new Error("invalid package operation id");
}

function packageMutationBusy(game, pendingGeneration) {
  const error = new Error(`${game}: another Package mutation is active (${pendingGeneration || "pending"})`);
  error.name = "PackageMutationBusyError";
  return error;
}

export function generationKey(game, generationId) {
  assertGame(game);
  assertGenerationId(generationId);
  return [game, generationId];
}

export async function openPackageStore(indexedDBFactory = globalThis.indexedDB, { timeoutMs } = {}) {
  return openPackageDatabase(indexedDBFactory, { timeoutMs });
}

function openPackageDatabase(indexedDBFactory, { timeoutMs = 15000, existingOnly = false }) {
  if (!indexedDBFactory?.open) throw new Error("IndexedDB unavailable");
  return new Promise((resolve, reject) => {
    const request = existingOnly ? indexedDBFactory.open(PACKAGE_STORE_DB)
      : indexedDBFactory.open(PACKAGE_STORE_DB, PACKAGE_STORE_DB_VERSION);
    let settled = false, missing = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error("Package Store open timed out"));
    }, timeoutMs);
    const finish = callback => value => {
      if (settled) {
        try { value?.target?.result?.close?.(); } catch {}
        return;
      }
      settled = true;
      clearTimeout(timer);
      callback(value);
    };
    request.onupgradeneeded = event => {
      // A versionless open can only upgrade a missing database. Roll back
      // its creation even when the request arrives after our timeout.
      if (existingOnly) {
        missing = event.oldVersion === 0;
        request.transaction.abort();
        return;
      }
      const db = event.target.result;
      const objects = db.objectStoreNames.contains(PACKAGE_OBJECTS)
        ? event.target.transaction.objectStore(PACKAGE_OBJECTS)
        : db.createObjectStore(PACKAGE_OBJECTS);
      if (!objects.indexNames.contains(PACKAGE_OBJECT_SHA256_INDEX)) {
        objects.createIndex(PACKAGE_OBJECT_SHA256_INDEX, "sha256", { unique: false });
      }
      if (!db.objectStoreNames.contains(PACKAGE_GENERATIONS)) db.createObjectStore(PACKAGE_GENERATIONS);
      if (!db.objectStoreNames.contains(PACKAGE_INSTALLATIONS)) db.createObjectStore(PACKAGE_INSTALLATIONS);
      if (!db.objectStoreNames.contains(PACKAGE_LEASES)) db.createObjectStore(PACKAGE_LEASES);
    };
    request.onsuccess = finish(event => {
      const db = event.target.result;
      db.onversionchange = () => db.close();
      resolve(db);
    });
    request.onerror = finish(event => {
      if (missing) {event.preventDefault(); resolve(null);}
      else reject(request.error || new Error("cannot open Package Store"));
    });
    request.onblocked = finish(() => reject(new Error("Package Store open blocked")));
  });
}

async function withPackageDb(callback, indexedDBFactory) {
  const db = await openPackageStore(indexedDBFactory);
  try {
    return await callback(db);
  } finally {
    db.close();
  }
}

export async function putPackageObject(value, {
  type = value?.type || "application/octet-stream",
  objectId = null,
  indexedDBFactory,
} = {}) {
  const id = objectId || randomObjectId();
  if (typeof id !== "string" || !/^obj-[a-z0-9-]{16,}$/i.test(id)) throw new Error("invalid package object id");
  const record = await normalizePackageBinary(value, type);
  // The acquisition boundary already materializes independent bytes. Keep the
  // exact ArrayBuffer where possible to avoid another full-size JS heap copy.
  await writePackageObjectRecord(id, record, indexedDBFactory);
  return id;
}

/** Normalize outside the transaction so Blob reads cannot expire it. */
export async function putPackageObjects(values, { indexedDBFactory } = {}) {
  const records = [];
  for (const value of values) records.push(await normalizePackageBinary(value));
  if (!records.length) return [];
  const ids = records.map(() => randomObjectId());
  await withPackageDb(async db => {
    const transaction = db.transaction([PACKAGE_OBJECTS], "readwrite");
    const done = transactionDone(transaction);
    const store = transaction.objectStore(PACKAGE_OBJECTS);
    const requests = [];
    try {
      for (let index = 0; index < records.length; index++) {
        requests.push(requestResult(store.put(records[index], ids[index])));
      }
      await Promise.all([...requests, done]);
    } catch (error) {
      // A synchronous clone failure must also roll back earlier queued puts.
      try { transaction.abort(); } catch {}
      await Promise.allSettled([...requests, done]);
      throw error;
    }
  }, indexedDBFactory);
  return ids;
}

export async function readPackageObject(objectId, { indexedDBFactory } = {}) {
  if (typeof objectId !== "string" || !objectId) return null;
  return withPackageDb(async db => {
    const transaction = db.transaction([PACKAGE_OBJECTS], "readonly");
    const done = transactionDone(transaction);
    const value = await requestResult(transaction.objectStore(PACKAGE_OBJECTS).get(objectId));
    await done;
    return normalizeStoredPackageObject(value);
  }, indexedDBFactory);
}

/** Cache bytes and their owning generation atomically, including active leases. */
export async function putPackageResourceObjects(game, generationId, values, {indexedDBFactory} = {}) {
  const key = generationKey(game,generationId), records = [];
  for (const {fileId,value} of values) {
    const record = await normalizePackageBinary(value);
    record.sha256 = await sha256Hex(record.data || record.blob);
    records.push({fileId,record,objectId:`obj-${record.sha256}`});
  }
  if (!records.length) return new Map();
  return withPackageDb(async db => {
    const transaction = db.transaction([PACKAGE_OBJECTS,PACKAGE_GENERATIONS], 'readwrite'), done = transactionDone(transaction);
    const generations = transaction.objectStore(PACKAGE_GENERATIONS), objects = transaction.objectStore(PACKAGE_OBJECTS);
    try {
      const generation = await requestResult(generations.get(key));
      if (game !== 'th075' || generation?.descriptor?.runtimeRequirement?.th075Resources !== 1) throw Error('Resource cache owner is unavailable');
      // Validate the complete batch before queuing any object writes.
      for (const {fileId,record} of records) {
        const file = generation.descriptor.files[fileId];
        if (!file || file.sha256 !== record.sha256 || file.bytes !== record.bytes) throw Error('Resource cache declaration mismatch');
      }
      for (const {record,objectId} of records) {
        objects.put(record,objectId);
      }
      await done;
      return new Map(records.map(({fileId,objectId})=>[fileId,objectId]));
    } catch (error) {
      try {transaction.abort();} catch {}
      await done.catch(()=>{});
      throw error;
    }
  },indexedDBFactory);
}

export async function readVerifiedPackageObjectBySha256(sha256, bytes, { indexedDBFactory } = {}) {
  const normalizedHash = normalizeSha256(sha256);
  const expectedBytes = Number(bytes);
  if (!Number.isSafeInteger(expectedBytes) || expectedBytes < 0) return null;
  const objectIds = await withPackageDb(async db => {
    const transaction = db.transaction([PACKAGE_OBJECTS], "readonly");
    const done = transactionDone(transaction);
    const objects = transaction.objectStore(PACKAGE_OBJECTS);
    const keys = await requestResult(objects.index(PACKAGE_OBJECT_SHA256_INDEX).getAllKeys(normalizedHash));
    await done;
    return keys;
  }, indexedDBFactory);
  for (const objectId of objectIds) {
    const object = await readPackageObject(objectId, { indexedDBFactory });
    if (await packageObjectMatches(object, expectedBytes, normalizedHash)) return { objectId, ...object };
  }
  return null;
}

export async function packageObjectMatches(object, bytes, sha256) {
  if (!object || (bytes != null && (object.data?.byteLength ?? object.blob.size) !== Number(bytes))) return false;
  sha256 ??= object.sha256;
  if (!sha256) return true;
  if (typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(sha256)) return false;
  try {
    return await sha256Hex(object.data || object.blob) === sha256.toLowerCase();
  } catch (error) {
    if (error?.name === "NotReadableError" || error?.name === "NotFoundError") return false;
    throw error;
  }
}

export async function verifyPackageObject(objectId, bytes, sha256) {
  return packageObjectMatches(await readPackageObject(objectId), bytes, sha256);
}

/** Scope to one launch's progressive installation. The caller supplies only
 * generations verified at launch or just committed by the checked installer.
 * Objects are immutable; still check their keys for browser eviction. */
export function reuseVerifiedPackageObjects(generation) {
  const verified = new Map();
  const identity = (bytes, sha256) => JSON.stringify([bytes ?? null, sha256?.toLowerCase() ?? null]);
  function remember(next) {
    for (const [id, ref] of Object.entries(next.files)) {
      const file = next.descriptor.files[id];
      if (file && ref?.objectId && ref.revision === file.revision) {
        verified.set(ref.objectId, identity(file.bytes, file.sha256));
      }
    }
  }
  remember(generation);
  return {
    remember,
    async verify(objectId, bytes, sha256) {
      if (verified.get(objectId) === identity(bytes, sha256)) {
        return (await readPackageObjectKeys([objectId])).has(objectId);
      }
      return verifyPackageObject(objectId, bytes, sha256);
    },
  };
}

export async function attestPackageObjectSha256(objectId, sha256, bytes, { indexedDBFactory } = {}) {
  if (typeof objectId !== "string" || !objectId) throw new Error("invalid package object id");
  const normalizedHash = normalizeSha256(sha256);
  const expectedBytes = Number(bytes);
  if (!Number.isSafeInteger(expectedBytes) || expectedBytes < 0) throw new Error("invalid package object size");
  return withPackageDb(async db => {
    const transaction = db.transaction([PACKAGE_OBJECTS], "readwrite");
    const done = transactionDone(transaction);
    const objects = transaction.objectStore(PACKAGE_OBJECTS);
    const value = await requestResult(objects.get(objectId));
    if (!hasStoredPackageBytes(value) || Number(value.bytes) !== expectedBytes) {
      throw new Error("package object changed before SHA-256 attestation");
    }
    objects.put({ ...value, sha256: normalizedHash }, objectId);
    await done;
    return objectId;
  }, indexedDBFactory);
}

export async function readPackageInstallation(game, { gameVersion = "original", indexedDBFactory } = {}) {
  const slot = packageInstallationKey(game, gameVersion);
  assertGame(game);
  return withPackageDb(async db => {
    const transaction = db.transaction([PACKAGE_INSTALLATIONS], "readonly");
    const done = transactionDone(transaction);
    const value = await requestResult(transaction.objectStore(PACKAGE_INSTALLATIONS).get(slot));
    await done;
    return value || null;
  }, indexedDBFactory);
}

export async function readPackageGeneration(game, generationId, { indexedDBFactory } = {}) {
  const key = generationKey(game, generationId);
  return withPackageDb(async db => {
    const transaction = db.transaction([PACKAGE_GENERATIONS], "readonly");
    const done = transactionDone(transaction);
    const value = await requestResult(transaction.objectStore(PACKAGE_GENERATIONS).get(key));
    await done;
    return value || null;
  }, indexedDBFactory);
}

export async function readCurrentPackageGeneration(game, { gameVersion = "original", indexedDBFactory } = {}) {
  const slot = packageInstallationKey(game, gameVersion);
  assertGame(game);
  return withPackageDb(async db => {
    const transaction = db.transaction([PACKAGE_INSTALLATIONS, PACKAGE_GENERATIONS], "readonly");
    const done = transactionDone(transaction);
    const installation = await requestResult(transaction.objectStore(PACKAGE_INSTALLATIONS).get(slot));
    const generation = installation?.currentGeneration
      ? await requestResult(transaction.objectStore(PACKAGE_GENERATIONS).get(generationKey(game, installation.currentGeneration)))
      : null;
    await done;
    return generation ? { installation, generation } : { installation: installation || null, generation: null };
  }, indexedDBFactory);
}

export async function stagePendingPackageGeneration(generation, {
  source = null,
  operationId,
  expectedGenerationId,
  webLockHeld = false,
  now = Date.now(),
  staleMs = PENDING_STALE_MS,
  indexedDBFactory,
} = {}) {
  if (!generation?.id || !generation?.game || generation.descriptor?.game !== generation.game || !generation.files || typeof generation.files !== "object") {
    throw new Error("invalid package generation");
  }
  validatePackageDescriptor(generation.descriptor);
  assertGenerationId(generation.id);
  assertOperationId(operationId);
  const slot = packageInstallationKey(generation.game, descriptorGameVersion(generation.descriptor));
  return withPackageDb(async db => {
    const transaction = db.transaction([PACKAGE_INSTALLATIONS, PACKAGE_GENERATIONS], "readwrite");
    const done = transactionDone(transaction);
    const installs = transaction.objectStore(PACKAGE_INSTALLATIONS);
    const generations = transaction.objectStore(PACKAGE_GENERATIONS);
    const current = await requestResult(installs.get(slot));
    assertExpectedGeneration(current, expectedGenerationId);
    if (current?.pendingGeneration && current.pendingOperationId !== operationId) {
      const started = Number(current.pendingStartedAt) || 0;
      const fresh = started > 0 && now - started < staleMs;
      const orphanedWebLockOwner = webLockHeld === true && current.pendingWebLock === true;
      if (fresh && !orphanedWebLockOwner) {
        try { transaction.abort(); } catch {}
        try { await done; } catch {}
        throw packageMutationBusy(generation.game, current.pendingGeneration);
      }
      // Acquiring the per-game Web Lock proves that a previous pending
      // operation which also held that lock is no longer alive: refresh,
      // navigation and crashes release browser locks automatically. Pending
      // state from older/non-WebLock clients keeps the stale-time fallback.
      generations.delete(generationKey(generation.game, current.pendingGeneration));
    }
    const nextSource = source ?? current?.source ?? "local";
    if (!new Set(["local", "remote"]).has(nextSource)) throw new Error("invalid installation source");
    generations.put(generation, generationKey(generation.game, generation.id));
    const installation = {
      ...(current || {}),
      game: generation.game,
      source: current?.source ?? nextSource,
      currentGeneration: current?.currentGeneration ?? null,
      pendingGeneration: generation.id,
      pendingOperationId: operationId,
      pendingWebLock: webLockHeld === true,
      pendingSource: nextSource,
      pendingStartedAt: now,
    };
    installs.put(installation, slot);
    await done;
    return installation;
  }, indexedDBFactory);
}

export async function refreshPendingPackageOperation(game, generationId, operationId, { now = Date.now(), gameVersion = "original", indexedDBFactory } = {}) {
  const slot = packageInstallationKey(game, gameVersion);
  generationKey(game, generationId);
  assertOperationId(operationId);
  return withPackageDb(async db => {
    const transaction = db.transaction([PACKAGE_INSTALLATIONS], "readwrite");
    const done = transactionDone(transaction);
    const installs = transaction.objectStore(PACKAGE_INSTALLATIONS);
    const installation = await requestResult(installs.get(slot));
    if (installation?.pendingGeneration !== generationId || installation.pendingOperationId !== operationId) {
      throw new Error("pending generation ownership changed");
    }
    installation.pendingStartedAt = now;
    installs.put(installation, slot);
    await done;
    return installation;
  }, indexedDBFactory);
}

export async function attachPendingPackageObject(game, generationId, fileId, objectId, { operationId = null, gameVersion = "original", indexedDBFactory } = {}) {
  const slot = packageInstallationKey(game, gameVersion);
  const key = generationKey(game, generationId);
  if (typeof fileId !== "string" || !fileId || typeof objectId !== "string" || !objectId) throw new Error("invalid package file attachment");
  return withPackageDb(async db => {
    const transaction = db.transaction([PACKAGE_INSTALLATIONS, PACKAGE_OBJECTS, PACKAGE_GENERATIONS], "readwrite");
    const done = transactionDone(transaction);
    const installs = transaction.objectStore(PACKAGE_INSTALLATIONS);
    const objects = transaction.objectStore(PACKAGE_OBJECTS);
    const generations = transaction.objectStore(PACKAGE_GENERATIONS);
    const [installation, object, generation] = await Promise.all([
      requestResult(installs.get(slot)),
      requestResult(objects.get(objectId)),
      requestResult(generations.get(key)),
    ]);
    if (installation?.pendingGeneration !== generationId || (operationId && installation.pendingOperationId !== operationId)) {
      throw new Error("pending generation ownership changed");
    }
    if (!hasStoredPackageBytes(object) || !generation?.descriptor?.files || !Object.hasOwn(generation.descriptor.files, fileId)) {
      throw new Error("unknown package object or generation file");
    }
    generation.files = {
      ...generation.files,
      [fileId]: {
        objectId,
        revision: generation.descriptor.files[fileId].revision,
        ...(object?.data instanceof ArrayBuffer ? { storageMode: "arraybuffer" } : {}),
      },
    };
    generations.put(generation, key);
    await done;
    return generation;
  }, indexedDBFactory);
}

export async function putPendingPackageObject(game,generationId,fileId,value,options={}) {
  const stored=await putPendingPackageObjects(game,generationId,[{fileId,value,type:options.type,sha256:options.sha256,objectId:options.objectId}],options);
  return {objectId:stored.objectIds.get(fileId),generation:stored.generation};
}

export async function putPendingPackageObjects(game,generationId,values,{operationId,gameVersion='original',indexedDBFactory}={}) {
  const slot=packageInstallationKey(game,gameVersion),key=generationKey(game,generationId);
  assertOperationId(operationId);
  const records=[],seen=new Set();
  for(const {fileId,value,type,sha256,objectId} of values) {
    if(seen.has(fileId))throw Error('duplicate pending generation file');seen.add(fileId);
    const id=objectId||randomObjectId(),object=await normalizePackageBinary(value,type);
    if(typeof id!=='string'||!/^obj-[a-z0-9-]{16,}$/i.test(id))throw Error('invalid package object id');
    if(sha256)object.sha256=normalizeSha256(sha256);
    records.push({fileId,id,object});
  }
  return withPackageDb(async db=>{
    const transaction=db.transaction([PACKAGE_INSTALLATIONS,PACKAGE_OBJECTS,PACKAGE_GENERATIONS],'readwrite'),done=transactionDone(transaction);
    const installs=transaction.objectStore(PACKAGE_INSTALLATIONS),objects=transaction.objectStore(PACKAGE_OBJECTS),generations=transaction.objectStore(PACKAGE_GENERATIONS);
    try {
      const [installation,generation]=await Promise.all([requestResult(installs.get(slot)),requestResult(generations.get(key))]);
      if(installation?.pendingGeneration!==generationId||installation.pendingOperationId!==operationId)throw Error('pending generation ownership changed');
      for(const {fileId} of records)if(!generation?.descriptor?.files||!Object.hasOwn(generation.descriptor.files,fileId))throw Error('unknown pending generation file');
      generation.files={...generation.files};
      for(const {fileId,id,object} of records) {
        objects.put(object,id);
        generation.files[fileId]={objectId:id,revision:generation.descriptor.files[fileId].revision,...(object.data instanceof ArrayBuffer?{storageMode:'arraybuffer'}:{})};
      }
      generations.put(generation,key);await done;
      return {objectIds:new Map(records.map(({fileId,id})=>[fileId,id])),generation};
    } catch(error) {
      try{transaction.abort();}catch{}
      await done.catch(()=>{});throw error;
    }
  },indexedDBFactory);
}

export async function commitPendingPackageGeneration(game, generationId, { operationId, source = null, expectedGenerationId, gameVersion = "original", indexedDBFactory } = {}) {
  const slot = packageInstallationKey(game, gameVersion);
  const key = generationKey(game, generationId);
  assertOperationId(operationId);
  return withPackageDb(async db => {
    const transaction = db.transaction([PACKAGE_INSTALLATIONS, PACKAGE_GENERATIONS], "readwrite");
    const done = transactionDone(transaction);
    const installs = transaction.objectStore(PACKAGE_INSTALLATIONS);
    const generations = transaction.objectStore(PACKAGE_GENERATIONS);
    const [installation, generation] = await Promise.all([
      requestResult(installs.get(slot)),
      requestResult(generations.get(key)),
    ]);
    if (!generation || generation.game !== game) throw new Error("pending generation not found");
    if (installation?.pendingGeneration !== generationId || installation.pendingOperationId !== operationId) {
      throw new Error("pending generation ownership changed");
    }
    // Compare and switch current in this same durable transaction. Web Locks
    // are an optimization; an update waiting for staging may already be stale.
    assertExpectedGeneration(installation, expectedGenerationId);
    const nextSource = source ?? installation.pendingSource ?? installation.source ?? "local";
    if (!new Set(["local", "remote"]).has(nextSource)) throw new Error("invalid installation source");
    const committed = {
      ...(installation || {}),
      game,
      source: nextSource,
      currentGeneration: generationId,
      pendingGeneration: null,
      pendingOperationId: null,
      pendingWebLock: null,
      pendingSource: null,
      pendingStartedAt: null,
    };
    installs.put(committed, slot);
    await done;
    return committed;
  }, indexedDBFactory);
}

export async function cancelPendingPackageGeneration(game, { generationId = null, operationId = null, gameVersion = "original", indexedDBFactory } = {}) {
  const slot = packageInstallationKey(game, gameVersion);
  assertGame(game);
  return withPackageDb(async db => {
    const transaction = db.transaction([PACKAGE_INSTALLATIONS, PACKAGE_GENERATIONS], "readwrite");
    const done = transactionDone(transaction);
    const installs = transaction.objectStore(PACKAGE_INSTALLATIONS);
    const generations = transaction.objectStore(PACKAGE_GENERATIONS);
    const installation = await requestResult(installs.get(slot));
    if (!installation?.pendingGeneration ||
        (generationId && installation.pendingGeneration !== generationId) ||
        (operationId && installation.pendingOperationId !== operationId)) {
      await done;
      return installation || null;
    }
    generations.delete(generationKey(game, installation.pendingGeneration));
    installation.pendingGeneration = null;
    installation.pendingOperationId = null;
    installation.pendingWebLock = null;
    installation.pendingSource = null;
    installation.pendingStartedAt = null;
    installs.put(installation, slot);
    await done;
    return installation;
  }, indexedDBFactory);
}

export async function readPackageObjectBySource(game, generationId, source, { indexedDBFactory } = {}) {
  const key = generationKey(game, generationId);
  return withPackageDb(async db => {
    const transaction = db.transaction([PACKAGE_GENERATIONS, PACKAGE_OBJECTS], "readonly");
    const done = transactionDone(transaction);
    const generation = await requestResult(transaction.objectStore(PACKAGE_GENERATIONS).get(key));
    if (!generation?.descriptor?.files) {
      await done;
      return null;
    }
    const fileId = Object.keys(generation.descriptor.files).find(id => generation.descriptor.files[id].source === source);
    const objectId = fileId ? generation.files?.[fileId]?.objectId : null;
    const object = objectId ? await requestResult(transaction.objectStore(PACKAGE_OBJECTS).get(objectId)) : null;
    await done;
    const normalized = normalizeStoredPackageObject(object);
    return normalized ? { fileId, declaration: generation.descriptor.files[fileId], objectId, ...normalized } : null;
  }, indexedDBFactory);
}

export async function readPackageLeaseIds(game, { indexedDBFactory = globalThis.indexedDB, now = Date.now() } = {}) {
  assertGame(game);
  const db = await openPackageDatabase(indexedDBFactory, { existingOnly: true });
  if (!db) return [];
  try {
    if (!db.objectStoreNames.contains(PACKAGE_LEASES)) return [];
    const transaction = db.transaction([PACKAGE_LEASES], "readonly");
    const [leases] = await Promise.all([
      requestResult(transaction.objectStore(PACKAGE_LEASES).getAll()),
      transactionDone(transaction),
    ]);
    return leases.filter(lease => lease?.game === game && lease.generationId &&
      typeof lease.leaseId === "string" && lease.leaseId && now - (Number(lease.updatedAt) || 0) < LEASE_STALE_MS)
      .map(lease => lease.leaseId);
  } finally {
    db.close();
  }
}

export async function retainPackageGeneration(game, generationId, { leaseId, now = Date.now(), indexedDBFactory } = {}) {
  generationKey(game, generationId);
  if (typeof leaseId !== "string" || !leaseId) throw new Error("invalid Package generation lease id");
  return withPackageDb(async db => {
    const transaction = db.transaction([PACKAGE_LEASES], "readwrite");
    const done = transactionDone(transaction);
    transaction.objectStore(PACKAGE_LEASES).put({ leaseId, game, generationId, updatedAt: now }, leaseId);
    await done;
    return leaseId;
  }, indexedDBFactory);
}

export async function releasePackageGeneration(leaseId, { indexedDBFactory } = {}) {
  if (typeof leaseId !== "string" || !leaseId) return;
  return withPackageDb(async db => {
    const transaction = db.transaction([PACKAGE_LEASES], "readwrite");
    const done = transactionDone(transaction);
    transaction.objectStore(PACKAGE_LEASES).delete(leaseId);
    await done;
  }, indexedDBFactory);
}

export async function uninstallPackage(game, {gameVersion = 'original', expectedGenerationId, indexedDBFactory} = {}) {
  return withPackageDb(async db => {
    const transaction=db.transaction(PACKAGE_INSTALLATIONS,'readwrite'),done=transactionDone(transaction);
    const store=transaction.objectStore(PACKAGE_INSTALLATIONS),slot=packageInstallationKey(game,gameVersion);
    const current=await requestResult(store.get(slot));
    if (current?.pendingGeneration || current?.currentGeneration !== expectedGenerationId) throw Error('Package installation changed');
    store.delete(slot);
    await done;
  },indexedDBFactory);
}

export async function garbageCollectPackageStore({ indexedDBFactory, now = Date.now(), leaseStaleMs = LEASE_STALE_MS } = {}) {
  return withPackageDb(async db => {
    const transaction = db.transaction([PACKAGE_INSTALLATIONS, PACKAGE_GENERATIONS, PACKAGE_OBJECTS, PACKAGE_LEASES], "readwrite");
    const done = transactionDone(transaction);
    const installs = transaction.objectStore(PACKAGE_INSTALLATIONS);
    const generations = transaction.objectStore(PACKAGE_GENERATIONS);
    const objects = transaction.objectStore(PACKAGE_OBJECTS);
    const leases = transaction.objectStore(PACKAGE_LEASES);
    const [allInstallations, allGenerations, allGenerationKeys, allObjectKeys, allLeases] = await Promise.all([
      requestResult(installs.getAll()),
      requestResult(generations.getAll()),
      requestResult(generations.getAllKeys()),
      requestResult(objects.getAllKeys()),
      requestResult(leases.getAll()),
    ]);
    const liveGenerations = new Set();
    for (const installation of allInstallations) {
      if (installation?.currentGeneration) liveGenerations.add(`${installation.game}\0${installation.currentGeneration}`);
      if (installation?.pendingGeneration) liveGenerations.add(`${installation.game}\0${installation.pendingGeneration}`);
    }
    for (const lease of allLeases) {
      if (!lease?.leaseId || !lease?.game || !lease?.generationId || now - (Number(lease.updatedAt) || 0) >= leaseStaleMs) {
        if (lease?.leaseId) leases.delete(lease.leaseId);
        continue;
      }
      liveGenerations.add(`${lease.game}\0${lease.generationId}`);
    }
    const liveObjects = new Set();
    let generationsDeleted = 0;
    for (let index = 0; index < allGenerations.length; index++) {
      const generation = allGenerations[index];
      const key = allGenerationKeys[index];
      const live = generation && liveGenerations.has(`${generation.game}\0${generation.id}`);
      if (!live) {
        generations.delete(key);
        generationsDeleted++;
        continue;
      }
      for (const ref of Object.values(generation.files || {})) if (ref?.objectId) liveObjects.add(ref.objectId);
      // Optional small resources are named by their declared digest. A live
      // index owns matching cached objects without claiming they were installed.
      if (generation.descriptor?.runtimeRequirement?.th075Resources === 1) {
        for (const file of Object.values(generation.descriptor.files)) {
          if (/^[a-f0-9]{64}$/.test(file.sha256 || '')) liveObjects.add(`obj-${file.sha256}`);
        }
      }
    }
    let objectsDeleted = 0;
    for (const objectId of allObjectKeys) {
      if (!liveObjects.has(objectId)) {
        objects.delete(objectId);
        objectsDeleted++;
      }
    }
    await done;
    return { generationsDeleted, objectsDeleted };
  }, indexedDBFactory);
}

export function packageMimeType(source, fallback = "application/octet-stream") {
  const lower = String(source || "").toLowerCase();
  if (lower.endsWith(".html")) return "text/html; charset=utf-8";
  if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "text/javascript; charset=utf-8";
  if (lower.endsWith(".wasm")) return "application/wasm";
  if (lower.endsWith(".json")) return "application/json; charset=utf-8";
  if (lower.endsWith(".ogg")) return "audio/ogg";
  if (lower.endsWith(".flac")) return "audio/flac";
  if (lower.endsWith(".ttc")) return "font/ttf";
  if (lower.endsWith(".ttf")) return "font/ttf";
  if (lower.endsWith(".otf")) return "font/otf";
  if (lower.endsWith(".zip")) return "application/zip";
  return fallback;
}
