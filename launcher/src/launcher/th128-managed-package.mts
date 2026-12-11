import type {InstalledPackageGeneration, PackageDescriptor, PackageFileDeclaration} from '../contracts/package-read-models.mts';
import type {readManagedRuntimeData, readManagedRuntimeResource} from './runtime-preparation.mts';
import {sha256Hex} from './sha256.mts';

export const TH128_PACKAGE_VERSION = 'th128-dat-ogg/1';
const layout = 'sha256-58cd45fe7cac9af281d9de993a527ccfbbe6f27b89bcd0ca98a7031333fce200';
const dataId = 'game-data', maxFile = 128 * 1024 * 1024, maxPackage = 256 * 1024 * 1024;

export function th128InstalledEditions(generation: InstalledPackageGeneration | null) {
  return generation?.descriptor.components.language?.entries?.filter(entry => generation.files[entry.file]?.objectId) ?? [];
}

export function th128MountedLanguage(generation: InstalledPackageGeneration | null, preferred?: string) {
  const installed = th128InstalledEditions(generation);
  return (installed.find(entry => entry.id === preferred) ?? installed[0])?.id;
}

/** Only the launch view changes. Keep every installed edition in the Store. */
export function selectTh128Edition(generation: InstalledPackageGeneration, preferred: string) {
  const language = generation.descriptor.components.language;
  const selected = th128InstalledEditions(generation).find(entry => entry.id === preferred);
  if (!selected || !language?.entries || language.entries[0] === selected) return generation;
  const entries = [selected, ...language.entries.filter(entry => entry !== selected)];
  return {...generation, descriptor:{...generation.descriptor, components:{...generation.descriptor.components, language:{...language, entries}}}};
}

export type Th128CloudLanguage = Readonly<{
  id: string;
  declaration: PackageFileDeclaration;
  archive: Blob;
}>;

export function th128BasePackage(descriptor: PackageDescriptor): PackageDescriptor {
  const languageIds = new Set((descriptor.components.language?.entries ?? []).map(entry => entry.file));
  for (const [id, row] of Object.entries(descriptor.files)) {
    if (row.target.startsWith('/__eagler/language/')) languageIds.add(id);
  }
  const {language: _language, ...components} = descriptor.components;
  return {...descriptor, components, base: {...descriptor.base, files: descriptor.base.files.filter(id => !languageIds.has(id))},
    files: Object.fromEntries(Object.entries(descriptor.files).filter(([id]) => !languageIds.has(id)))};
}

export function requireTh128BasePackage(generation: InstalledPackageGeneration | null, cloud?: Th128CloudLanguage) {
  let descriptor = generation?.descriptor;
  if (cloud && descriptor) {
    const base = th128BasePackage(descriptor), id = `language:${cloud.id}`;
    if (cloud.archive.size !== cloud.declaration.bytes || Object.hasOwn(base.files, id)) {
      throw new Error('TH128 cloud language receipt mismatch');
    }
    descriptor = {...base, files: {...base.files, [id]: cloud.declaration},
      components: {...base.components, language: {type: 'language', entries: [{id: cloud.id, file: id}]}}};
  }
  const requirement = descriptor?.runtimeRequirement;
  if (!generation?.id || String(generation.game) !== 'th128' || String(descriptor?.game) !== 'th128' ||
      descriptor?.schema !== 'eagler-touhou/package/1' || descriptor.runtime || descriptor.runtimes ||
      requirement?.target !== 'th128' || requirement.protocol !== 'eagler-touhou/1' || requirement.dataFile !== dataId ||
      requirement.dataLayout !== layout || descriptor.files[dataId]?.target !== '/th128.dat' || !descriptor.base.files.includes(dataId)) {
    throw new Error('TH128 needs its installed DAT resource package');
  }
  const ogg = descriptor.components.ogg?.files ?? [];
  const musicPath = requirement.retailPcm === 1 ? /^\/music\/th128_\d\d\.wav$/ : /^\/music\/th128_\d\d\.ogg$/;
  const language = descriptor.components.language?.entries;
  const selected = language?.find(entry => cloud || generation.files[entry.file]?.objectId);
  if (Object.keys(descriptor.files).length > 100 || (ogg.length && !['ogg', 'music'].includes(descriptor.components.ogg?.type)) || ogg.length > 10 || new Set(ogg).size !== ogg.length ||
      ogg.some(id => !musicPath.test(descriptor.files[id]?.target ?? '')) ||
      descriptor.components.language?.type !== 'language' || !language || !selected || language.length > 3 ||
      new Set(language.map(entry => entry.id)).size !== language.length ||
      language.some(entry => !['ja', 'lang_zh-hans', 'lang_en'].includes(entry.id) ||
        descriptor.files[entry.file]?.target !== `/__eagler/language/${entry.id === 'ja' ? 'lang_ja' : entry.id}.zip`)) {
    throw new Error('TH128 requires a valid resource declaration and prepared language index');
  }
  const excluded = new Set(language.filter(entry => entry !== selected).map(entry => entry.file));
  const files = Object.entries(descriptor.files).filter(([id]) => !excluded.has(id));
  let total = 0;
  for (const [id, declaration] of files) {
    const ref = Object.hasOwn(generation.files, id) ? generation.files[id] : undefined;
    const optional = ogg.includes(id);
    if (!(cloud && id === selected.file) && (!ref?.objectId || ref.revision !== declaration.revision) && !optional) throw new Error(`TH128 package is missing installed file: ${id}`);
    const bytes = declaration.bytes;
    if (optional && bytes == null && declaration.sha256 == null) continue;
    if (typeof bytes !== 'number' || !Number.isSafeInteger(bytes) || bytes < 1 || bytes > maxFile ||
        typeof declaration.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(declaration.sha256) || bytes > maxPackage - total) {
      throw new Error(`TH128 package has an invalid file receipt: ${id}`);
    }
    total += bytes;
  }
  if (!excluded.size) return descriptor;
  return {...descriptor, files: Object.fromEntries(files), components: {
    ...descriptor.components, language: {...descriptor.components.language, entries: [selected]},
  }};
}

