// Preserve the source pixel grid at integer scales. At fractional scales,
// interpolate only between already expanded pixels, so thin edges change
// coverage instead of alternating between two whole-pixel widths.
export function pixelScale(screen) {
    const expanded = new OffscreenCanvas(1,1);
    const pixels = expanded.getContext('2d',{alpha:false});
    return (source,width,height,area) => {
        const {width:sw,height:sh} = source;
        const exact = width % sw === 0 && height % sh === 0;
        if (exact || area) {
            screen.imageSmoothingEnabled = false;
            screen.drawImage(source,0,0,width,height);
            if (exact) return;
        }
        if (area) {
            const [left,top,right,bottom] = area;
            const x = Math.round(left*width/sw), y = Math.round(top*height/sh);
            screen.save();
            screen.beginPath();
            screen.rect(x,y,Math.round(right*width/sw)-x,Math.round(bottom*height/sh)-y);
            screen.clip();
        }
        const w = sw * Math.max(1,Math.floor(width/sw));
        const h = sh * Math.max(1,Math.floor(height/sh));
        if (w !== sw || h !== sh) {
            if (expanded.width !== w) expanded.width = w;
            if (expanded.height !== h) expanded.height = h;
            pixels.imageSmoothingEnabled = false;
            pixels.drawImage(source,0,0,w,h);
            source = expanded;
        }
        screen.imageSmoothingEnabled = true;
        screen.imageSmoothingQuality = 'low';
        screen.drawImage(source,0,0,width,height);
        if (area) screen.restore();
    };
}
