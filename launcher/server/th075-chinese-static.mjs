// Import existing Chinese dialogue, never ship its retail script/control bytes.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {inflateSync} from 'node:zlib';
import {th075QuotedRecords,th075QuoteGroups} from './th075-thcrap-compiler.mjs';
import {th075Directory} from '../src/launcher/th075-retail.mjs';

export const TH075_STORY_CHARACTERS=['alice','marisa','meiling','patchouli','reimu','remilia','sakuya','suika','youmu','yukari','yuyuko'];
export function chineseScriptQuotes(original,translated){
  const ending=row=>/^\\c[0-9a-f]{6}/i.test(row.text.toString('latin1'));
  const originalRows=th075QuotedRecords(original),translatedRows=th075QuotedRecords(translated),quotes={};
  const decode=row=>{
    let text=new TextDecoder('gbk',{fatal:true}).decode(row.text);
    const marked=text.startsWith('\x01')||text.endsWith('\x02');
    if(marked){assert.ok(text.startsWith('\x01')&&text.endsWith('\x02'),'Incomplete Chinese glyph markers');text=text.slice(1,-1);}
    text=text.replaceAll('\\n','\n');
    assert.ok(!/[\x00-\x08\x0b-\x1f\\]/.test(text),'Unexpected Chinese script control');
    return text;
  };
  const position=row=>[row.label,row.record,row.command].join('/');
  if(originalRows.length===translatedRows.length&&originalRows.every((row,i)=>position(row)===position(translatedRows[i]))){
    originalRows.forEach((row,i)=>{if(!ending(row))quotes[row.quote]=decode(translatedRows[i]);});
    return quotes;
  }
  const left=th075QuoteGroups(originalRows.filter(row=>!ending(row))),adapted=[];
  for(const row of translatedRows.filter(row=>!ending(row))){
    const translation=decode(row),previous=adapted.at(-1);
    // The Chinese patch adds narrator commands for translator notes. Preserve
    // their text on the preceding page instead of adding gameplay commands.
    if(row.command==='N'&&/^注[：:]/.test(translation)&&previous?.label===row.label)previous.translation+='\n'+translation;
    else adapted.push({...row,translation});
  }
  const right=th075QuoteGroups(adapted);
  assert.equal(left.length,right.length,'Chinese script control position mismatch: speaker groups differ');
  for(let i=0;i<left.length;i++){
    const a=left[i],b=right[i];
    assert.deepEqual([a.label,a.command],[b.label,b.command],'Chinese script control position mismatch');
    let texts=b.rows.map(row=>row.translation);
    if(texts.length!==a.rows.length){
      const characters=[...texts.join('')];texts=[];let at=0;
      for(let page=0;page<a.rows.length;page++){
        const count=Math.ceil((characters.length-at)/(a.rows.length-page));
        texts.push(characters.slice(at,at+count).join(''));at+=count;
      }
      assert.equal(at,characters.length);
    }
    a.rows.forEach((row,index)=>{quotes[row.quote]=texts[index];});
  }
  return quotes;
}
export async function chineseStoryInputs(root){
  const sources=[];
  const archive=(await stat(root)).isFile()?await readFile(root):null;
  const entries=archive?th075Directory(archive,archive.length):null;
  for(const character of TH075_STORY_CHARACTERS){
    const path=`data/character/${character}/${character}.sce`;
    const entry=entries?.get(path);
    if(archive&&!entry)throw Error('Missing Chinese story script: '+path);
    const bytes=archive?archive.subarray(entry.offset,entry.offset+entry.size):await readFile(resolve(root,path+'.z'));
    assert.ok(bytes.length>4,'Truncated Chinese script');
    const script=archive?Buffer.from(bytes):inflateSync(bytes.subarray(4),{maxOutputLength:4*1024*1024});
    if(!archive)assert.equal(script.length,bytes.readUInt32LE(0),'Chinese script size mismatch');
    sources.push({path,script,sha256:createHash('sha256').update(bytes).digest('hex')});
  }
  return sources;
}
export async function chineseStaticResources(sources,base,simplify){
  const tables=[];
  for(const source of sources)tables.push(chineseScriptQuotes(await base.read(source.path),source.script));
  const simplified=await simplify(tables);
  assert.equal(simplified.length,tables.length,'Converted Chinese script count mismatch');
  const resources=sources.map((source,i)=>{
    assert.deepEqual(Object.keys(simplified[i]),Object.keys(tables[i]),'Converted quote positions differ');
    for(const value of Object.values(simplified[i]))assert.ok(typeof value==='string'&&!/[\x00-\x08\x0b-\x1f\\]/.test(value),'Invalid converted dialogue');
    return {game:'th075',path:'th075/'+source.path.slice(5)+'.quotes.json',bytes:Buffer.from(JSON.stringify(simplified[i]))};
  });
  return {resources,provenance:{source:'Chinese story scripts',conversion:'OpenCC t2s',scripts:sources.map(({path,sha256})=>({path,sha256})),quotes:tables.reduce((n,t)=>n+Object.keys(t).length,0)}};
}
