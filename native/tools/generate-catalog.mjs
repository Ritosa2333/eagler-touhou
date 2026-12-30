import {copyFile,mkdir,readFile,writeFile} from 'node:fs/promises';
import {nativeLaunchProfiles} from '../../common/contracts/native-launch.mjs';
import {pc98DiskPaths} from '../../launcher/lib/pc98-disk-blocks.mjs';
import {PRODUCT_GAMES,PRODUCT_IDS,gameIdForProduct,isMultiplayerProductId,multiplayerInputTimingPolicy,productEnabledForBuild} from '../../common/contracts/product-catalog.mjs';
import {bookGameShortTitle} from '../../launcher/app/components/launcher/products.ts';
import {createKeyboardPreferences} from '../../launcher/src/launcher/keyboard-preferences.mts';
import {defaultGamepadProfile} from '../../launcher/src/launcher/gamepad-mapping.mts';
import {roomLoadoutFieldConfig} from '../../launcher/app/models/room-loadout-fields.ts';
import messageKeys from '../../launcher/messages/keys.json' with {type:'json'};
import zh from '../../launcher/messages/zh-CN.json' with {type:'json'};
import en from '../../launcher/messages/en.json' with {type:'json'};
import ja from '../../launcher/messages/ja.json' with {type:'json'};
import {localKeyboardPreset} from '../../launcher/src/launcher/th09-local-input.mts';
import {touchLayoutControlMeta,touchLayoutScaleMin,touchLayoutScaleMax} from '../../launcher/src/launcher/touch-layout-model.mts';
import {replayStorageLocation} from '../../launcher/src/launcher/replay-storage-policy.mts';

const [source] = process.argv.slice(2);
if (!source) throw new Error('Usage: bun native/tools/generate-catalog.mjs <site-manifest.json> | --refresh-launch');
const directory=new URL('../assets/',import.meta.url);
const gameCatalog=new URL('game_catalog.json',directory);

// Reuse the room's field order, localized labels and flat Relay indices.
function roomLoadouts(id) {
  const config=PRODUCT_GAMES[id].multiplayer;
  if (!config || config.inGameSelection || config.inGameCharacterSelection || config.loadouts.length<2) return;
  const {loadouts,loadoutFields}=roomLoadoutFieldConfig(id,config);
  const fields=loadoutFields??[{
    labelKey:loadouts.every(row=>row.character===loadouts[0].character)?'multiplayer.shotType':'multiplayer.character',
  }];
  const localized=render=>Object.fromEntries(Object.entries({'zh-CN':zh,en,ja}).map(([locale,messages])=>[
    locale,render(key=>{
      const entry=messageKeys[key], value=messages[entry?.id];
      if (!entry || entry.params.length || typeof value!=='string') throw new Error('Missing literal '+locale+'/'+key);
      return value;
    }),
  ]));
  return fields.map((field,i)=>{
    const options=loadouts.map((row,index)=>row.selection?.[i]??{value:index,labelKey:row.labelKey});
    return {
      title:localized(t=>t(field.labelKey)),
      values:options.map(option=>option.value),
      labels:localized(t=>options.map(({value,labelKey})=>
        (field.lettered?'['+String.fromCharCode(65+value)+'] ':'')+t(labelKey))),
    };
  });
}

