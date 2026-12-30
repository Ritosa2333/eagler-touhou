import {multiplayerProductIdForGame} from './product-catalog.mjs';

// A program owns its arguments. Packaging chooses a subset of these programs
// and supplies its own build inputs (source directory, image and touch host).
function pair(game, single, multiplayer = single) {
  return [
    {game, target:game, room:'none', launch:single},
    {game, target:game+'-mp', room:'required', launch:multiplayer},
  ];
}

const disk = {vsync:true, desktopTouch:true, replayFile:true};
const diskRoom = {vsync:true, desktopTouch:true, replay:false};
const callback = {hitbox:true, limit60:true, vsync:true, desktopTouch:true, resourceComponents:true};
const display = {limit60:true, vsync:true, pixelPerfect:true};
const pixel = {hitbox:true, ...display};
const adaptive = {practice:true, hitbox:true, adaptivePacing:true, ...display};
const oggRoom = {...pixel, oggFull:true, desktopTouch:true};
const components = {desktopTouch:true, resourceComponents:true};
const scaled = {hitbox:true, vsync:true, pixelPerfect:true, renderScale:true, ...components};
const tables = {renderScale:true, ...components, nativeTables:true, highRefresh:true, fullMusic:true};
const embedded = {hitbox:true, vsync:true, pixelPerfect:true, ...components, embeddedMusic:true};
const paced = {firstStage:1, lastStage:7, timing:'paced'};
const uncapped = {...paced, timing:'uncapped'};

export const sharedNativePrograms = [
  ...pair('th01', disk, diskRoom),
  ...pair('th02', {hitbox:true, ...disk}, {hitbox:true, ...diskRoom}),
  ...pair('th03', {hitbox:true, ...disk}, disk),
  ...pair('th04', {vsync:true, pc98Disks:true, replay:false}),
  ...pair('th06', callback),
  ...pair('th07', callback),
  ...pair('th08', {...adaptive, oggFull:true, desktopTouch:true,
    replay:{firstStage:0, lastStage:8, timing:'paced'}}, oggRoom),
  {game:'th09', target:'th09', room:'optional', launch:{hitbox:true, vsync:true, pixelPerfect:true}},
  ...pair('th10', {...adaptive, inputLatency:true, oggFull:true, desktopTouch:true, replay:uncapped}, oggRoom),
  ...pair('th11', {...adaptive, ...components, replay:uncapped}, {...pixel, ...components}),
  ...pair('th12', {...adaptive, ...tables, replayFileName:true, replay:paced}, {...pixel, ...tables}),
  ...pair('th13', {...embedded, replay:paced}, embedded),
  {game:'th143', target:'th143', room:'none', launch:callback},
  ...pair('th15', {practice:true, ...scaled, replay:paced}, scaled),
  {game:'th16', target:'th16', room:'none', launch:{vsync:true, pixelPerfect:true, renderScale:true, ...components, replay:paced}},
  ...pair('th17', {...scaled, replay:paced}, scaled),
  ...pair('th19', {vsync:true, pixelPerfect:true, ...components}),
  {game:'th20', target:'th20', room:'none', launch:{vsync:true, ...components}},
];

// Desktop-only executables use the shared argument contract without declaring
// an APK library. Both the Flutter catalog and the installed host check use it.
const desktop = [
  {game:'th128', target:'th128', room:'none', launch:{vsync:true, desktopTouch:true, replay:false}},
  {game:'th14', target:'th14', room:'none', launch:{resourceComponents:true, replay:{timing:'paced'}}},
  {game:'th14', target:'th14-mp', room:'required', launch:{resourceComponents:true, replay:{timing:'paced'}}},
];

export function nativeLaunchProfiles(id, multiplayer) {
  const nativeLaunch = {}, desktopLaunch = {};
  for (const [runtimes, result] of [[sharedNativePrograms, nativeLaunch], [desktop, desktopLaunch]]) {
    for (const {game, target, room, launch} of runtimes) {
      if (game !== id) continue;
      if (!['required','optional','none'].includes(room)) throw new Error('Unknown room policy for ' + id);
      const product = room === 'none' ? id : multiplayerProductIdForGame(id);
      if (!product) throw new Error('Missing multiplayer product for ' + id);
      const profile = {
        product,
        target,
        flags:Object.keys(launch).filter(key => launch[key] === true),
        ...(launch.replay === false && {supportsReplay:false}),
        ...(launch.replay && {replayTiming:launch.replay.timing}),
      };
      for (const mode of ['single','multiplayer']) {
        if (mode === 'single' ? room === 'required' : !multiplayer || room === 'none') continue;
        if (nativeLaunch[mode] || desktopLaunch[mode])
          throw new Error('Conflicting native launch profiles for ' + id + ' ' + mode);
        result[mode] = profile;
      }
    }
  }
  return {
    ...(Object.keys(nativeLaunch).length && {nativeLaunch}),
    ...(Object.keys(desktopLaunch).length && {desktopLaunch}),
  };
}
