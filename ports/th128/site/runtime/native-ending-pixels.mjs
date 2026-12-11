import {decodeText, fitText} from './shared-text.mjs';

const width=640,height=480;
const finite=value=>Number.isFinite(value)&&Math.abs(value)<=65536;
function bytes(input,name){
    if(!(input instanceof Uint8Array))throw new Error('Invalid original '+name+' bytes');
    return new DataView(input.buffer,input.byteOffset,input.byteLength);
}
function originalTextures(input){
    const view=bytes(input,'ANM'),output=[];let base=0;
    for(let count=0;count<64;count++){
        if(base+64>input.length||view.getUint32(base,true)!==7)throw new Error('Invalid original ending ANM entry');
        const next=view.getUint32(base+36,true),offset=base+view.getUint32(base+28,true);
        if(offset+16>input.length||view.getUint32(offset,true)!==0x58544854||view.getUint16(offset+6,true)!==3)
            throw new Error('Unsupported original ending texture format');
        const textureWidth=view.getUint16(offset+8,true),textureHeight=view.getUint16(offset+10,true);
        if(!textureWidth||!textureHeight||textureWidth>4096||textureHeight>4096
            ||offset+16+textureWidth*textureHeight*2>input.length)throw new Error('Original ending texture extent rejected');
        const rgba=new Uint8Array(textureWidth*textureHeight*4);
        for(let pixel=0;pixel<textureWidth*textureHeight;pixel++){
            const value=view.getUint16(offset+16+pixel*2,true),red=value>>>11&31,green=value>>>5&63,blue=value&31;
            rgba[pixel*4]=(red<<3)|(red>>>2);rgba[pixel*4+1]=(green<<2)|(green>>>4);
            rgba[pixel*4+2]=(blue<<3)|(blue>>>2);rgba[pixel*4+3]=255;
        }
        output.push({width:textureWidth,height:textureHeight,declaredWidth:view.getUint16(base+10,true),
            declaredHeight:view.getUint16(base+12,true),rgba});
        if(!next)return output;
        if(next<64||base+next<=base||base+next>=input.length)throw new Error('Original ending ANM chain rejected');
        base+=next;
    }
    throw new Error('Original ending ANM entry budget exhausted');
}
export function decodeEndingGlyph(input){
    const view=bytes(input,'glyph');
    if(input.length!==512*512*2)throw new Error('Invalid original ending glyph texture size');
    const rgba=new Uint8Array(512*512*4);
    for(let pixel=0;pixel<512*512;pixel++){
        const value=view.getUint16(pixel*2,true);
        rgba[pixel*4]=(value>>>8&15)*17;rgba[pixel*4+1]=(value>>>4&15)*17;
        rgba[pixel*4+2]=(value&15)*17;rgba[pixel*4+3]=(value>>>12)*17;
    }
    return{width:512,height:512,rgba};
}
export function endingTextCommands(message, variant) {
    const view = bytes(message, 'MSG');
    if (view.byteLength < 16 || view.getUint32(0, true) !== 1 || view.getUint32(4, true) !== 12)
        throw new Error('Invalid original ending message header');
    const encoding = variant === 'zh' ? 'gbk' : variant === 'en' ? 'utf-8' : 'shift_jis';
    const lines = [];
    let slot = 0, color = 0xffffff;
    for (let offset = 12; offset + 4 <= message.length;) {
        const opcode = message[offset + 2], size = message[offset + 3];
        offset += 4;
        if (offset + size > message.length) throw new Error('Invalid original ending message extent');
        if (opcode === 0) return lines;
        if (opcode === 6) slot = 0;
        if (opcode === 9 && size === 4) color = view.getUint32(offset, true);
        if (opcode === 3) {
            const decoded = [];
            let key = 0x77, step = 7;
            for (const byte of message.subarray(offset, offset + size)) {
                const value = byte ^ key;
                if (!value) break;
                decoded.push(value);
                key = (key + step) & 255;
                step = (step + 16) & 255;
            }
            // thcrap's empty left-alignment tab has no visible text.
            const text = decodeText(decoded, encoding).replace(/^<l\$>/, '');
            lines.push({slot, color, text});
            slot = (slot + 1) % 5;
        }
        offset += size;
    }
    throw new Error('Original ending message has no terminator');
}

function renderEndingLine(line, variant) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 20;
    const context = canvas.getContext('2d');
    context.textBaseline = 'middle';
    context.lineJoin = 'round';
    context.lineWidth = 2;
    context.strokeStyle = '#101018';
    context.fillStyle = '#' + (line.color & 0xffffff).toString(16).padStart(6, '0');
    fitText(context, line.text, variant, 17, 510, 13);
    context.strokeText(line.text, 1, 10, 510);
    context.fillText(line.text, 1, 10, 510);
    return {width: 512, height: 20, rgba: context.getImageData(0, 0, 512, 20).data};
}

