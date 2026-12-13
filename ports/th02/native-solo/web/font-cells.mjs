// Rasterize loaded font files at runtime, keeping PC-98's 8/16 x 16 text cells.
export function fontCells(environment = globalThis) {
    const surface = environment.document.createElement('canvas');
    surface.width = surface.height = 16;
    const context = surface.getContext('2d', {willReadFrequently:true});
    const masks = new Map();
    const family = (cp,face) => face && cp >= 128 ? '"Eagler Unicode"' : '"MS Gothic", "Eagler Unicode"';
    function glyph(cp,face) {
        const key = `${face}:${cp}`;
        if (masks.has(key)) return masks.get(key);
        context.clearRect(0,0,16,16);
        context.font = `16px ${family(cp,face)}`;
        context.textBaseline = 'alphabetic';
        context.fillStyle = '#fff';
        context.fillText(String.fromCodePoint(cp),0,14);
        const rgba = context.getImageData(0,0,16,16).data;
        const mask = Uint8Array.from({length:256},(_,i)=>Number(rgba[i*4+3]>=96));
        masks.set(key,mask);
        return mask;
    }
    return {
        has(cp,face) { return environment.document.fonts.check(`16px ${family(cp,face)}`,String.fromCodePoint(cp)); },
        paint(pixels,scalars,w,h,x,y,color,face) {
            for (const cp of scalars) {
                const width = cp < 128 || cp >= 0xff61 && cp <= 0xff9f ? 8 : 16;
                const mask = glyph(cp,face);
                for (let row=Math.max(0,-y);row<Math.min(16,h-y);row++)
                    for (let col=Math.max(0,-x);col<Math.min(width,w-x);col++)
                        if (mask[row*16+col]) pixels[(y+row)*w+x+col]=color;
                x += width;
            }
        },
    };
}
