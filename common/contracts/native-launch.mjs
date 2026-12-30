import {multiplayerProductIdForGame} from './product-catalog.mjs';
import android from '../android/assets/android-runtimes.json' with {type:'json'};

// Desktop-only executables use the shared argument contract without declaring
// an APK library. Both the Flutter catalog and the installed host check use it.
const desktop = [
  {game:'th128', target:'th128', room:'none', launch:{vsync:true, desktopTouch:true, replay:false}},
  {game:'th14', target:'th14', room:'none', launch:{resourceComponents:true, replay:{timing:'paced'}}},
  {game:'th14', target:'th14-mp', room:'required', launch:{resourceComponents:true, replay:{timing:'paced'}}},
];

export function nativeLaunchProfiles(id, multiplayer) {
  const nativeLaunch = {}, desktopLaunch = {};
  for (const [runtimes, result] of [[Object.values(android.runtimes), nativeLaunch], [desktop, desktopLaunch]]) {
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
