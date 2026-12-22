const assert=require('node:assert/strict');
const {readdir,readFile}=require('node:fs/promises');
const {join,resolve}=require('node:path');
const [corePath,contentPath,uiPath]=process.argv.slice(2);
if(!corePath||!contentPath||!uiPath)throw Error('Usage: node match-header-test.cjs classic.js content PODDUI');
const create=require(resolve(corePath));
async function copy(fs,from,to){for(const item of await readdir(from,{withFileTypes:true})){if(item.isDirectory()){fs.mkdir(to+'/'+item.name);await copy(fs,join(from,item.name),to+'/'+item.name);}else fs.writeFile(to+'/'+item.name,await readFile(join(from,item.name)));}}
async function engine(){const c=await create();c.FS.mkdir('/content');c.FS.mkdir('/user');c.FS.mkdir('/user/REPLAY');await copy(c.FS,contentPath,'/content');c.FS.mkdir('/content/PODDUI');await copy(c.FS,uiPath,'/content/PODDUI');c._th03_classic_external_music(1);c._th03_classic_room_rank(3);c._th03_classic_room_seed(1234);return c;}
const position=c=>[c._th03_classic_point_x(),c._th03_classic_point_y(),c._th03_classic_point_x2(),c._th03_classic_point_y2()];
function header(c){const size=c._th03_classic_match_header();assert(size>0);const at=c._th03_classic_match_header_data();return c.HEAPU8.slice(at,at+size);}
function open(c,bytes){const at=c._malloc(bytes.length);try{c.HEAPU8.set(bytes,at);assert.equal(c._th03_classic_open_match_header(at,bytes.length),1);}finally{c._free(at);}}
(async()=>{
 const live=await engine(),viewer=await engine(),results=[];let roomFrame=0;
 try{
  assert.equal(live._th03_classic_create_versus(),1);
  for(let match=0;match<2;match++){
   let init,started=false;const rows=[];
   for(let n=0;n<4000;n++,roomFrame++){
    const before=live._th03_semantic_replay_samples(),select=live._th03_classic_scene()!==9;
    const a=select?(roomFrame%60<5?32:0):(roomFrame%120<40?8:4)|32,b=select?a:(roomFrame%90<30?4:8)|32;
    assert.equal(live._th03_classic_step_pair(a,b,select?a:0,0),0);
    const sample=live._th03_semantic_replay_samples();
    if(!started&&sample===1&&before===0){init=header(live);started=true;}
    if(started)rows.push({a,b,system:select?a:0,position:position(live),logicFrame:live._th03_classic_logic_frame(),hash:live._th03_semantic_state_hash()>>>0});
    if(started&&rows.length>=240)break;
   }
   assert(init&&rows.length===240);open(viewer,init);assert.equal(viewer._th03_classic_scene(),9,'replica enters battle directly');
   for(let i=0;i<rows.length;i++){
    const row=rows[i];assert.equal(viewer._th03_classic_step_pair(row.a,row.b,row.system,0),0);
    assert.deepEqual(position(viewer),row.position,'match '+match+' position at '+i);
    assert.equal(viewer._th03_classic_logic_frame(),row.logicFrame,'match replay logic frame at '+i);
    assert.equal(viewer._th03_semantic_state_hash()>>>0,row.hash,'match '+match+' full state at '+i);
   }
   results.push({match:match+1,headerBytes:init.length,compared:rows.length});
   console.log('PASS match',match+1,'header',init.length,'240 matching full states | no selection');
   if(!match){live._th03_classic_surrender(1,1);let returned=false;for(let n=0;n<3000;n++,roomFrame++){
    const key=n%60<5?32:0;assert.equal(live._th03_classic_step_pair(key,key,key,0),0);
    if(live._th03_classic_scene()===3){returned=true;break;}
   }assert(returned,'source returns to selection between matches');}
  }
  assert.equal(results.reduce((sum,result)=>sum+result.compared,0),480);
 }finally{live._th03_classic_destroy();viewer._th03_classic_destroy();}
})().catch(e=>{console.error(e);process.exitCode=1;});
