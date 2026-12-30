import {updateKeyboardOwners} from './keyboard-owners.mjs';
import {acceptsPhysicalKeyDown,createKeyboardInputBridge} from './keyboard-input-bridge.mjs';

// Full browser keyboard boundary; gameplay bindings remain title-owned.
const names={escape:'Escape',esc:'Escape',backspace:'Backspace',tab:'Tab',enter:'Enter',
  shift:'Shift',control:'Control',alt:'Alt',meta:'Meta',os:'Meta',capslock:'CapsLock',
  numlock:'NumLock',scrolllock:'ScrollLock',pause:'Pause',printscreen:'PrintScreen',
  arrowup:'ArrowUp',arrowdown:'ArrowDown',arrowleft:'ArrowLeft',arrowright:'ArrowRight',
  home:'Home',end:'End',pageup:'PageUp',pagedown:'PageDown',insert:'Insert',delete:'Delete',
  contextmenu:'ContextMenu',' ':'Space','-':'Minus','=':'Equal','[':'BracketLeft',
  ']':'BracketRight',';':'Semicolon',"'":'Quote','`':'Backquote','\\':'Backslash',
  ',':'Comma','.':'Period','/':'Slash'};
const legacy={8:'Backspace',9:'Tab',13:'Enter',16:'Shift',17:'Control',18:'Alt',19:'Pause',
  20:'CapsLock',27:'Escape',32:'Space',33:'PageUp',34:'PageDown',35:'End',36:'Home',
  37:'ArrowLeft',38:'ArrowUp',39:'ArrowRight',40:'ArrowDown',44:'PrintScreen',45:'Insert',
  46:'Delete',91:'MetaLeft',92:'MetaRight',93:'ContextMenu',106:'NumpadMultiply',
  107:'NumpadAdd',109:'NumpadSubtract',110:'NumpadDecimal',111:'NumpadDivide',
  144:'NumLock',145:'ScrollLock',160:'ShiftLeft',161:'ShiftRight',162:'ControlLeft',
  163:'ControlRight',164:'AltLeft',165:'AltRight',186:'Semicolon',187:'Equal',188:'Comma',189:'Minus',
  190:'Period',191:'Slash',192:'Backquote',219:'BracketLeft',220:'Backslash',
  221:'BracketRight',222:'Quote'};
const aliases={ShiftLeft:'Shift',ShiftRight:'Shift',ControlLeft:'Control',ControlRight:'Control',
  AltLeft:'Alt',AltRight:'Alt',MetaLeft:'Meta',MetaRight:'Meta',NumpadEnter:'Enter',
  Numpad8:'ArrowUp',Numpad2:'ArrowDown',Numpad4:'ArrowLeft',Numpad6:'ArrowRight',
  Numpad7:'Home',Numpad1:'End',Numpad9:'PageUp',Numpad3:'PageDown',
  Numpad0:'Insert',NumpadDecimal:'Delete'};

export function runtimeKeyboardCode(event){
  const code=String(event.code||'');
  if(code&&code!=='Unidentified')return code;
  const key=String(event.key||'').toLowerCase(),number=Number(event.keyCode)||0;
  let value=(Object.hasOwn(names,key)?names[key]:'')||(/^[a-z]$/.test(key)?'Key'+key.toUpperCase():
    /^[0-9]$/.test(key)?'Digit'+key:/^f(?:[1-9]|1[0-9]|2[0-4])$/.test(key)?key.toUpperCase():'');
  if(!value)value=legacy[number]||(number>=65&&number<=90?'Key'+String.fromCharCode(number):
    number>=48&&number<=57?'Digit'+(number-48):number>=96&&number<=105?'Numpad'+(number-96):
    number>=112&&number<=135?'F'+(number-111):'');
  const location=Number(event.location)||0;
  if(/^(Shift|Control|Alt|Meta)$/.test(value))return value+(location===2?'Right':'Left');
  if(location===3){
    const operator={'*':'Multiply','+':'Add','-':'Subtract','/':'Divide','.':'Decimal'};
    if(Object.hasOwn(operator,key))return 'Numpad'+operator[key];
    if(value==='Enter')return 'NumpadEnter';
    if(/^Digit[0-9]$/.test(value))return 'Numpad'+value.slice(5);
    const numpad={ArrowUp:8,ArrowDown:2,ArrowLeft:4,ArrowRight:6,Home:7,End:1,
      PageUp:9,PageDown:3,Insert:0,Delete:'Decimal'};
    if(Object.hasOwn(numpad,value))return 'Numpad'+numpad[value];
  }
  return value;
}

// send(code, down, source) reports the transition that changed the merged
// state. Its source is 'physical', 'virtual' or 'reset' for a forced release.
export function createBrowserKeyboard({send,accept=()=>true,onClear=()=>{},hostContext}){
  const sources=new Map(),published=new Set();
  let generation=0;
  function publish(inputSource='reset'){
    const next=new Set([...sources.values()].flatMap(owners=>[...owners.values()].map(owner=>owner.output)));
    for(const code of published)if(!next.has(code))send(code,false,inputSource);
    for(const code of next)if(!published.has(code))send(code,true,inputSource);
    published.clear();for(const code of next)published.add(code);
  }
  let input;
  const keyboard={
    get generation(){return generation;},
    mapped(){return input?.active()===true;},
    mapNative(event,down){return input?.event(event,down)??false;},
    // Use after mapNative declines. A bound mapper owns its rejections.
    // An UP must still retire a key held before focus or modifiers changed.
    rawNative(event,down){
      if(keyboard.mapped())return false;
      if(down&&(event.altKey||event.metaKey||event.target?.isContentEditable||!acceptsPhysicalKeyDown(event)))return false;
      return keyboard.event(event,down);
    },
    // A single mapped owner can merge physical keys and virtual controls.
    event(event,down,source='native',inputSource=source==='native'?'physical':'virtual'){
      // A bound Launcher mapper owns both acceptance and rejection. Falling
      // through after a rejected DOWN installs a second, raw owner whose UP
      // will instead be consumed by the mapper and never release that key.
      if(source==='hosted'){
        inputSource=event.inputSource==='physical'?'physical':'virtual';
        if(input?.active())return input.event(event,down,inputSource);
      }
      const code=runtimeKeyboardCode(event);if(!code||!accept(code))return false;
      let owners=sources.get(source);if(!owners){owners=new Map();sources.set(source,owners);}
      // Match releases using the actual event evidence, never the synthesized
      // Left fallback. Save the resolved DOWN code to publish the eventual UP.
      const evidence={code:event.code,key:event.key,keyCode:event.keyCode,
        location:/^(Alt|Meta)(Left|Right)$/.test(event.code||'')?
          (event.code.endsWith('Right')?2:1):event.location,repeat:!!event.repeat};
      const family=Object.hasOwn(aliases,code)?aliases[code]:code;
      if(!updateKeyboardOwners(owners,evidence,family,!!down))return false;
      for(const owner of owners.values())if(!owner.output)owner.output=code;
      publish(inputSource);return true;
    },
    clear(){
      input?.clear();
      ++generation;sources.clear();publish();onClear();
    }
  };
  if(hostContext)input=createKeyboardInputBridge({...hostContext,
    onMappingChange(){++generation;sources.clear();publish();onClear();},
    dispatch:(event,down,inputSource)=>keyboard.event(event,down,'mapped',inputSource),reset:()=>hostContext.reset?hostContext.reset():keyboard.clear()});
  return keyboard;
}
