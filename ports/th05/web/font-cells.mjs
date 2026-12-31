import {installRuntimeFonts} from './runtime-fonts.mjs';

export function cellWidth(cp) {
    return cp < 128 || (cp >= 0xff61 && cp <= 0xff9f) ? 8 : 16;
}

// Same cell origin and coverage threshold as TH02 native-solo.
export async function fontCells(fonts = new Map()) {
    const menuFace = new FontFace('Mystic Menu', `url("${new URL('./fonts/mystic-menu.woff2', import.meta.url)}")`);
    await Promise.all([installRuntimeFonts(fonts), menuFace.load()]);
    document.fonts.add(menuFace);
    const labels = document.createElement('canvas');
    labels.width = 160;
    labels.height = 16;
    const menu = labels.getContext('2d', {willReadFrequently:true});
    menu.font = '16px "Mystic Menu"';
    function menuLabel(text, pixels) {
        if (!/^[A-Za-z0-9 <>%]+$/.test(text)) return 0;
        const width = Math.round(menu.measureText(text).width);
        if (!pixels) return width;
        menu.clearRect(0, 0, width, 16);
        menu.fillText(text, 0, 14);
        const data = menu.getImageData(0, 0, width, 16).data;
        for (let y = 0; y < 16; ++y)
            for (let x = 0; x < width; ++x)
                pixels[(15-y)*width+x] = data[(y*width+x)*4+3] >= 96 ? 0xffffffff : 0x00ffffff;
        return width;
    }
    const surface = document.createElement('canvas');
    surface.width = surface.height = 16;
    const ctx = surface.getContext('2d', {willReadFrequently:true});
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#fff';
    const chineseFace = fonts.has('/unifont.otf') ? '"Eagler Unicode"' : 'Unifont, SimSun, monospace';
    const japaneseFace = fonts.has('/msgothic.ttc') ? '"MS Gothic", "Eagler Unicode"' : '"MS Gothic", "Eagler Unicode", Unifont, monospace';
    const masks = new Map();
    function glyph(cp, chinese, size=16) {
        const unicode = chinese && cp >= 128 && cp !== 0x25b2 && cp !== 0x25bc;
        const key = cp + (unicode ? 0x110000 : 0) + size * 0x220000;
        if (masks.has(key)) return masks.get(key);
        ctx.clearRect(0, 0, 16, 16);
        ctx.font = size + 'px ' + (unicode ? chineseFace : japaneseFace);
        ctx.fillText(String.fromCodePoint(cp), 0, size-2+(16-size)/2);
        const rgba = ctx.getImageData(0, 0, 16, 16).data;
        const mask = new Uint8Array(256);
        for (let i = 0; i < 256; ++i) mask[i] = rgba[4*i+3] >= 96;
        masks.set(key, mask);
        return mask;
    }

    // ImGui uses top-down UVs, game textures use bottom-up rows.
    function raster(pixels, text, width, chinese, ui, size=16) {
        pixels.fill(0x00ffffff);
        let x = 0;
        for (const char of text) {
            const cp = char.codePointAt(0);
            const mask = glyph(cp, chinese, size);
            const advance = cellWidth(cp)*size/16;
            const cols = Math.min(advance, width - x);
            for (let y = 0; y < 16; ++y) {
                const row = (ui ? y : 15-y) * width + x;
                for (let col = 0; col < cols; ++col)
                    if (mask[y*16+col]) pixels[row+col] = 0xffffffff;
            }
            x += advance;
        }
    }
    return {glyph, raster, menuLabel};
}
