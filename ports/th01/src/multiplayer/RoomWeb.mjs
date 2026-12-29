// The controller shares no memory with the game. Keep scalar accessors for
// the existing replay format, while live correction copies one opaque row.
export function installControls(game,module) {
  const core=game.core,settings=game.settings;
  const {exports:api}=new WebAssembly.Instance(module,{th01:{
    th_get:core.th_get,th_menu_input:core.th_menu_input,th_menu_open:core.th_menu_open,
    th_set_pause_overlay:core.th_set_pause_overlay,th_continue:core.th_continue,
    th_step:core.th_step,th_net_checksum:core.th_net_checksum,
    reset:()=>game.reset(),
    debug(edge,count) {
      if(edge&16384)core.th_debug_invincible(!core.th_get(43,0));
      for(let i=0;i<count;i++)if(edge&[512,1024,8192][i])core.th_debug_hit(i,1);
      if(edge&2048){
        if(core.th_get(60,0)>=0)core.th_stage_command(20,0,core.th_get(61,0),0,0,0);
        else core.th_stage_command(15,0,0,0,0,0);
      }
    },
  }});
  const players=settings.players,host=game.hostSlot;
  if(![2,3].includes(players)||!Number.isInteger(host)||host<0||host>=players||api.size()!==24)
    throw Error('TH01 room controller layout mismatch');
  api.configure(players,host,!!settings.lifeCompensation,settings.restartVote===true,!!settings.qa);
  const state=new Uint32Array(api.memory.buffer,api.state(),6);
  const field=index=>({configurable:true,get:()=>index===2?state[index]|0:state[index],set:value=>{state[index]=value;}});
  Object.defineProperties(game,{
    frame:field(0),resultFrames:field(1),pauseWait:field(2),
    previous:{configurable:true,get:()=>state[0]?[...state.subarray(3,3+players)]:[],set:row=>state.set(row,3)},
  });
  game.controls={
    advance(inputs) {
      if(inputs.length!==players)throw Error('TH01 input row has the wrong number of players');
      return !!api.advance(inputs[0],inputs[1],inputs[2]??0);
    },
    checksum:()=>api.checksum()>>>0,
    capture:()=>state.slice(),
    restore(frame,row) {
      if(row.length!==state.length||row[0]!==frame)throw Error('TH01 stale control snapshot');
      state.set(row);
    },
  };
}
