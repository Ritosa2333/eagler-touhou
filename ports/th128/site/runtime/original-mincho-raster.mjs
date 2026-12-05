const postscriptNames = ['MS-Mincho'];

export function requestLocalMinchoFont() {
  if (!globalThis.navigator?.userActivation?.isActive || typeof globalThis.queryLocalFonts !== 'function') return;
  void globalThis.queryLocalFonts({postscriptNames}).catch(() => {});
}

let pending;
export function loadOriginalMinchoRaster(onReady){
  if (typeof globalThis.queryLocalFonts !== 'function' || !navigator.permissions) return;
  void navigator.permissions.query({name:'local-fonts'}).then(permission=>{
    const load=()=>{
      if(permission.state!=='granted')return;
      permission.removeEventListener('change',load);
      pending??=open().catch(()=>null);
      void pending.then(raster=>{if(raster)onReady(raster);});
    };
    permission.addEventListener('change',load);
    load();
  }).catch(()=>{});
}
async function open() {
  const [font]=await globalThis.queryLocalFonts({postscriptNames});
  if(!font)return null;
  const bytes=new Uint8Array(await (await font.blob()).arrayBuffer());
  if(!bytes.length||bytes.length>32*1024*1024)return null;
  const {default:create}=await import('./original-mincho.mjs');
  const ft=await create();
  const pointer=ft._malloc(bytes.length);
  if(!pointer)return null;
  ft.HEAPU8.set(bytes,pointer);
  if(!ft._open_reference_font(pointer,bytes.length)){ft._free(pointer);return null;}
  const cache=new Map();
  const stride=80, pad=8;
  function glyph(ch,size,ruby,spell){
    const key=[ch,size,ruby,spell].join(':');
    if(cache.has(key))return cache.get(key);
    ft._set_reference_horizontal_ties(ruby?1:2);
    const start=ft._raster_reference_glyph(ch.codePointAt(0),size,Number(ruby),1);
    if(!start)return null;
    const mask=spell?new Uint8Array(stride*36):ft.HEAPU8.slice(start,start+stride*44);
    if(spell){
      const plane=ft._read_raw_samples();
      for(let y=0;y<36;y++)for(let x=0;x<stride;x++){
        for(let sy=0;sy<4;sy++)for(let sx=0;sx<4;sx++)mask[y*stride+x]+=ft.HEAPU8[plane+(4*y+sy)*320+4*x+sx];
      }
    }
    if(cache.size>=1024)cache.delete(cache.keys().next().value);
    cache.set(key,mask);
    return mask;
  }
  function scan(glyphs,width,height,size,ruby,spell,position){
    const pixels=new Uint8Array(width*height);
    for(const {character,advance} of glyphs){
      if(position>=width)break;
      const mask=glyph(character,size,ruby,spell);
      if(!mask)return null;
      const left=Math.max(0,pad-position),right=Math.min(stride,width+pad-position);
      for(let y=0;y<height;y++)for(let x=left;x<right;x++){
        const index=y*width+position+x-pad;
        pixels[index]=Math.max(pixels[index],mask[y*stride+x]);
      }
      position+=advance;
    }
    return pixels;
  }
  function spell(text){
    const glyphs=Array.from(text,character=>{
      const code=character.codePointAt(0),half=code<128||(code>=0xff61&&code<=0xff9f);
      return {character,advance:half?16:32};
    });
    return scan(glyphs,662,36,32,false,true,640-glyphs.reduce((sum,item)=>sum+item.advance,0));
  }
  return {dialogue:(glyphs,width,size,ruby)=>scan(glyphs,width,44,size,ruby,false,0),spell};
}
