const SELECT_INPUT_MASK=0x3f;

export function createSelectionInputGate(){
 let previousScene=null,blocked=[false,false];
 return {
  apply(scene,inputs){
   if(scene!==3){previousScene=scene;blocked=[false,false];return inputs;}
   if(previousScene!==3)blocked=inputs.map(value=>!!(value&SELECT_INPUT_MASK));
   previousScene=scene;
   return inputs.map((value,seat)=>{
    if(!blocked[seat])return value;
    if(value&SELECT_INPUT_MASK)return value&~SELECT_INPUT_MASK;
    blocked[seat]=false;
    return value;
   });
  },
  capture(){return {previousScene,blocked:[...blocked]};},
  restore(state){previousScene=state.previousScene;blocked=[...state.blocked];},
 };
}
