const assert = require('node:assert/strict');
const {readdir, readFile} = require('node:fs/promises');
const {join, resolve} = require('node:path');
const create = require(resolve(process.argv[2]));
async function copy(fs, from, to) {
  for (const item of await readdir(from, {withFileTypes:true})) {
    if (item.isDirectory()) {fs.mkdir(to+'/'+item.name); await copy(fs,join(from,item.name),to+'/'+item.name);}
    else fs.writeFile(to+'/'+item.name,await readFile(join(from,item.name)));
  }
}
(async()=>{
  const core=await create();
  try {
    core.FS.mkdir('/content');core.FS.mkdir('/user');core.FS.mkdir('/user/REPLAY');
    await copy(core.FS,process.argv[3],'/content');
    core.FS.mkdir('/content/PODDUI');await copy(core.FS,process.argv[4],'/content/PODDUI');
    core._th03_classic_external_music(1);core._th03_classic_room_rank(3);core._th03_classic_room_seed(1234);
    assert.equal(core._th03_classic_create_versus(),1);
    const step=(key=0)=>assert.equal(core._th03_classic_step_pair(key,key,key,0),0);
    function until(check,label,confirm=false) {
      for(let frame=0;frame<2000;frame++){if(check())return;step(confirm&&frame%60<5?32:0);}
      assert.fail(label);
    }
    until(()=>core._th03_classic_surrender_allowed(),'native battle starts',true);
    const characters=[0,1].map(seat=>core._th03_selection_index(seat));
    assert(characters.every(value=>Number.isInteger(value)&&value>=0&&value<9),'battle retains canonical character IDs');
    core._th03_classic_surrender(1,1);
    until(()=>core._th03_classic_scene()===12,'native victory scene');
    assert.equal(core._th03_classic_match_winner(),0,'winner is known before dismissing WIN');
    assert.equal(core._th03_classic_match_serial(),1,'one result at battle completion');
    assert.deepEqual([0,1].map(seat=>core._th03_selection_index(seat)),characters,'character IDs survive the victory scene');
    const {normalizeMatch}=await import('../../../common/contracts/competition.mjs');
    const {bindDuel,acceptMatchStats,playerStats}=await import('../../../services/relay/src/competition-room-stats.mjs');
    const result=normalizeMatch('th03',{start:0,frames:120,winner:core._th03_classic_match_winner(),characters});
    assert(result,'actual native result survives the frontend contract');
    const room={id:'th03mp-native-test',lobby:{startSerial:1,seats:[{clientId:'host'},{clientId:'guest'}]}};
    const run={lobbyClientIds:['host','guest']};bindDuel(room,run);
    assert.equal(acceptMatchStats(room,run,'host',{...result,serial:1}),true);
    assert.equal(playerStats(room,'host').wins,1);assert.equal(playerStats(room,'guest').losses,1);
    assert.equal(acceptMatchStats(room,run,'host',{...result,serial:1}),false,'duplicate results do not add wins');
    assert.equal(core._th03_classic_replay_serial(),0,'native replay still awaits its ending');
    for(let frame=0;frame<180;frame++)step();
    assert.equal(core._th03_classic_match_serial(),1,'waiting on WIN does not duplicate results');
    until(()=>core._th03_classic_scene()===3,'return to selection',true);
    assert.equal(core._th03_classic_match_serial(),1);
    assert.equal(core._th03_classic_replay_serial(),1,'finished native replay becomes available later');
    assert(core._th03_classic_replay_size()>0);
    console.log('PASS actual th03 winner at battle completion | WIN idle has one result | native replay seals on return');
  } finally {core._th03_classic_destroy();}
})().catch(error=>{console.error(error);process.exitCode=1;});
