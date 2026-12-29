import fs from 'node:fs';
import assert from 'node:assert/strict';
import {mountWebInput} from '../../../../ports/th128/site/runtime/web-input.mjs';
import {environment} from './surface.mjs';
export const source=fs.readFileSync(new URL('../../../../ports/th128/site/play.mjs',import.meta.url),'utf8');
export function functionSource(name){
 const start=source.indexOf('function '+name+'(');assert(start>=0,'Missing production function '+name);
 const open=source.indexOf('{',start);let depth=0,quote=null,escape=false,line=false,block=false;
 for(let i=open;i<source.length;i++){const c=source[i],n=source[i+1];
  if(line){if(c==='\n')line=false;continue;}if(block){if(c==='*'&&n==='/'){block=false;i++;}continue;}
  if(quote){if(escape){escape=false;continue;}if(c==='\\'){escape=true;continue;}if(c===quote)quote=null;continue;}
  if(c==='/'&&n==='/'){line=true;i++;continue;}if(c==='/'&&n==='*'){block=true;i++;continue;}
  if(c==='"'||c==="'"||c==='\x60'){quote=c;continue;}
  if(c==='{')depth++;else if(c==='}'&&--depth===0)return source.slice(start,i+1);
 }
 throw Error('Unterminated '+name);
}
export function bootPlay({worldMode=true,capability=true,practiceMenu=null}={}){
 const env=environment(),receipts=[],menus=[],postrun=[],pause=[];
 const state={worldMode,shotMode:true,active:true,paused:false,handoff:false,pressed:new Set(),action:1,stageSelection:{stage:1},controller:null,
  module:{_th128_world_input(held,pressed,released){receipts.push([held,pressed,released]);return 1;},UTF8ToString:x=>x},audio:null};
 const menu={page:'main',launchId:1,pauseOpen:false,fault:false,launching:false,audioUnlocked:true},suppressedKeys=new Set();
 const binding=source.match(/^const movementKeys=new Map\((.*)\);$/m);assert(binding,'Missing production world key map');
 const movementKeys=new Function(`return new Map(${binding[1]})`)();
 const find=s=>s==='#game'||s==='#gameViewport'?env.canvas:{hidden:true,style:{}};
 const openPauseMenu=()=>{pause.push('pause');menu.pauseOpen=true;state.paused=true;state.nativePause={held:0,pressed:0,keyUp:code=>pause.push(['up',code]),releaseKeys(){this.held=this.pressed=0;},suspend:async()=>{},canStepPresentation:()=>false};};
 const context={...env,state,menu,practiceMenu,thpracToolsPanel:null,suppressedKeys,movementKeys,perfectFreezeXBit:2,mountWebInput,find,HTMLSelectElement:class {},HTMLInputElement:class {},
  thpracUi:null,thpracUiFailed:false,routeThpracPointer:()=>false,cancelThpracPointer(){},disposeThpracUi(){practiceMenu?.dispose();},
  getPageLaunchContext:()=>null,launcherContext:null,localConfig:null,titleDemoClock:{reset(){}},flowCapabilities:()=>({perfectFreezeNormalEmptyLasers:capability}),status(){},clock:{reset(){}},
  thpracLogicClock:{reset(){}},originalMenuClock:{reset(){}},originalPresentationFPS:{reset(){}},resetHighFrameratePresentation(){},openPauseMenu,
  error(){},handleFaultKey:code=>menus.push(['fault',code]),handlePauseKey:code=>menus.push(['pause',code]),handleMenuKey:code=>menus.push(['menu',code]),
  unlockMenuAudio(){},nativePageNames:['main','difficulty','route','replay','options'],handleNativeTitleKey:code=>menus.push(['native',code]),
  resumeTitlePause(){state.paused=false;},resumeNormalPostrun(){},pauseNormalPostrun(){},pauseOriginalEnding(){},
  cancelLaunch(){++menu.launchId;menu.launching=false;},
  stopOwnedReplayToList(){},cancelOriginalEnding(){},stopAudio(){},document:env.document,window:env.window};
 const start=source.indexOf("window.addEventListener('keydown',event=>{"),end=source.indexOf('\nasync function present(',start);
 assert(start>=0&&end>start);
 const functions=['worldMovementInput','supportsPerfectFreezeX','gameplayXHeld','gameplayXPress','gameplayXRelease','gameplayInputMask','installWebInput','handleThpracToolKey'];
 const code=functions.map(functionSource).join('\n')+'\n'+source.slice(start,end);
 const names=Object.keys(context),make=new Function(...names,code+'\nreturn {installWebInput,loseFocus,waitForBackgroundAudio};');
 const api=make(...names.map(n=>context[n]));api.installWebInput();
 const input=state.webInput;assert(input,'production install must own the touch layer');
 input.configureTouch({touchEnabled:true,touchFocusMode:'hold-button'});input.touchControls({fireEnabled:false});
 const ids={shot:'touchFunction',freeze:'touchBomb',focus:'touchFocus',pause:'touchEscape',back:'touchBomb'};
 const button=action=>env.find(input.layer,'id',ids[action]),pad=env.find(input.layer,'id','touchDirectSurface');
 return {...env,state,menu,receipts,menus,postrun,pause,input,button,pad,loseFocus:api.loseFocus,waitForBackgroundAudio:api.waitForBackgroundAudio,suppressedKeys};
}
