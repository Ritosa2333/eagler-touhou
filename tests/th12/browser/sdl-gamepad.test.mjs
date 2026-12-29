import {application} from '../helpers/application.mjs';
import {entry, loadGame} from '../port.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const {PreviewInput} = await loadGame('src/preview-input.mjs');

// Independent axes, including corners outside a radius-.5 circle but inside
// the original square. Exactly 50% stays neutral; crossing either side acts.
const cases=[
  [0,0,0],[.3,-.3,0],[.49,-.49,0],[.5,-.5,0],[-.5,.5,0],
  [.5001,0,128],[-.5001,0,64],[0,.5001,32],[0,-.5001,16],
  [.6,.4,128],[.4,-.6,16],[.6,.6,160],[-.6,-.6,80],
  [.6,-.6,144],[-.6,.6,96],[1,-1,144]
];
function pad(x,y){return {connected:true,axes:[x,y],buttons:Array.from({length:16},()=>({pressed:false}))};}

test('legacy and preview gamepads use the original square 50% deadzone',()=>{
  let device;
  const context={navigator:{getGamepads:()=>[device]},joyCaptureRelease:false,
    model:{state:{}},assets:{managed:false},profile:{settings:{joyButtons:{shoot:0,bomb:1,focus:2,pause:9,skip:5}}},
    managedInput:{pad:()=>null}};
  const sample=application(entry,context).run('padInput');
  for(const [x,y,expected] of cases){
    device=pad(x,y);
    assert.equal(sample().value,expected,'legacy '+[x,y]);
    assert.equal(new PreviewInput().sample(0,device).held,expected,'preview '+[x,y]);
  }
  device=pad(.49,-.49);device.buttons[12].pressed=device.buttons[15].pressed=true;
  assert.equal(sample().value,144,'d-pad bypasses the analog deadzone');
  assert.equal(new PreviewInput().sample(0,device).held,144);
  device=pad(0,0);device.buttons[0].pressed=true;
  assert.equal(sample().value,1);assert.equal(new PreviewInput().sample(0,device).held,1);
  context.assets.managed=true;context.managedInput.pad=()=>0;
  device=pad(1,-1);assert.equal(sample().value,0,'Launcher neutral overrides local axes');
  context.managedInput.pad=()=>64;assert.equal(sample().value,64,'Launcher custom mappings keep ownership');
});