export type Th128ManagedPackage = Readonly<{
  version: typeof TH128_PACKAGE_VERSION;
  generation: string;
  epoch: number;
  descriptor: ArrayBuffer;
  readFile(fileId: string): Promise<{fileId: string; path: string; buffer: ArrayBuffer; bytes: number; sha256?: string} | null>;
}>;

export async function provideTh128ManagedPackage({generation, epoch, checkCurrent, readData, readResource, cloudLanguage}: {
  generation: InstalledPackageGeneration;
  epoch: number;
  checkCurrent(): void;
  readData: typeof readManagedRuntimeData;
  readResource: typeof readManagedRuntimeResource;
  cloudLanguage?: Th128CloudLanguage;
}) {
  checkCurrent();
  const descriptor = requireTh128BasePackage(generation, cloudLanguage);
  const descriptorBytes = new TextEncoder().encode(JSON.stringify(descriptor));
  if (descriptorBytes.byteLength > 1024 * 1024) throw new Error('TH128 package descriptor exceeds its size budget');
  const ogg = new Set(descriptor.components.ogg?.files);
  const read = await readData(generation, {preferBlob: false}); checkCurrent();
  if (!('buffer' in read) || !(read.buffer instanceof ArrayBuffer) || read.fileId !== dataId ||
      read.bytes !== descriptor.files[dataId].bytes || read.buffer.byteLength !== read.bytes) {
    throw new Error('TH128 package DATA receipt mismatch');
  }
  const managedPackage: Th128ManagedPackage = Object.freeze({
    version: TH128_PACKAGE_VERSION, generation: generation.id, epoch, descriptor: descriptorBytes.buffer,
    async readFile(fileId: string) {
      checkCurrent();
      if (typeof fileId !== 'string' || fileId === dataId || !Object.hasOwn(descriptor.files, fileId)) {
        throw new Error('Requested TH128 package resource is not declared');
      }
      const row = descriptor.files[fileId];
      const optional = ogg.has(fileId);
      // Progressive downloads declare their targets before storing the bytes.
      if (optional && !generation.files[fileId]?.objectId) return null;
      let receipt: Awaited<ReturnType<typeof readManagedRuntimeResource>>;
      try {
        if (cloudLanguage && fileId === `language:${cloudLanguage.id}`) {
          const buffer = await cloudLanguage.archive.arrayBuffer();
          receipt = {fileId, path: row.target, bytes: buffer.byteLength, buffer};
        } else receipt = await readResource(generation, fileId);
      } finally {checkCurrent();}
      if (!receipt || receipt.fileId !== fileId || receipt.path !== row.target ||
          (row.bytes != null && receipt.bytes !== row.bytes) || receipt.bytes <= 0 || receipt.bytes > maxFile ||
          !(receipt.buffer instanceof ArrayBuffer) || receipt.buffer.byteLength !== receipt.bytes) {
        throw new Error(`TH128 package resource receipt mismatch: ${fileId}`);
      }
      if (optional && row.sha256 == null) {
        // Older and in-flight retail imports record only the Store object in the generation.
        const sha256 = receipt.sha256 ?? await sha256Hex(receipt.buffer);
        checkCurrent();
        return {...receipt, sha256};
      }
      return receipt;
    },
  });
  return {...read, managedPackage};
}
