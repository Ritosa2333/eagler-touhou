import assert from 'node:assert/strict';
import test from 'node:test';
import {FrameClock,startClock} from '../web/clock.mjs';

test('saved practice speeds advance at the selected rate, including native slowdown', () => {
    for(const hz of [60,144]) {
        for(const fps of [1,7,14,28,56,168]) {
            for(const delay of [1,2]) {
                const clock=new FrameClock();
                let ticks=0;
                for(let i=0;i<=10*hz;i++) {
                    clock.add(i*1000/hz);
                    while(clock.consume(delay/fps))ticks++;
                }
                assert.equal(ticks,10*fps/delay,`${hz} Hz, ${fps} fps, delay ${delay}`);
            }
        }
    }
});

test('fast forward does not leave a backlog after returning to normal speed', () => {
    const clock=new FrameClock();
    for(let i=0;i<=60;i++) {
        clock.add(i*1000/60);
        while(clock.consume(1/6000)) {}
    }
    clock.add(1017);
    assert.ok(clock.consume(1/56));
    assert.ok(!clock.consume(1/56));
});

test('intermediate refreshes show motion without consuming input or committing sound', t => {
    const raf=[];
    const listeners={addEventListener(){}};
    globalThis.window=globalThis.document=listeners;
    globalThis.requestAnimationFrame=fn=>raf.push(fn);
    t.after(()=>{delete globalThis.window;delete globalThis.document;delete globalThis.requestAnimationFrame;});
    let ticks=0,commits=0,swaps=0,enabled=true;
    const fractions=[];
    startClock({
        _th05_frame_seconds:()=>1/14,
        _th05_tick:()=>++ticks,
        _th05_post_present:()=>++commits,
        _th05_scene:()=>4,
        _th05_motion:(fraction,redraw)=>{
            if(!ticks || !enabled || !redraw)return 0;
            fractions.push(fraction);
            return 1;
        },
        _th05_present:()=>++swaps,
    },()=>{},e=>{throw e;});
    for(const time of [0,40,72,88,104,120])raf.shift()(time);
    assert.deepEqual([ticks,commits,swaps],[1,1,4]);
    assert.ok(fractions[0]>0 && fractions[0]<fractions[1] && fractions[1]<fractions[2] && fractions[2]<1);
    enabled=false;
    for(const time of [136,152,168])raf.shift()(time);
    assert.deepEqual([ticks,commits,swaps],[2,2,5]);
});
