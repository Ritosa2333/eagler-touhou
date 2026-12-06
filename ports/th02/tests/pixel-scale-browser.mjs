import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {findChromiumExecutable} from '../../../launcher/lib/chromium-executable.mjs';

const require = createRequire(new URL('../../../launcher/package.json',import.meta.url));
const {launch} = require('puppeteer-core');
const module = await readFile(new URL('../native-solo/web/pixel-scale.mjs',import.meta.url));
const browser = await launch({executablePath:await findChromiumExecutable(),headless:true});
try {
    const page = await browser.newPage();
    const results = await page.evaluate(async url => {
        const {pixelScale} = await import(url);
        const source = new OffscreenCanvas(640,400);
        const ink = source.getContext('2d',{alpha:false});
        function measure(height,filtered) {
            const canvas = new OffscreenCanvas(640,height);
            const screen = canvas.getContext('2d',{alpha:false,willReadFrequently:true});
            const draw = pixelScale(screen);
            const baseline = [], scaled = [];
            for (let y = 40; y < 60; ++y) {
                ink.clearRect(0,0,640,400);
                if (filtered) {
                    ink.fillStyle = '#404040';
                    ink.fillRect(0,y-1,640,3);
                }
                ink.fillStyle = filtered ? '#808080' : '#ffffff';
                ink.fillRect(0,y,640,1);
                const read = () => {
                    const data = screen.getImageData(320,0,1,height).data;
                    return Array.from({length:height},(_,i) => data[4*i]);
                };
                screen.imageSmoothingEnabled = false;
                screen.drawImage(source,0,0,640,height);
                const nearest = read();
                draw(source,640,height,[32,16,416,384]);
                const next = read();
                baseline.push(nearest.reduce((a,b)=>a+b,0));
                scaled.push(next.reduce((a,b)=>a+b,0));
                if (height%400===0 && nearest.some((p,i)=>p!==next[i])) throw Error('Integer scale changed pixel values');
                const hud = screen.getImageData(500,0,1,height).data;
                if (hud.some((p,i)=>i%4===0&&p!==nearest[i/4])) throw Error('HUD did not retain nearest-neighbor scaling');
            }
            const span = values => Math.max(...values)-Math.min(...values);
            return {height,filtered,nearest:span(baseline),scaled:span(scaled)};
        }
        return [300,400,680,800,1080].flatMap(h=>[false,true].map(filtered=>measure(h,filtered)));
    },`data:text/javascript;base64,${module.toString('base64')}`);
    console.table(results);
    for (const {height,filtered,nearest,scaled} of results) {
        if (height%400===0) assert.equal(scaled,0);
        else assert(scaled<nearest/2,JSON.stringify({height,filtered,nearest,scaled}));
    }
} finally {
    await browser.close();
}
