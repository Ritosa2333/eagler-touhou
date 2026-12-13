import assert from 'node:assert/strict';
import test from 'node:test';
import {FrameClock} from '../web/clock.mjs';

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
