import {retailArchiveLimits} from '../../src/launcher/retail-package.mjs';
import {cachedTh128Edition, prepareTh128CloudLanguage, th128Languages} from './th128-cloud-language';
import {th128MountedLanguage} from '../../src/launcher/th128-managed-package.mts';
import {PRODUCT_GAMES, languagePriority, type GameId} from '../../src/contracts/product-catalog.mts';
import type {GameVersion, PackageDescriptor, InstalledPackageGeneration} from '../../src/contracts/package-read-models.mts';
import {fetchPublishedPackage} from '../../package/package-launcher.mjs';
import {descriptorGameVersion} from '../../package/game-version.mjs';
import {installPackageFromAcquisition,fetchPackageFile,type PackageInstallTotalsListener,type PackageInstallProgress} from '../../package/package-installer.mjs';
import {sha256Hex} from '../../package/package-integrity.mjs';
import {parseStoredZip, readOriginalZipEntry, readStoredZipEntry} from '../../package/stored-zip.mjs';
import {buildLanguageCatalog, resolveLanguagePackSource} from '../../src/launcher/language-catalog.mts';
import {validateStaticLanguagePackEntries} from '../../src/launcher/language-pack-validation.mts';
import {canInstallGameData} from './metadata';
import {gameDataFileIds, originalResourcesRequireImport} from '../../src/contracts/resource-mode.mts';
import {prepareLanguagePack, languagePackCacheKey} from './language-pack';
import {runtimeOggFileIds,usesOnDemandOgg} from './game-music-selection';
import {waitWithAbort} from './abort-signals';
import {isTh075Resources,readTh075ResourceStatus,type Th075ResourceStatus} from '../../package/th075-resources.mjs';
import {uninstallPackage,garbageCollectPackageStore,reuseVerifiedPackageObjects} from '../../package/package-store.mjs';
import {declareHostedOgg,installHostedOgg} from './game-resources';
import {checkPreparationAbort, type PackageAcquisition, type PreparationProgress} from './package-acquisition';
import type {GameDownload, DownloadRun} from '../models/game-downloads';
import type {Translate} from '../i18n';

export interface InstallResource {id: string; title: string; ready: boolean; downloadable: boolean; bytes?: number;shared?:boolean;removable?:boolean}
export interface GameInstallPlan {
  required: InstallResource[];
  music: InstallResource;
  languages: InstallResource[];
  dataReady: boolean;
  resourceFiles?: Th075ResourceStatus;
}

export function installationReady(job: GameDownload, plan: GameInstallPlan) {
  return plan.required.every(resource => resource.ready) && (!job.music || plan.music.ready) &&
    (job.languages ?? []).every(id => plan.languages.some(entry => entry.id === id && entry.ready));
}

function th06MusicFile(name: string) {
  return /^th06_(0[1-9]|1[0-7])\.(ogg|wav)$/i.test(name);
}

/** The install dialog and FIFO use the same declarations and Package Store.
 * Import-only sites never obtain game DATA or soundtrack from publications. */
