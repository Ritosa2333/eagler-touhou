// Runtime and language packs share the same font resource policy.
// Encoding and compositing tables contain no rendered glyph pixels.
const tables=new Set(['cp932.bin','codepages.bin','blend.bin','blend4444.bin']);
const sharedFonts=new Map([
  ['7b62b50acbb186689dc30c446ce4367b87d79489e9907b83255f9fbe0dcfb9e1','/unifont.otf'],
  ['46b4748d44e9038801c6d116ad7cc59271ef3c275785b385d541543e5db0f781','/msgothic.ttc'],
]);

export function sharedRuntimeFontPath(sha256){return sharedFonts.get(sha256)??null;}

export function assertRuntimeFontAsset(path,bytes){
  const name=String(path).split('/').at(-1);
  if(/(?:^|\/)fonts\//i.test(path)&&
      !tables.has(name)&&!/^[-a-z0-9._]+\.(?:ttf|ttc|otf|woff2?|json|txt|html)$/i.test(name)){
    throw Error('Pre-rendered glyph banks are forbidden: '+path);
  }
  if(bytes?.length>=4&&String.fromCharCode(...bytes.subarray(0,4))==='GG75'){
    throw Error('Pre-rendered glyph banks are forbidden: '+path);
  }
}
