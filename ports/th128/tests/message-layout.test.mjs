import {readFileSync} from 'node:fs';
import test from 'node:test';import assert from 'node:assert/strict';import * as draws from '../site/runtime/draw.mjs';
test('MSG subtitle layout decodes actual bytes and preserves speaker positions and inline controls',()=>{
 assert.equal(typeof draws.messageTextLayout,'function');
 const state={active:true,x:180,y:256,speaker:0,font:4,lines:[[0x82,0xb3,0x81,0x5b,0x82,0xc1,0x82,0xc4,0x82,0xc6]]};
 const left=draws.messageTextLayout(state,'ja');assert.equal(left[0].text,'さーってと');assert.equal(left[0].x,180);assert.equal(left[0].align,'left');
 const right=draws.messageTextLayout({...state,x:480,speaker:1},'ja');assert.equal(right[0].x,480);assert.equal(right[0].align,'right');
 const controlled=draws.messageTextLayout({...state,lines:[[...new TextEncoder().encode('|8,18,....')],state.lines[0]]},'ja');
 assert.equal(controlled[0].text,'....');assert.equal(controlled[0].x,188);assert.equal(controlled[0].y,274);assert.equal(controlled[1].y,283);
 const ruby=draws.messageTextLayout({...state,lines:[[...new TextEncoder().encode('|8,18,....')],state.lines[0],[...new TextEncoder().encode('|12,15,....')],state.lines[0]]},'ja',{originalJapanese:true});
 assert.deepEqual(ruby.map(({x,y,rubyPitch})=>[x,y,rubyPitch]),[[190,277,18],[182,283,undefined],[194,302,15],[182,308,undefined]]);
 assert.deepEqual(draws.messageTextLayout({...state,active:false},'ja'),[]);assert.throws(()=>draws.messageTextLayout({...state,x:Infinity},'ja'));
});

test('English dialogue retains accented letters and punctuation from UTF-8',()=>{
 const text='A cup of saké — just one.';
 const state={active:true,x:480,y:256,speaker:1,font:4,lines:[[...new TextEncoder().encode(text)]]};
 const [line]=draws.messageTextLayout(state,'en');
 assert.equal(line.text,text);
 assert.equal(line.align,'right');
});

test('the displayed line follows its ANM fade after the message text is cleared',()=>{
 const pose={visible:true,alpha:0.625,sx:1,sy:1,offsetY:0};
 const hidden={...pose,visible:false,alpha:0};
 const state={active:false,x:0,y:0,speaker:0,font:4,lines:[],
  displayedText:{x:496,y:224,speaker:1,lines:[[0x82,0xa0]]},textPoses:[pose,hidden,pose,hidden]};
 const [line]=draws.messageTextLayout(state,'ja');
 assert.equal(line.text,'あ');
 assert.equal(line.x,496);
 assert.equal(line.y,251);
 assert.equal(line.align,'right');
 assert.equal(line.alpha,0.625);
 assert.deepEqual(draws.messageTextLayout({...state,textPoses:Array(4).fill(hidden)},'ja'),[]);
});

test('original right-side Japanese dialogue gives both rows the same left edge',()=>{
 const lineOf=(length)=>Array.from({length:length*2},(_,index)=>index%2?0xa0:0x82);
 const state={active:true,x:496,y:224,speaker:1,font:4,lines:[lineOf(13),lineOf(11)]};
 const rows=draws.messageTextLayout(state,'ja',{originalJapanese:true});
 assert.deepEqual(rows.map(({x,y,align,outlineAlpha})=>[x,y,align,outlineAlpha]),
  [[228,251,'left',0],[228,276,'left',0]]);
});

test('Simplified Chinese dialogue fits the native bubble width for both speakers',()=>{
 const chineseLine=length=>Array.from({length:length*2},(_,i)=>i%2?0xa1:0xd2);
 const state={active:true,x:180,y:256,speaker:0,font:4,lines:[chineseLine(4),chineseLine(10)]};
 for(const speaker of [0,1]){
   const rows=draws.messageTextLayout({...state,speaker},'zh');
   assert.deepEqual(rows.map(({maxWidth,align})=>[maxWidth,align]),
    [[184,speaker?'right':'left'],[184,speaker?'right':'left']]);
 }
});

test('managed stage text is positioned over the game canvas and ignores pointer input',()=>{
 const styles=readFileSync(new URL('../site/managed.css',import.meta.url),'utf8');
 const rule=styles.match(/#dialogue-text\s*\{([^}]+)\}/)?.[1]??'';
 assert.match(rule,/position:\s*absolute/);
 assert.match(rule,/inset:\s*0\s*;/);
 assert.match(rule,/pointer-events:\s*none/);
});

test('localized readings use a small outlined row anchored to their dialogue',()=>{
 const annotation=[...new TextEncoder().encode('|12,14,'),0xc3,0xfb,0xd7,0xd6];
 const line=Array.from({length:20},(_,i)=>i%2?0xd6:0xd7);
 const state={active:true,x:320,y:100,speaker:1,font:4,lines:[line,annotation,line]};
 const [body,ruby,second]=draws.messageTextLayout(state,'zh');
 assert.equal(body.align,'right');
 assert.deepEqual([ruby.text,ruby.localizedRuby,ruby.font,ruby.y,ruby.x,ruby.align,ruby.outlineAlpha],
   ['名字',true,8,147,156,'left',1]);
 assert.equal(second.y,154);
 const [englishRuby]=draws.messageTextLayout({...state,speaker:0,lines:[
   [...new TextEncoder().encode('|12,14,reading')],[...new TextEncoder().encode('A full line of dialogue')],
 ]},'en');
 assert.deepEqual([englishRuby.font,englishRuby.y,englishRuby.x,englishRuby.outlineAlpha],[8,120,332,1]);
});
