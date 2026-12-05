import type {InstalledPackageGeneration,PackageDescriptor} from '../src/contracts/package-read-models.mts';
import type {ResourceIndex} from '../../common/formats/th075-content.mjs';
import type {readManagedRuntimeData,readManagedRuntimeResource} from '../src/launcher/runtime-preparation.mts';
export const TH075_RESOURCE_TARGET: '/th075.resources.json';
export function isTh075Resources(generation: Pick<InstalledPackageGeneration,'game'|'descriptor'> | null | undefined): boolean;
export interface Th075ResourceStatus {files:{fileId:string;path:string;bytes:number|null;sha256:string|null;present:boolean}[];totalObjects:number;cachedObjects:number;totalBytes:number|null;cachedBytes:number|null}
export function readTh075ResourceStatus(generation:Pick<InstalledPackageGeneration,'game'|'descriptor'|'files'>,options?:{indexedDBFactory?:IDBFactory}):Promise<Th075ResourceStatus>;
export function th075ResourcePackage(index: ResourceIndex, options?: {layout?: string; sourceBase?: string}): Promise<{descriptor: PackageDescriptor; payloads: Map<string,Blob>}>;
export function splitTh075DataPackage(generation:InstalledPackageGeneration,options:{readData:typeof readManagedRuntimeData;signal?:AbortSignal;compressResource?:(input:Blob,signal?:AbortSignal)=>Promise<{blob:Blob;sha256:string}>;onProgress?:(progress:{completed:number;total:number})=>void}):Promise<{descriptor:PackageDescriptor;payloads:Map<string,Blob>}>;
export function openTh075ManagedResources(generation: InstalledPackageGeneration, options: {readData:typeof readManagedRuntimeData;readResource:typeof readManagedRuntimeResource;fetchImpl?:typeof fetch;baseUrl?:string;checkCurrent?:()=>void;indexedDBFactory?:IDBFactory}): Promise<{paths:string[];gameplayIdentity:string;read(path:string,signal?:AbortSignal):Promise<Uint8Array>}>;
