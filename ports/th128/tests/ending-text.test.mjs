import assert from 'node:assert/strict';
import {test} from 'node:test';
import {endingTextCommands} from '../site/runtime/native-ending-pixels.mjs';

function endingMessage(lines){
  const header=Buffer.alloc(12);
  header.writeUInt32LE(1);
  header.writeUInt32LE(12,4);
  const commands=lines.map(line=>{
    let key=0x77,step=7;
    const bytes=Buffer.concat([line,Buffer.from([0])]).map(byte=>{
      const encoded=byte^key;
      key=(key+step)&255;
      step=(step+16)&255;
      return encoded;
    });
    return Buffer.concat([Buffer.from([0,0,3,bytes.length]),bytes]);
  });
  return Buffer.concat([header,...commands,Buffer.alloc(4)]);
}

test('ending text consumes the leading layout control and keeps its indentation',()=>{
  const message=endingMessage([Buffer.from('3c6c243e20a1a1d4c2','hex')]);
  assert.deepEqual(endingTextCommands(message,'zh'),[{slot:0,color:0xffffff,text:' 　月'}]);
});

test('ending text preserves Japanese and English punctuation and slots',()=>{
  const japanese=endingMessage([Buffer.from('81758c8e8176','hex')]);
  assert.equal(endingTextCommands(japanese,'ja')[0].text,'「月」');
  const english=endingMessage([Buffer.from('An opening —'),Buffer.from('Keep < and > in the line.')]);
  assert.deepEqual(endingTextCommands(english,'en').map(({slot,text})=>[slot,text]),[
    [0,'An opening —'],[1,'Keep < and > in the line.']
  ]);
});
