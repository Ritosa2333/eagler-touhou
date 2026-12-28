import {HOST_PROTOCOL,PRODUCT_GAMES} from '../contracts/product-catalog.mts';
import type {RetailInput,RetailPackage} from './retail-package.mjs';
import {PACKAGE_DESCRIPTOR_SCHEMA} from '../../package/package-descriptor.mjs';
import {PRODUCT_CONTENT} from '../../lib/content-definition.mjs';

export async function convertTh155Zip(inputs:readonly RetailInput[],signal?:AbortSignal,
  onProgress?:(progress:{completed:number;total:number})=>void):Promise<RetailPackage> {
  if(inputs.length!==1 || !/\.zip$/i.test(inputs[0].name))throw Error('TH155 requires one local ZIP');
  const game='th155';
  const product=PRODUCT_GAMES[game];
  const base=new URL(import.meta.env.BASE_URL,location.origin);
  const root=new URL(product.runtime,base);
  // Both modules belong to the trusted Runtime directory. No code is ever
  // imported from the selected archive or from an archive-controlled URL.
  const [{importArchive},{loadLayout}]=await Promise.all([
    import(/* @vite-ignore */new URL('archive.mjs',root).href),
    import(/* @vite-ignore */new URL('retail.mjs',root).href)
  ]);
  const {version}=await loadLayout();
  const packs:Blob[]=await importArchive(inputs[0],version,{signal,
    progress:(_name:string,completed:number,total:number)=>onProgress?.({completed,total})});
  signal?.throwIfAborted();
  const data=new Blob(packs);
  const layout=PRODUCT_CONTENT[game].dataLayout;
  const sha256=layout.slice('sha256-'.length);
  const revision='local-'+sha256.slice(0,24);
  const {dataFileId:id,dataTarget:target}=product.package;
  return {
    descriptor:{schema:PACKAGE_DESCRIPTOR_SCHEMA,game,gameVersion:'original',revision,
      runtimeRequirement:{protocol:HOST_PROTOCOL,target:game,dataFile:id,dataLayout:layout},
      files:{[id]:{source:'files/game-data/th155.pak',target,bytes:data.size,sha256,revision}},
      base:{files:[id]},components:{}},
    payloads:new Map([[id,data]])
  };
}
