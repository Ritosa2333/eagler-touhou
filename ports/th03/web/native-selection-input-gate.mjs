const SELECT_INPUT_MASK=0x3f;

export function createSelectionInputGate(selection){
 const mask=selection?SELECT_INPUT_MASK|256|512:SELECT_INPUT_MASK;
 let previousScene=null,blocked=[false,false];
 return {
  apply(scene,inputs,frame){
   if(scene!==3){previousScene=scene;blocked=[false,false];return inputs;}
   if(previousScene!==3){selection?.reset();blocked=inputs.map(value=>!!(value&mask));}
   previousScene=scene;
   const gated=inputs.map((value,seat)=>{
    if(!blocked[seat])return value;
    if(value&mask)return value&~mask;
    blocked[seat]=false;
    return value;
   });
   if(!selection)return gated;
   selection.step(gated,frame);
   return [0,0];
  },
  allowsPreview(seat){return previousScene===3&&!blocked[seat];},
  capture(){return {previousScene,blocked:[...blocked]};},
  restore(state){previousScene=state.previousScene;blocked=[...state.blocked];},
 };
}
