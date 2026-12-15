import {createHash} from 'node:crypto';
import {availableStoryLanguages,assertStoryText,storyLanguages} from './contracts/th03-story-languages.mjs';
import {replayPatchPath,replayPatchTextHash,replayPatchTitleHash,stripReplayPatchPauseLetters} from '../../ports/th03/web/native-text-assets.mjs';
import {obsoleteGlyphAsset} from '../../ports/th03/web/managed-data.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export function migrateNativeTH03Data(bytes) {
  validateNativeTH03Data(bytes);
  const size=bytes.readUInt32LE(8), start=12+size, manifest=JSON.parse(bytes.subarray(12,start));
  const files=[], payload=[];let offset=0;
  for(const entry of manifest.files) {
    if(obsoleteGlyphAsset(entry.path)) continue;
    let body=bytes.subarray(start+entry.offset,start+entry.offset+entry.bytes);
    if(entry.path===replayPatchPath) body=Buffer.from(stripReplayPatchPauseLetters(body));
    files.push({...entry,offset,bytes:body.length,sha256:hash(body)});payload.push(body);offset+=body.length;
  }
  const metadata=Buffer.from(JSON.stringify({...manifest,files})),header=Buffer.alloc(12);
  header.write('EPC98PK1');header.writeUInt32LE(metadata.length,8);
  const result=Buffer.concat([header,metadata,...payload]);
  validateNativeTH03Data(result,{hosted:true});
  return result;
}
export function validateNativeTH03Data(bytes, {hosted = false} = {}) {
  if (bytes.length < 14 || bytes.length > 1024 * 1024 * 1024 || bytes.subarray(0,8).toString() !== 'EPC98PK1') throw Error('Invalid TH03 DATA header');
  const size = bytes.readUInt32LE(8), base = 12 + size;
  if (size < 2 || size > 4 * 1024 * 1024 || base > bytes.length) throw Error('Invalid TH03 DATA manifest size');
  const manifest = JSON.parse(bytes.subarray(12,base));
  if (manifest.schema !== 'eagler-touhou/pc98-content/1' || manifest.game !== 'th03' ||
      !Array.isArray(manifest.files) || !manifest.files.length || manifest.files.length > 10000) throw Error('Invalid TH03 DATA identity');
  const seen = new Set(); let end = 0;
  for (const {path, offset, bytes: length, sha256} of manifest.files) {
    if (typeof path !== 'string' || !path.startsWith('native-th03/')) throw Error('TH03 DATA must use the native-th03/ layout');
    if (/[\\:\0?#]/.test(path) || path.split('/').some(part => !part || part === '.' || part === '..') ||
        seen.has(path) || offset !== end || !Number.isSafeInteger(length) || length <= 0 || base + end + length > bytes.length) throw Error('Invalid TH03 DATA entry');
    seen.add(path);
    const body = bytes.subarray(base+end,base+end+length);
    if (hash(body) !== sha256) throw Error('Corrupt TH03 DATA asset: ' + path);
    if (hosted) {
      const magic = body.subarray(0, 8).toString('ascii');
      if (obsoleteGlyphAsset(path) || (path === replayPatchPath && sha256 !== replayPatchTitleHash && sha256 !== replayPatchTextHash) ||
          /^(?:T3SB0001|T3UFN001|T3CSP001|T3PFNT1|T3PGJ1)/.test(magic)) throw Error('TH03 pre-rendered glyph banks cannot be included in new DATA');
      if (path.startsWith('native-th03/story/')) {
        const language = storyLanguages.find(item => item.path === path);
        if (!language) throw Error('Unsupported TH03 story asset: ' + path);
        assertStoryText(body, language.locale);
      }
    }
    end += length;
  }
  if (base + end !== bytes.length) throw Error('Invalid TH03 DATA length');
  return seen;
}

export function th03StoryLanguageOptions(bytes) {
  const paths = validateNativeTH03Data(bytes, {hosted:true});
  return availableStoryLanguages(paths).map(({id, title}) => ({id, title, pack:null}));
}
