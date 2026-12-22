// The practice UI uses 480 logical rows. The game occupies rows [40,440).
export function canvasPoint(message,rect){
 return {...message,x:(message.x-rect.left)*640/rect.width,y:(message.y-rect.top)*480/rect.height};
}
export function hostedPoint(message,rect,width,height){
 return canvasPoint({...message,x:message.x*width,y:message.y*height},rect);
}
export function createPointerRouter(module,touch){
 const pending=new Map();
 return {
  pointer(message,mouse=false){
   if(message.type==='down')pending.delete(message.id);
   const type={down:0,move:1,up:2}[message.type];
   const route=module._th05_pointer(type,message.id,message.x,message.y,+mouse);
   const gamePoint={...message,y:40+message.y*400/480};
   if(route===2&&type===0)pending.set(message.id,gamePoint);
   if(route===3){const down=pending.get(message.id);pending.delete(message.id);if(down)touch.pointer(down);}
   if(type===2)pending.delete(message.id);
   if(!mouse&&route!==1&&route!==2&&route!==4)touch.pointer(gamePoint);
   return route;
  },
  cancel(){pending.clear();module._th05_pointer_cancel();},
 };
}
