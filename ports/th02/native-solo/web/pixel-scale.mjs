// Preserve the source pixel grid at integer scales. At fractional scales,
// expand past the destination first. Linear filtering then covers at most
// one screen pixel at an edge, instead of softening an entire source pixel.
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
        const [left,top,right,bottom] = area ?? [0,0,sw,sh];
        const xScale=width/sw,yScale=height/sh;
        const sx0=Math.max(0,left-1),sy0=Math.max(0,top-1);
        const sx1=Math.min(sw,right+1),sy1=Math.min(sh,bottom+1);
        const cropWidth=sx1-sx0,cropHeight=sy1-sy0;
        const x=Math.round(left*xScale),y=Math.round(top*yScale);
        if(area){
            screen.save();
            screen.beginPath();
            screen.rect(x,y,Math.round(right*xScale)-x,Math.round(bottom*yScale)-y);
            screen.clip();
        }
        const w = cropWidth * Math.ceil(xScale), h = cropHeight * Math.ceil(yScale);
        screen.imageSmoothingEnabled = true;
        screen.imageSmoothingQuality = 'low';
        if (w === cropWidth && h === cropHeight) {
            screen.drawImage(source,0,0,width,height);
        } else {
            if (expanded.width !== w) expanded.width = w;
            if (expanded.height !== h) expanded.height = h;
            pixels.imageSmoothingEnabled = false;
            pixels.drawImage(source,sx0,sy0,cropWidth,cropHeight,0,0,w,h);
            screen.drawImage(expanded,sx0*xScale,sy0*yScale,cropWidth*xScale,cropHeight*yScale);
        }
        if (area) screen.restore();
    };
}
