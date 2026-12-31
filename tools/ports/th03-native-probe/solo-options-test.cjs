const {readdir,readFile}=require('node:fs/promises'),{resolve,join}=require('node:path');const assert=require('node:assert/strict');const create=require(resolve(process.argv[2]));async function copy(m,dir,dst){for(const e of await readdir(dir,{withFileTypes:true})){const p=dst+'/'+e.name;if(e.isDirectory()){m.FS.mkdir(p);await copy(m,join(dir,e.name),p)}else if(e.isFile())m.FS.writeFile(p,await readFile(join(dir,e.name)))}}
(async()=>{const m=await create();m.FS.mkdir('/content');m.FS.mkdir('/user');m.FS.mkdir('/user/REPLAY');await copy(m,process.argv[3],'/content');m.FS.mkdir('/content/PODDUI');await copy(m,process.argv[4],'/content/PODDUI');m._th03_classic_external_music(1);console.log('create',m._th03_classic_create());let tick=0,commands=[];function step(input=0,n=1){for(let i=0;i<n;i++){let r=m._th03_classic_step_pair(input,0,input,0);tick++;const ptr=m._th03_classic_audio_commands(),count=m._th03_classic_audio_command_count();for(let j=0;j<count;j++){const at=ptr+j*4;commands.push([m.HEAPU8[at],m.HEAPU8[at+2]|(m.HEAPU8[at+3]<<8)]);}if(r!==0)throw Error('tick '+tick+' result '+r+' scene '+m._th03_classic_scene());}}function press(x){step(x,5);step(0,25)}step(0,150);console.log('title',m._th03_classic_scene());for(let i=0;i<7;i++)press(2);press(32);assert.equal(m._th03_classic_scene(),2,'entered game options');
press(1);press(4);press(2); // Audio, soundtrack.
commands=[];press(4);
assert.ok(commands.some(([type,value])=>type===10&&value===0),'driver switches off');
assert.ok(!commands.some(([type])=>type===1),'off does not play a song');
commands=[];press(8);
assert.ok(commands.some(([type,value])=>type===10&&value===1),'driver switches to FM');
assert.ok(commands.some(([type])=>type===1),'FM plays the menu music');
commands=[];press(4);
assert.ok(commands.some(([type,value])=>type===10&&value===0),'driver returns to off');
press(2);press(4);
assert.equal(m._th03_classic_master_volume(),95,'master volume responds');
press(2);press(4);
assert.equal(m._th03_classic_music_volume(),95,'music volume responds');
press(0x1000);step(0,60);
assert.equal(m.FS.analyzePath('/user/PODD.CFG').exists,true,'settings written');m._th03_classic_destroy();assert.equal(m._th03_classic_create(),1);const ptr=m._th03_classic_audio_commands(),count=m._th03_classic_audio_command_count();const startup=Array.from({length:count},(_,i)=>[m.HEAPU8[ptr+i*4],m.HEAPU8[ptr+i*4+2]]);assert.ok(startup.some(([type,value])=>type===10&&value===0),'off driver survives restart');assert.equal(m._th03_classic_master_volume(),95,'saved volume restored');assert.equal(m._th03_classic_music_volume(),95,'saved music volume restored');console.log('Options audio and persistence passed');})().catch(error=>{console.error(error);process.exitCode=1;});
