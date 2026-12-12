import {existsSync,globSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const base=new URL('../browser/',import.meta.url);
const module=readFileSync(new URL('startup-developers.mjs',base),'utf8');
const header=readFileSync(new URL('StartupBranding.hpp',base),'utf8');
const args=process.argv.slice(2),check=args.includes('--check');
const roots=args.filter(x=>x!=='--check');
if(check && !roots.length){
  const ports=fileURLToPath(new URL('../../ports/',import.meta.url));
  for(const file of globSync(['*/site/startup-branding.mjs','*/web/sdl-runtime/startup-branding.mjs'],{cwd:ports})){
    if(readFileSync(resolve(ports,file),'utf8').includes('eagler-common/browser/startup-developers.mjs'))
      roots.push(resolve(ports,file.split(/[\\/]/)[0]));
  }
  if(!roots.length)throw Error('No generated startup credits found');
}
for(const root of roots){
  const site=existsSync(resolve(root,'site/game-sdl.mjs'));
  const files=[
    [site?'site/startup-branding.mjs':'web/sdl-runtime/startup-branding.mjs','// Generated from eagler-common/browser/startup-developers.mjs.\n'+module],
  ];
  if(!site)files.push(['portable/sdl/StartupBranding.hpp','// Generated from eagler-common/browser/StartupBranding.hpp.\n'+header]);
  for(const [file,content] of files){
    const path=resolve(root,file);
    if(check){if(readFileSync(path,'utf8').replaceAll('\r\n','\n')!==content.replaceAll('\r\n','\n'))throw Error('Startup credit drift: '+path);}
    else writeFileSync(path,content);
  }
  console.log((check?'PASS ':'SYNC ')+root);
}