export function createGameInstallation({acquisition, baseUrl, translate: t}: {
  acquisition: PackageAcquisition; baseUrl: string; translate: Translate;
}) {
  async function plan(game: GameId, version: GameVersion, signal?: AbortSignal): Promise<GameInstallPlan> {
    const current = (await acquisition.readCurrent(game, {gameVersion: version})).generation;
    const metadata = acquisition.getMetadata(), host = metadata.siteManifest, hosted = host?.games[game];
    if (!host) throw Error(t('installResources.availabilityUnknown'));
    let published: Awaited<ReturnType<typeof fetchPublishedPackage>> = null;
    try {
      const publication = await acquisition.getPublication(version, signal);
      published = (game !== 'th128' || canInstallGameData(metadata, game)) && publication.catalog?.games[game]
        ? await fetchPublishedPackage(game, {...publication, signal, fetchImpl: acquisition.fetchImpl}) : null;
    } catch(error) {checkPreparationAbort(signal);}
    checkPreparationAbort(signal);
    const descriptor = current?.descriptor ?? published?.descriptor;
    const ready = (target: string) => !!current && Object.keys(current.files).some(id =>
      current.files[id]?.objectId && current.descriptor.files[id]?.target === target);
    const dataReady = !!current;
    const required: InstallResource[] = [{id:'data', title:t('installResources.data'), ready:dataReady,
      downloadable:canInstallGameData(metadata, game), bytes:descriptor ? gameDataFileIds(descriptor).reduce((bytes,id)=>bytes+(descriptor.files[id]?.bytes??0),0) : hosted?.gameData.bytes}];
    const product = PRODUCT_GAMES[game];
    const targets = new Set<string>('requiredShared' in product ? product.requiredShared : ['/msgothic.ttc','/unifont.otf']);
    for (const id of descriptor?.base.files ?? []) {
      const target = descriptor!.files[id].target;
      if (/\.(ttc|otf|ttf)$/.test(target)) targets.add(target);
    }
    for (const target of targets) {
      const local=ready(target),shared=local?null:await acquisition.readSharedFont?.(target,signal,game);
      required.push({id:target, title:target.slice(1), ready:local||!!shared,shared:!!shared,removable:local,
      bytes:shared?.size??(Object.values(current?.descriptor.files??{}).find(file=>file.target===target)??
        Object.values(published?.descriptor.files??{}).find(file=>file.target===target))?.bytes,
      downloadable:host?.shared.resourceMode!=='import' && (!!published?.descriptor.base.files.some(id=>published.descriptor.files[id].target===target) ||
        host?.shared.resourceMode==='external' || !!(target==='/msgothic.ttc'?host?.shared.vanillaFont:host?.shared.unicodeFont))});
    }
    let languageCache: Cache|null=null;
    try {languageCache=await globalThis.caches?.open('eagler-touhou-language-packs-v1')??null;} catch {}
    const editions = hosted?.th128LanguagePacks?.normal;
    const languageOptions = editions ? Object.keys(editions).map(id => ({id, title:th128Languages[id as keyof typeof th128Languages]})) : hosted?.languageOptions;
    const publishedEditions = game === 'th128' ? published?.descriptor.components.language?.entries : undefined;
    const languages = await Promise.all(buildLanguageCatalog({languageOptions, offlineEntries:publishedEditions, legacyLanguages:hosted?.languages,
      generation:current, translate:t,priority:languagePriority}).filter(entry=>entry.id!=='ja').map(async entry=>{
        const source=resolveLanguagePackSource(entry,baseUrl);
        const cached=source && source.packageLocal!==true && languageCache
          ? await languageCache.match(languagePackCacheKey(game,entry.id,source.sha256,baseUrl)).catch(()=>null) : null;
        const edition = editions?.[entry.id as keyof typeof editions];
        const ready = !!entry.packageObjectId || cached?.ok===true || !!edition && await cachedTh128Edition(languageCache, entry.id, edition, baseUrl);
        return {id:entry.id,title:entry.title||entry.id,ready,bytes:source?.bytes,
          downloadable:!!edition || !!publishedEditions?.some(row=>row.id===entry.id) || host?.shared.resourceMode!=='import' && !!source};
      }));
    const ogg = descriptor ? runtimeOggFileIds(descriptor) : [];
    const embedded = 'embeddedOgg' in product.musicRuntime && product.musicRuntime.embeddedOgg === true;
    const music = {id:'music',title:t(game === 'th06' && version === 'original' ? 'installResources.musicTh06' : 'installResources.music'),
      ready:embedded && dataReady || !!ogg.length && ogg.every(id=>!!current?.files[id]?.objectId),
      downloadable:!originalResourcesRequireImport(host, game) && (!!published?.descriptor.components.ogg || !!hosted?.music.ogg),
      bytes:hosted?.music.ogg?.sizes.reduce((a,b)=>a+b,0)};
    const resourceFiles=isTh075Resources(current)?await readTh075ResourceStatus(current!):undefined;
    if(resourceFiles&&ogg.length)music.ready=ogg.every(id=>resourceFiles.files.some(file=>file.fileId===id&&file.present));
    return {required, dataReady, languages, music, ...(resourceFiles?{resourceFiles}:{})};
  }

  async function supplement(game: GameId, version: GameVersion, files: readonly File[], signal?: AbortSignal,
    onProgress?: (value: PreparationProgress) => void, base?: InstalledPackageGeneration) {
    const task=version === 'original' ? acquisition.getOriginalMusicTask(game) : undefined;
    // Follow this conversion through its final track commit. Reading the
    // store after the wait could pick up another tab's replacement.
    const progress = task?.getSnapshot();
    if (task && progress && !progress.done && (!base || progress.generation?.id === base.id)) {
      await (signal ? waitWithAbort(task.done, signal) : task.done);
      base = task.getSnapshot().generation ?? base;
    }
    const current = base ?? (await acquisition.readCurrent(game,{gameVersion:version})).generation;
    if (!current) throw Error(t('installResources.dataFirst'));
    const wavs = files.filter(file => /\.wav$/i.test(file.name));
    if (wavs.length) {
      const limits = retailArchiveLimits(game);
      if (wavs.some(file => file.size <= 0 || file.size > limits[file.name.toLowerCase()])) throw Error(t('package.invalidDataSize'));
      const otherFiles = files.filter(file => !/\.wav$/i.test(file.name));
      const names = new Set(otherFiles.map(file => file.name.toLowerCase()));
      const {encodeRetailWavs} = await import('./retail-package');
      const tracks = await encodeRetailWavs(wavs.filter(file => !names.has(file.name.toLowerCase().replace(/\.wav$/, '.ogg'))), signal, track => {
        onProgress?.({stage:'package', message:t('package.originalEncoding', {...track, completed:track.completed+1}),
          completed:track.completed, total:track.total});
      });
      files = [...otherFiles, ...tracks];
    }
    const descriptor: PackageDescriptor = structuredClone(current.descriptor), payloads = new Map<string,Blob>();
    for (const file of files) {
      checkPreparationAbort(signal);
      if (file.size<=0 || file.size>64*1024*1024) throw Error(t('package.invalidDataSize'));
      let target: string | undefined, language: string | undefined, newId: string | undefined, newSource: string | undefined;
      if (/\.(ttc|ttf|otf)$/i.test(file.name)) {
        if (!['msgothic.ttc','unifont.otf'].includes(file.name.toLowerCase()) ||
          !['ttcf','OTTO','\0\x01\0\0','true'].includes(await file.slice(0,4).text())) throw Error(t('installResources.invalidFile',{name:file.name}));
        target='/'+file.name.toLowerCase();
      } else if (/\.ogg$/i.test(file.name)) {
        if (await file.slice(0,4).text()!=='OggS') throw Error(t('installResources.invalidFile',{name:file.name}));
        const name=file.name.toLowerCase();
        const id=runtimeOggFileIds(descriptor).find(id=>descriptor.files[id].target.split('/').at(-1)===name);
        if (id) target=descriptor.files[id].target;
        else if (game==='th06' && version==='original' && th06MusicFile(name)) {
          newId='ogg:'+name;
          target=`${PRODUCT_GAMES.th06.package.musicMounts.ogg}/${name}`;
        } else if (game==='th128' && descriptor.runtimeRequirement?.retailVorbis===1 && Object.hasOwn(retailArchiveLimits(game),name)) {
          newId='ogg:'+name;
          newSource='games/th128/music/ogg/'+name;
          target='/music/'+name;
        } else throw Error(t('installResources.invalidFile',{name:file.name}));
      } else if (game === 'th128' && /^lang_(ja|zh-hans|en)\.zip$/i.test(file.name)) {
        const filename = file.name.toLowerCase();
        const {parseOriginalZip} = await import('./retail-input-archive');
        const entries = await parseOriginalZip(file);
        const index = entries?.get('runtime-assets.json');
        if (!index || index.uncompressedSize > 8 * 1024 * 1024) throw Error(t('installResources.invalidFile',{name:file.name}));
        const map = JSON.parse(await (await readOriginalZipEntry(file, index, signal)).text());
        const variant = filename === 'lang_ja.zip' ? 'ja' : filename === 'lang_en.zip' ? 'en' : 'zh';
        if (map.schema !== 'th128-dat-resource-map/1' || map.dataLayout !== descriptor.runtimeRequirement?.dataLayout ||
            map.dataFile !== 'game-data' || map.variant !== variant || !map.raw || !map.resources ||
            !Object.keys(map.resources).length) throw Error(t('installResources.invalidFile',{name:file.name}));
        language = variant === 'ja' ? 'ja' : filename.slice(0,-4);
        target = '/__eagler/language/' + filename;
      } else if (/\.zip$/i.test(file.name)) {
        const entries=await parseStoredZip(file), content: Record<string,Uint8Array>={};
        if (entries.size>4096 || [...entries.values()].reduce((sum,entry)=>sum+entry.uncompressedSize,0)>64*1024*1024)
          throw Error(t('package.invalidDataSize'));
        for (const [name,entry] of entries) {checkPreparationAbort(signal); content[name]=await readStoredZipEntry(file,entry);}
        const manifest=JSON.parse(new TextDecoder().decode(content['manifest.json']));
        const validated=validateStaticLanguagePackEntries(content,{game,language:manifest.language});
        language=validated.manifest.language;
        target=`/language-packs/${language}.zip`;
      } else throw Error(t('installResources.invalidFile',{name:file.name}));
      const hash=await sha256Hex(file);
      const id=Object.keys(descriptor.files).find(id=>descriptor.files[id].target===target) ?? newId ?? (game==='th128' && language ? 'language:'+language : undefined) ?? `local-${hash.slice(0,24)}`;
      const source=descriptor.files[id]?.source ?? newSource ?? (target.startsWith('/__eagler/language/') ? 'games/'+game+'/language/'+file.name.toLowerCase() : file.name);
      descriptor.files[id]={revision:hash,source,target,bytes:file.size,sha256:hash};
      payloads.set(id,file);
      if (language) {
        descriptor.components.language ??= {type:'language',entries:[]};
        const component=descriptor.components.language;
        component.entries=[...(component.entries ?? []).filter(entry=>entry.id!==language),{id:language,file:id}];
      } else if (target.endsWith('.ogg')) {
        descriptor.components.ogg ??= {type:'ogg',files:[]};
        const component=descriptor.components.ogg;
        component.files=[...new Set([...(component.files??[]),id])];
      } else descriptor.base.files=[...new Set([...descriptor.base.files,id])];
    }
    const result=await installPackageFromAcquisition({descriptor,source:'local',reuseCurrent:true,
      expectedGenerationId:current.id,signal,desiredFileIds:[...Object.keys(current.files),...payloads.keys()],
      acquire:async(id:string)=>payloads.get(id)??null});
    await acquisition.refreshInstalled(game); return result.generation;
  }

  async function importFiles(game: GameId, version: GameVersion, files: readonly File[], signal?: AbortSignal, archivePassword?: string, onProgress?: (value: PreparationProgress) => void) {
    if (!files.length) return;
    // A standalone language ZIP has its own manifest. Game Package and retail
    // archives continue through the established package/archive validators.
    const extras: File[]=[], data:File[]=[];
    for (const file of files) {
      checkPreparationAbort(signal);
      let language=game==='th128' && /^lang_(ja|zh-hans|en)\.zip$/i.test(file.name);
      if (!language && /\.zip$/i.test(file.name) && file.size<=64*1024*1024) {
        const {parseOriginalZip}=await import('./retail-input-archive');
        const entries=await parseOriginalZip(file); const entry=entries?.get('manifest.json');
        if (entry && entry.uncompressedSize<=1024*1024) {
          try {language=JSON.parse(new TextDecoder().decode(await readStoredZipEntry(file,entry))).schema==='eagler-touhou/thcrap-static-pack/1';} catch {}
        }
      }
      const th06Wav = game==='th06' && version==='original' && /\.wav$/i.test(file.name) && th06MusicFile(file.name);
      (language || th06Wav || /\.(ttc|otf|ttf|ogg)$/i.test(file.name) ? extras : data).push(file);
    }
    let imported: InstalledPackageGeneration | undefined;
    if (data.length) {
      const original = acquisition.originalFileNames(game, version).length > 0 &&
        await (await import('./retail-input-archive')).isOriginalGameSelection(data);
      checkPreparationAbort(signal);
      if (original) {
        if (game==='th06' && data.length===1) {
          const {expandRetailInputs,releaseRetailInputs}=await import('./retail-input-archive');
          const limits=retailArchiveLimits(game);
          const tracks=await expandRetailInputs(data,limits,archivePassword??'',signal,Object.keys(limits).filter(th06MusicFile));
          try {
            if (tracks.length) {
              await supplement(game,version,[...extras,...tracks.map(track=>new File([track],track.name))],signal,onProgress);
              return acquisition.readCurrent(game,{gameVersion:version});
            }
          } finally {await releaseRetailInputs(tracks);}
        }
        const resources = extras.filter(file => /\.(ttc|otf|ttf|ogg|wav)$/i.test(file.name));
        imported = await acquisition.importFiles(game, [...data, ...resources], {gameVersion: version, signal, archivePassword, onProgress});
        for (const file of resources) extras.splice(extras.indexOf(file), 1);
      } else imported = await acquisition.importFiles(game, data, {gameVersion: version, signal, archivePassword, onProgress});
    }
    // A ZIP can declare a different edition. Its companion files belong to
    // that exact installation even if another tab has since replaced it.
    const edition = imported ? descriptorGameVersion(imported.descriptor) : version;
    if (extras.length) await supplement(game,edition,extras,signal,onProgress,imported);
    return acquisition.readCurrent(game,{gameVersion:edition});
  }

  async function download(job: GameDownload, options: DownloadRun, packageFetch: typeof fetch) {
    const {game,version}=job, {signal}=options;
    const product=PRODUCT_GAMES[game];
    const required='requiredShared' in product?product.requiredShared:['/msgothic.ttc','/unifont.otf'];
    const hasFont=(item: InstalledPackageGeneration,target: string)=>item.descriptor.base.files.some(id=>
      item.descriptor.files[id].target===target && item.files[id]?.objectId);
    // A local conversion owns this generation until it finishes. Installing
    // remote optional files concurrently would race its next track commit.
    const localMusic=version==='original'?acquisition.getOriginalMusicTask(game):undefined;
    const converting=localMusic?.getSnapshot();
    if (converting?.generation && !converting.done) {
      const current=(await acquisition.readCurrent(game,{gameVersion:version})).generation;
      if (current?.descriptor.revision===converting.generation.descriptor.revision && required.every(target=>hasFont(current,target))) {
        // Language packs use their own cache. They can finish while the local
        // soundtrack retains exclusive ownership of Package Store commits.
        options.onRequiredReady?.();
        await prepareLanguages(job,current,signal,packageFetch);
        return;
      }
    }
    if (localMusic && !localMusic.getSnapshot().done) await waitWithAbort(localMusic.done,signal);
    checkPreparationAbort(signal);
    const installed=(await acquisition.readCurrent(game,{gameVersion:version})).generation;
    if(installed)await acquisition.reuseSharedFonts?.(installed,required,signal);
    const language=job.languages?.[0] ?? (game==='th128' && installed ? th128MountedLanguage(installed) : undefined) ?? 'ja';
    const result=await acquisition.acquire({productId:game,gameVersion:version,music:'none',language,signal,
      onPackageTotals:options.onTotals,packageFetch});
    if (result.kind!=='managed') throw Error(t('package.unavailable'));
    let generation=result.generation;
    const publication=await acquisition.getPublication(version,signal);
    const hostManifest=acquisition.getMetadata().siteManifest;
    const fonts:File[]=[];
    for (const target of required) {
      if (hasFont(generation,target)) continue;
      const path=(target==='/msgothic.ttc'?hostManifest?.shared.vanillaFont:hostManifest?.shared.unicodeFont) ??
        (hostManifest?.shared.resourceMode==='external'?'shared'+target:undefined);
      if (hostManifest?.shared.resourceMode==='import' || !path) throw Error(t('package.missingRequiredResource',{resource:target.slice(1)}));
      const response=await packageFetch(new URL(path,baseUrl),{signal,cache:'reload'});
      if (!response.ok) throw Error(`${target}: HTTP ${response.status}`);
      fonts.push(new File([await response.blob()],target.slice(1)));
    }
    if (fonts.length) {
      try {
        generation=await supplement(game,version,fonts,signal,undefined,generation);
      } catch (error) {
        checkPreparationAbort(signal);
        // A local import can finish the same selection while fonts are in
        // flight. Only accept it for the original DATA and the entire job.
        const latest=(await acquisition.readCurrent(game,{gameVersion:version})).generation;
        const ids=gameDataFileIds(generation.descriptor);
        if (!latest || latest.id===generation.id || latest.descriptor.revision!==generation.descriptor.revision ||
            latest.descriptor.runtimeRequirement?.dataLayout!==generation.descriptor.runtimeRequirement?.dataLayout ||
            !ids.length || ids.some(id=>!generation.files[id]?.objectId || generation.files[id].objectId!==latest.files[id]?.objectId) ||
            !required.every(target=>hasFont(latest,target)) || !installationReady(job,await plan(game,version,signal))) throw error;
        await acquisition.refreshInstalled(game);
        if ((await acquisition.readCurrent(game,{gameVersion:version})).generation?.id!==latest.id) throw error;
        checkPreparationAbort(signal);
        options.onRequiredReady?.();
        return 'already-installed' as const;
      }
    }
    if (job.music && isTh075Resources(generation) && !runtimeOggFileIds(generation.descriptor).length)
      generation=await declareHostedOgg(generation,acquisition,t,signal,packageFetch);
    await acquisition.refreshInstalled(game);
    options.onRequiredReady?.();
    const musicTotals=(ids:readonly string[])=>{
      const all=[...new Set([...Object.keys(generation.files),...ids])],descriptor=generation.descriptor;
      const totalBytes=all.every(id=>Number.isSafeInteger(descriptor.files[id]?.bytes))?all.reduce((sum,id)=>sum+descriptor.files[id].bytes!,0):null;
      return(value:Parameters<DownloadRun['onTotals']>[0])=>options.onTotals({...value,total:all.length,totalBytes});
    };
    const demandMusic=usesOnDemandOgg(generation) && !originalResourcesRequireImport(hostManifest,game);
    if (job.music && !demandMusic && !('embeddedOgg' in PRODUCT_GAMES[game].musicRuntime && PRODUCT_GAMES[game].musicRuntime.embeddedOgg)) {
      let ids=runtimeOggFileIds(generation.descriptor);
      if (originalResourcesRequireImport(hostManifest, game) && (!ids.length || ids.some(id=>!generation.files[id]?.objectId)))
        throw Error(t('installResources.musicMissing'));
      if (ids.length && ids.some(id=>!generation.files[id]?.objectId) &&
        publication.catalog?.games[game]?.revision===generation.descriptor.revision) {
        const totals=musicTotals(ids),verifier=reuseVerifiedPackageObjects(generation);
        for(const id of ids.filter(id=>!generation.files[id]?.objectId)){
          const installed=await acquisition.installPublished(game,{...publication,gameVersion:version,signal,
            addFileIds:[id],preferredLanguage:language,preserveLocalSource:true,expectedGenerationId:generation.id,fetchImpl:packageFetch,onTotals:totals,verifyObject:verifier.verify});
          generation=installed.generation;verifier.remember(generation);
        }
      }
      else if ((!ids.length || ids.some(id=>!generation.files[id]?.objectId)) && hostManifest?.shared.resourceMode!=='import') {
        generation=await declareHostedOgg(generation,acquisition,t,signal,packageFetch);ids=runtimeOggFileIds(generation.descriptor);
        const totals=musicTotals(ids),verifier=reuseVerifiedPackageObjects(generation);
        for(const id of ids.filter(id=>!generation.files[id]?.objectId)){
          const installed=await installHostedOgg(generation,[id],{...acquisition,getPackageFetch:()=>packageFetch},t,{signal,onTotals:totals,verifyObject:verifier.verify});
          generation=installed.generation;verifier.remember(generation);
        }
      }
      if (!ids.length || ids.some(id=>!generation.files[id]?.objectId)) throw Error(t('installResources.musicMissing'));
    }
    await prepareLanguages(job,generation,signal,packageFetch);
    await acquisition.refreshInstalled(game);
  }
  async function prepareLanguages({game,languages}:GameDownload, generation:InstalledPackageGeneration, signal:AbortSignal, packageFetch:typeof fetch) {
    checkPreparationAbort(signal);
    const host=acquisition.getMetadata().siteManifest?.games[game];
    const catalog=buildLanguageCatalog({languageOptions:host?.languageOptions,legacyLanguages:host?.languages,generation,translate:t,priority:languagePriority});
    if (game==='th128' && host?.th128LanguagePacks) {
      for (const language of languages?.length ? languages : ['ja']) {
        const pack = await prepareTh128CloudLanguage({packs:host.th128LanguagePacks, multiplayer:false, language,
          baseUrl, fetchImpl:packageFetch, signal, translate:t});
        if (pack.id!==language) throw Error(t('installResources.languageMissing',{language}));
      }
      return;
    }
    if (game==='th128' && languages?.length && languages.some(id=>!generation.descriptor.components.language?.entries?.some(
      entry=>entry.id===id && !!generation.files[entry.file]?.objectId))) {
      const publication=await acquisition.getPublication('original',signal);
      if (publication.catalog?.games[game]?.revision===generation.descriptor.revision) {
        const installed=await acquisition.installPublished(game,{...publication,gameVersion:'original',expectedGenerationId:generation.id,
          selectedComponentEntries:{language:[...languages]},fetchImpl:packageFetch,signal});
        generation=installed.generation;
      }
    }
    for (const language of languages??[]) {
      if (game==='th128' && generation.descriptor.components.language?.entries?.some(entry=>entry.id===language && generation.files[entry.file]?.objectId)) continue;
      const entry=catalog.find(entry=>entry.id===language);
      if (!entry?.pack && !entry?.packageObjectId) throw Error(t('installResources.languageMissing',{language}));
      await prepareLanguagePack({game,entry:entry!,baseUrl,signal,translate:t,fetchImpl:packageFetch});
    }
  }
  async function remove(game:GameId,version:GameVersion,resourceId?:string) {
    if (version==='original') await acquisition.stopOriginalMusic(game);
    const {generation:current,installation}=await acquisition.readCurrent(game,{gameVersion:version});
    if (current && (!resourceId || resourceId==='data')) await uninstallPackage(game,{gameVersion:version,expectedGenerationId:current.id});
    else if (current) {
      const descriptor=structuredClone(current.descriptor);
      const removed=new Set(resourceId==='music'?runtimeOggFileIds(descriptor):Object.keys(descriptor.files).filter(id=>
        descriptor.files[id].target===resourceId || descriptor.components.language?.entries?.some(entry=>entry.id===resourceId && entry.file===id)));
      descriptor.base.files=descriptor.base.files.filter(id=>!removed.has(id));
      await installPackageFromAcquisition({descriptor,source:installation?.source??'local',reuseCurrent:true,expectedGenerationId:current.id,
        desiredFileIds:Object.keys(current.files).filter(id=>!removed.has(id)),acquire:async()=>null});
    }
    const cache=await globalThis.caches?.open('eagler-touhou-language-packs-v1');
    if (cache) for(const key of await cache.keys()) {
      const prefix=`/__eagler-language/${game}/`;
      if (new URL(key.url).pathname.includes(prefix) && (!resourceId || resourceId==='data' || new URL(key.url).pathname.includes(prefix+resourceId+'/'))) await cache.delete(key);
    }
    await acquisition.refreshInstalled(game);
    await garbageCollectPackageStore();
  }
  /** Selection policy belongs to the download UI; storage stays in the shared installer. */
  async function downloadResources(game:'th075',version:GameVersion,fileIds:readonly string[],options:{signal?:AbortSignal;onTotals?:PackageInstallTotalsListener;onProgress?:(progress:PackageInstallProgress)=>void}={}) {
    const {signal}=options;
    const original=acquisition.getOriginalMusicTask(game);
    if(original&&!original.getSnapshot().done){if(signal)await waitWithAbort(original.done,signal);else await original.done;}
    let current=await acquisition.readCurrent(game,{gameVersion:version});
    if(!isTh075Resources(current.generation)){
      await acquisition.acquire({productId:game,gameVersion:version,music:'none',language:'ja',signal});
      current=await acquisition.readCurrent(game,{gameVersion:version});
    }
    const generation=current.generation;
    if(!generation||!isTh075Resources(generation))throw Error('th075 independent resources are unavailable');
    const allowed=new Set(Object.entries(generation.descriptor.files).filter(([,file])=>/^\/(?:resources|music)\//.test(file.target)).map(([id])=>id));
    if(fileIds.some(id=>!allowed.has(id)))throw Error('Unknown th075 resource selection');
    const fetchImpl=acquisition.getPackageFetch(game);
    const installed=await installPackageFromAcquisition({descriptor:generation.descriptor,source:current.installation?.source||'remote',
      expectedGenerationId:generation.id,reuseCurrent:true,desiredFileIds:[...new Set([...Object.keys(generation.files),...fileIds])],...options,
      acquire:async(_id,file)=>{
        if(originalResourcesRequireImport(acquisition.getMetadata().siteManifest,game))throw Error(t('package.importServerNoFiles'));
        return fetchPackageFile(file,baseUrl,{fetchImpl,signal});
      }});
    await acquisition.refreshInstalled(game);return installed.generation;
  }
  return {plan,importFiles,download,downloadResources,remove};
}
export type GameInstallation = ReturnType<typeof createGameInstallation>;
