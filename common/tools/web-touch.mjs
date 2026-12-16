import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export const WEB_TOUCH_FONT_DIR='native/assets/fonts';
export const WEB_TOUCH_FONT_ASSETS=['OFL-NotoSansJP.txt','OFL-NotoSansSC.txt',...['sc','jp'].flatMap(locale=>
  [600,700].map(weight=>'touch-'+locale+'-'+weight+'.ttf'))];

// The same release as NativeJson.cmake. Only NativeTouch parses JSON.
const digest='aaf127c04cb31c406e5b04a63f1ae89369fccde6d8fa7cdda1ed4f32dfc5de63';
export function webTouchBuild(root, output) {
  const input=resolve(root,'src/input'), backend=resolve(root,'third_party/imgui/backends');
  const json=resolve(process.env.EAGLER_JSON_INCLUDE || resolve(output,'json-3.12.0'));
  const fonts=resolve(root,'..',WEB_TOUCH_FONT_DIR);
  const assets=WEB_TOUCH_FONT_ASSETS;
  const parser=resolve(input,'NativeTouch.cpp');
  return {
    sources:[parser,resolve(input,'TouchPanels.cpp'),resolve(input,'WebTouch.cpp'),resolve(backend,'imgui_impl_opengl3.cpp')],
    inputs:[fileURLToPath(import.meta.url),resolve(root,'include/eagler/presentation/SdlGameViewport.hpp'),
      ...['TouchPanels.hpp','TouchLayer.hpp','TouchMessages.inc','TouchUtilityIcons.inc'].map(name=>resolve(input,name)),
      ...['ImGuiHost.hpp','SdlWindowContext.hpp'].map(name=>resolve(root,'src/overlay',name)),
      ...assets.map(name=>resolve(fonts,name))],
    flags:['-DEAGLER_NATIVE_TOUCH=1','-DIMGUI_IMPL_OPENGL_ES3','-I'+backend],
    compile:file=>file===parser?['-fexceptions','-I'+json]:[],
    link:['-fexceptions',...assets.flatMap(name=>['--embed-file',resolve(fonts,name)+'@/fonts/'+name])],
    async prepare(){
      const path=resolve(json,'nlohmann/json.hpp');
      const cached=existsSync(path);
      if(!cached && process.env.EAGLER_JSON_INCLUDE)throw Error('Missing '+path);
      const bytes=cached?readFileSync(path):new Uint8Array(await (await fetch(
        'https://raw.githubusercontent.com/nlohmann/json/v3.12.0/single_include/nlohmann/json.hpp')).arrayBuffer());
      if(createHash('sha256').update(bytes).digest('hex')!==digest)throw Error('Unexpected nlohmann/json v3.12.0 header');
      if(!cached){mkdirSync(resolve(json,'nlohmann'),{recursive:true});writeFileSync(path,bytes);}
    },
  };
}
