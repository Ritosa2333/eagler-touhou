import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const root=new URL('../',import.meta.url);
export function generateRules(){
  const bytes=readFileSync(new URL('rules.json',root)),rules=JSON.parse(bytes);
  if(rules.schema!=='thkkd/multiplayer-rules/1')throw Error('Unknown multiplayer rules schema');
  const values=Object.entries(rules).filter(([key])=>key!=='schema');
  for(const [key,value] of values){
    if(!/^[a-zA-Z][a-zA-Z0-9]*$/.test(key)||!(typeof value==='boolean'||(Array.isArray(value)?value:[value]).every(v=>Number.isSafeInteger(v)&&v>=0)))throw Error(`Invalid rule: ${key}`);
  }
  const text=['#pragma once','#include <array>','// 由 rules.json 生成；修改规则后运行 scripts/generate-rules.mjs。','namespace kaikeidou::multiplayer::rules {',
    `inline constexpr char Identity[]="${createHash('sha256').update(bytes).digest('hex')}";`,
    ...values.map(([key,v])=>{const name=key[0].toUpperCase()+key.slice(1);return Array.isArray(v)?`inline constexpr std::array<unsigned,${v.length}> ${name}{{${v.join(',')}}};`:`inline constexpr ${typeof v==='boolean'?'bool':'unsigned'} ${name}=${v};`;}),'}',''].join('\n');
  const path=new URL('src/multiplayer/Rules.generated.hpp',root);mkdirSync(fileURLToPath(new URL('.',path)),{recursive:true});
  let previous;try{previous=readFileSync(path,'utf8');}catch{}
  if(previous!==text)writeFileSync(path,text);
  const modulePath=new URL('web/multiplayer-rules.mjs',root),moduleText=`// 由 rules.json 生成，供联机开局与录像登记。\nexport const identity=${JSON.stringify(createHash('sha256').update(bytes).digest('hex'))};\nexport const rules=Object.freeze(${JSON.stringify(rules)});\n`;
  let modulePrevious;try{modulePrevious=readFileSync(modulePath,'utf8');}catch{}if(modulePrevious!==moduleText)writeFileSync(modulePath,moduleText);
  return rules;
}
generateRules();
