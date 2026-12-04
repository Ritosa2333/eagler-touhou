// Game differences used by the account API, Relay and shared UI.
export const COMPETITIONS = Object.freeze({
  th03: Object.freeze({characterLabelPrefix:'multiplayer.character.th03_',characters:9, stateId:2, frameMs:1000*9328/526315, replayLimit:32*1024*1024, extension:'th03r'}),
  th075: Object.freeze({characterLabelPrefix:'multiplayer.character.th075_',characters:11, stateId:3, frameMs:1000/60, replayLimit:4*1024*1024, extension:'rep'}),
  th09: Object.freeze({characterLabelPrefix:'multiplayer.loadout.th09_',characters:16, stateId:1, frameMs:1000/60, replayLimit:1024*1024, extension:'rpy'}),
});
export const competitionGames = Object.freeze(Object.keys(COMPETITIONS));
export function isCompetition(game) {return Object.hasOwn(COMPETITIONS,game);}
export function competitionForProduct(product) {const game=String(product).replace(/mp(?:-.*)?$/,'');return isCompetition(game)?game:null;}
export function validCharacters(game,characters) {
  return isCompetition(game)&&Array.isArray(characters)&&characters.length===2&&characters.every(id=>Number.isInteger(id)&&id>=0&&id<COMPETITIONS[game].characters);
}
export function competitionPath(game,path,internal=false) {
  if(!isCompetition(game))throw Error('Unknown competition');
  return '/api/'+(internal?'internal/':'v1/')+game+'/'+path;
}
export function normalizeMatch(game,value) {
  if(!isCompetition(game)||!value||typeof value!=='object'||value.game!==undefined&&value.game!==game||value.version!==undefined&&value.version!==1)return null;
  const {start,frames,winner,characters}=value;
  if(!Number.isSafeInteger(start)||start<0||start>0xffffffff||!Number.isSafeInteger(frames)||frames<0||
    frames*COMPETITIONS[game].frameMs>3600000||start+frames>0xffffffff||
    winner!==undefined&&(!frames||winner!==0&&winner!==1)||characters!==undefined&&!validCharacters(game,characters))return null;
  return {version:1,game,start,frames,...(winner!==undefined?{winner}:{}),...(characters?{characters:[...characters]}:{})};
}