function blend(frame,texture,rectangle,pose){
    const [left,top,right,bottom]=rectangle;
    if(!rectangle.every(Number.isInteger)||left<0||top<0||right>texture.width||bottom>texture.height
        ||right<left||bottom<top||![pose.sx,pose.sy,pose.x,pose.y,pose.alpha].every(finite)
        ||pose.sx<0||pose.sy<0||pose.sx>4||pose.sy>4||pose.alpha<0||pose.alpha>1)
        throw new Error('Original ending quad domain rejected');
    const sourceWidth=right-left,sourceHeight=bottom-top;
    const scaledWidth=Math.round(Math.fround(sourceWidth*pose.sx)),scaledHeight=Math.round(Math.fround(sourceHeight*pose.sy));
    if(!scaledWidth||!scaledHeight)return;
    const positionX=pose.anchorX===1?Math.round(pose.x):pose.anchorX===2?Math.round(pose.x-scaledWidth):Math.floor(pose.x-scaledWidth/2);
    const positionY=pose.anchorY===1?Math.round(pose.y):pose.anchorY===2?Math.round(pose.y-scaledHeight):Math.floor(pose.y-scaledHeight/2);
    for(let row=0;row<scaledHeight;row++)for(let column=0;column<scaledWidth;column++){
        const targetX=positionX+column,targetY=positionY+row;
        if(targetX<0||targetX>=width||targetY<0||targetY>=height)continue;
        const sourceX=left+Math.min(sourceWidth-1,Math.floor((column+.5)*sourceWidth/scaledWidth));
        const sourceY=top+Math.min(sourceHeight-1,Math.floor((row+.5)*sourceHeight/scaledHeight));
        const source=(sourceY*texture.width+sourceX)*4,destination=(targetY*width+targetX)*4;
        const alpha=texture.rgba[source+3]/255*pose.alpha;
        for(let channel=0;channel<3;channel++)frame[destination+channel]=Math.round(
            texture.rgba[source+channel]*alpha+frame[destination+channel]*(1-alpha));
    }
}
export class OriginalEndingPixels{
    constructor(base,art,message,variant){
        this.base=originalTextures(base);this.art=originalTextures(art);
        this.lines=message ? endingTextCommands(message,variant) : null;
        this.variant=variant;
        this.rasters=new Map();
    }
    frame(state,glyph){
        if(!state||!Number.isInteger(state.index)||state.index<0||state.index>5
            ||!Array.isArray(state.draws)||!Array.isArray(state.texts)||state.draws.length>1024||state.texts.length>5)
            throw new Error('Original ending draw snapshot rejected');
        const frame=new Uint8Array(width*height*4);
        for(let pixel=0;pixel<width*height;pixel++)frame[pixel*4+3]=255;
        const ordered=state.draws.filter(pose=>pose.visible&&pose.sprite>=0&&pose.alpha>0).sort((first,second)=>first.layer-second.layer);
        for(const pose of ordered){
            if(pose.bank!==32&&pose.bank!==33)throw new Error('Original ending draw bank rejected');
            const texture=(pose.bank===32?this.base:this.art)[pose.textureEntry];
            if(!texture)throw new Error('Original ending texture owner is unavailable');
            blend(frame,texture,[pose.u0*texture.declaredWidth,pose.v0*texture.declaredHeight,
                pose.u1*texture.declaredWidth,pose.v1*texture.declaredHeight],pose);
        }
        const last=state.executedOp3-1;
        if(this.lines&&(!Number.isInteger(state.executedOp3)||state.executedOp3<0||state.executedOp3>this.lines.length))
            throw new Error('Original ending text cursor is invalid');
        for(const text of state.texts)if(text.visible&&text.alpha>0){
            if(text.script!==68+text.slot||text.sprite!==4+text.slot)
                throw new Error('Original ending text slot is unavailable');
            const pose={...text,anchorX:1,anchorY:1};
            if(this.lines){
                const slot=this.lines[last]?.slot;
                if(slot===undefined||text.slot>slot)continue;
                const ordinal=last-slot+text.slot;
                if(!this.rasters.has(ordinal))this.rasters.set(ordinal,renderEndingLine(this.lines[ordinal],this.variant));
                blend(frame,this.rasters.get(ordinal),[0,0,512,20],pose);
            }else{
                if(!glyph||glyph.width!==512||glyph.height!==512)
                    throw new Error('Original ending glyph owner is unavailable');
                blend(frame,glyph,[0,1+23*text.slot,512,21+23*text.slot],pose);
            }
        }
        if(state.fade?.active&&state.fade.alpha){
            if(!Number.isInteger(state.fade.alpha)||state.fade.alpha<0||state.fade.alpha>255)
                throw new Error('Original ending fade alpha rejected');
            for(let pixel=0;pixel<width*height;pixel++)for(let channel=0;channel<3;channel++)
                frame[pixel*4+channel]=Math.round(frame[pixel*4+channel]*(255-state.fade.alpha)/255);
        }
        return frame;
    }
}