// A host update must leave the selected release, DATA identities, covers and
// player-facing product availability unchanged.
if (source==='--refresh-launch') {
  const catalog=JSON.parse(await readFile(gameCatalog,'utf8'));
  for (const {id,multiplayer,settings,multiplayerRules} of catalog) {
    if (multiplayerRules) multiplayerRules.loadoutFields=roomLoadouts(id);
    const profiles=nativeLaunchProfiles(id,multiplayer);
    for (const key of ['nativeLaunch','desktopLaunch']) {
      if (profiles[key]) settings[key]=profiles[key];
      else delete settings[key];
    }
  }
  await writeFile(gameCatalog,JSON.stringify(catalog,null,2)+'\n');
  process.exit(0);
}
const manifest=JSON.parse(await readFile(source,'utf8'));
const products=PRODUCT_IDS.filter(id=>productEnabledForBuild(id,manifest.shared.testBuild===true));
const available=products.filter(id=>{
  const game=manifest.games[gameIdForProduct(id)];
  return game&&(!isMultiplayerProductId(id)||typeof game.multiplayerRuntime==='string'&&game.multiplayerRuntime);
});
const games=available.filter(id=>!isMultiplayerProductId(id)).map(id=>{
  const game=PRODUCT_GAMES[id];
  const number=Number(game.number);
  const published=manifest.games[id];
  const languages=(published.languageOptions??[]).map(({id,title,pack})=>({id,title,bytes:pack?.bytes??0}));
  const features=Object.keys(game.features).filter(feature=>published.features?.[feature]??game.features[feature]);
  const music=[];
  const {path,bytes,sha256}=game.package.nativeArchive??published.gameData;
  const data={name:path.split('/').at(-1),bytes,sha256};
  if (game.package.nativePreparedArchive) data.prepared=game.package.nativePreparedArchive;
  const aliases=game.package.rawDataImport?.fileNames.filter(name=>name.toLowerCase()!==data.name.toLowerCase());
  if (aliases?.length) data.aliases=aliases;
  if (published.music?.ogg?.files?.length) {
    music.push('ogg-stream','ogg-full');
    if (game.musicRuntime?.sources?.includes('akyu')) music.push('ogg-akyu');
  }
  if (published.music?.midi?.supported || published.music?.midi?.files?.length) music.push('midi');
  const category=id==='hsob'||/^th[a-z]/i.test(id)?'doujin':
    Number.isInteger(number)&&number<=5?'pc98':
    game.inputProfile==='fighting'?'fighting':game.multiplayer?.gameplay==='versus'?'versus':
    Number.isInteger(number)?'windows':'spin-off';
  const filePolicy=product=>{
    const policy=replayStorageLocation(product);
    const mpExtensions=isMultiplayerProductId(product)?game.replay.nativeMultiplayerExtensions:undefined;
    return {namespace:policy.database.slice(1),prefix:policy.prefix,
      sharedExtensionSlot:policy.sharedExtensionSlot,
      slotPrefix:policy.prefix===game.replay.prefix?game.replay.slotPrefix:null,
      slots:game.replay.slots??0,
      filename:game.replay.naming==='filename',
      directory:game.replay.nativeDirectory,
      extensions:mpExtensions??game.replay.extensions??(product==='th12mp'?['rpy']:['rpy','rpyx']),
      legacyPrefix:product==='th15mp'?game.replay.prefix:null};
  };
  const mp=available.find(product=>isMultiplayerProductId(product)&&gameIdForProduct(product)===id);
  const profiles=nativeLaunchProfiles(id,!!mp);
  if (profiles.nativeLaunch?.single?.flags.includes('pc98Disks')) {
    // Show the playable file in the import dialog. The stripped DATA only
    // exists inside a package with the matching disk manifest.
    const split=published.gameData.pc98;
    const disks=pc98DiskPaths[id];
    if (!disks?.length) throw new Error('Missing disk declaration for '+id);
    data.pc98={disks,...(split && {base:{...data},manifestSha256:split.manifestSha256})};
    if (split) {
      data.bytes=split.archive.bytes;
      data.sha256=split.archive.sha256;
    }
  }
  const {rollback, measuredStartup, manualDelayLimit}=multiplayerInputTimingPolicy(game.multiplayer);
  const timing=game.multiplayer?.inputTiming
    ? {rollback, measuredStartup, runtimeTiming:game.multiplayer.inputTiming.runtimeTiming===true, manualDelayLimit}
    : null;
  const files={score:game.storage.scoreFile,hints:game.storage.hintFiles??[],
    saveArchive:id==='th15',languageScoped:id==='th10'||id==='th20',
    normal:filePolicy(id),multiplayer:mp?filePolicy(mp):null};
  return {id,number:game.number,title:game.title,subtitle:game.subtitle,category,artwork:id+'.webp',
    multiplayer:!!mp,shortTitle:bookGameShortTitle(id),
    ...(mp && { multiplayerRules: { product:mp, playerCounts:game.multiplayer.playerCounts,
      difficulties:game.multiplayer.difficulties, selectInGame:game.multiplayer.inGameSelection===true,
      challengeMode:game.multiplayer.gameplay==='cooperative'&&game.multiplayer.challengeMode!==false,
      ...(timing && {timing}), loadoutFields:roomLoadouts(id) } }),
    data,
    ...(game.package.maxImportBytes && {packageMaxBytes:game.package.maxImportBytes}),
    files,settings:{highRefresh:game.support.highRefreshRate===true,features,
      ...profiles,languages:data.pc98?[
        {id:'ja',title:'日本語',bytes:0}, {id:'lang_zh-hans',title:'简体中文',bytes:0},
      ]:languages,
      renderScales:game.renderScales??[],music:[...music,'none']}};
});
const nameOrder=new Map([...games].sort((a,b)=>a.title.localeCompare(b.title,'zh-CN')).map((game,index)=>[game.id,index]));
for(const game of games) game.nameOrder=nameOrder.get(game.id);
const covers=new URL('../assets/book-covers/',import.meta.url);
const webCovers=new URL('../../launcher/app/components/launcher/book-covers/',import.meta.url);
await mkdir(covers,{recursive:true});
await Promise.all(games.map(game=>copyFile(new URL(game.artwork,webCovers),new URL(game.artwork,covers))));
await writeFile(gameCatalog,JSON.stringify(games,null,2)+'\n');
const keyboardLayouts=Object.fromEntries([undefined,'th075','th19'].map(scope=>{
  const model=createKeyboardPreferences(null,scope);
  model.selectLayout('wasd');
  return [scope??'general',{actions:model.actionCodes,wasd:model.getSnapshot()}];
}));
await writeFile(new URL('keyboard_layouts.json',directory),JSON.stringify(keyboardLayouts,null,2)+'\n');
await writeFile(new URL('gamepad_defaults.json',directory),JSON.stringify(defaultGamepadProfile(true),null,2)+'\n');
const localInputs=Object.fromEntries(['original','wasd','arrows'].map(preset=>[
  preset,[0,1].map(seat=>localKeyboardPreset(seat,preset)),
]));
await writeFile(new URL('th09_local_inputs.json',directory),JSON.stringify(localInputs,null,2)+'\n');
const touchProfiles=Object.fromEntries(await Promise.all([
  ['shared','touch-layout'],['th075','touch-layout-fighting'],
].map(async ([scope,screen])=>{
  const profiles=await Promise.all([
    ['portrait','mobile'],['landscape','desktop'],
  ].map(async ([orientation,device])=>{
    const evidence = new URL('../docs/evidence/web/'+device+'-'+screen+'.json',import.meta.url);
    const {touchGeometry}=JSON.parse(await readFile(evidence,'utf8'));
    const controls=Object.fromEntries(Object.entries(touchGeometry.controls).map(([name,rect])=>{
      const scale=name==='bomb'&&scope==='shared'?1.5:1;
      return [name,{
        ...rect,width:rect.width/scale,height:rect.height/scale,scale,
        priority:touchLayoutControlMeta[name].priority,
      }];
    }));
    return [orientation,{...touchGeometry,controls}];
  }));
  return [scope,Object.fromEntries(profiles)];
})));
await writeFile(new URL('touch_layout_catalog.json',directory),JSON.stringify({
  profiles:touchProfiles,
  functionKeys:Object.fromEntries(Object.entries(PRODUCT_GAMES).flatMap(([id, game]) => {
    const action = game.touchFunction;
    return action ? [[id, {keyCode:action.key.keyCode, label:action.label, hold:action.mode === 'hold'}]] : [];
  })),
  minScale:touchLayoutScaleMin,maxScale:touchLayoutScaleMax,
},null,2)+'\n');
console.log(JSON.stringify({single:games.length,multiplayer:games.filter(game=>game.multiplayer).length}));
