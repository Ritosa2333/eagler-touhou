const assert = require('node:assert/strict');
const {mkdir, readdir, readFile, writeFile} = require('node:fs/promises');
const {join, resolve} = require('node:path');

async function mount(fs, source, target) {
  fs.mkdir(target);
  for (const entry of await readdir(source, {withFileTypes:true})) {
    const from=join(source,entry.name), to=target+'/'+entry.name;
    if(entry.isDirectory()) await mount(fs,from,to);
    else if(entry.isFile()) fs.writeFile(to,await readFile(from));
  }
}

async function run() {
  const [module,content,packs,output,ui]=process.argv.slice(2);
  const engine=await require(resolve(module))(), fs=engine.FS;
  await mount(fs,content,'/content');
  fs.mkdirTree('/content/PODDUI'); fs.mkdir('/content/story'); fs.mkdir('/story-samples');
  for(const name of ['unifont.otf','cp932.bin','menu.ttf']) fs.writeFile('/content/PODDUI/'+name,await readFile(join(ui,name)));
  for(const name of ['zh-CN','zh-TW']) fs.writeFile('/content/story/'+name+'.t3st',await readFile(join(packs,name+'.t3st')));
  await mkdir(output,{recursive:true});
  const results=[];
  const locales=['ja','en','zh-CN','zh-TW'];
  for(const [index,locale] of locales.entries()) {
    const language=index+1;
    assert.equal(engine._th03_story_test(language),0,locale);
    const bytes=Buffer.from(fs.readFile('/story-samples/'+language+'.bin'));
    assert.equal(bytes.length,127*8);
    results.push(Array.from({length:127},(_,i)=>[bytes.readUInt32LE(i*8),bytes.readUInt32LE(i*8+4)]));
    for(const scene of [0,9,18,27,28]) {
      const path='/story-samples/'+language+'-'+scene+'.ppm';
      if(fs.analyzePath(path).exists) await writeFile(join(output,locale+'-'+scene+'.ppm'),fs.readFile(path));
    }
  }
  for(let i=0;i<127;i++) {
    for(const index of [2,3]) assert.equal(results[index][i][0],results[0][i][0],`source timing scene ${i}, ${locales[index]}`);
    for(const index of [1,2,3]) assert.notEqual(results[index][i][1],results[0][i][1],`translated pixels scene ${i}, ${locales[index]}`);
  }
  console.log('TH03 story: 28 cutscenes and 99 quote blocks per locale; Chinese timing/audio/input traces match Japanese');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
