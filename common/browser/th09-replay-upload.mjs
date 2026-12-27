import {validReplayGrant,uploadReplay} from './competition-replay-upload.mjs';
export const validTh09ReplayGrant=grant=>validReplayGrant({...grant,game:'th09'});
export const uploadTh09Replay=(grant,bytes,apiOrigin='')=>uploadReplay({...grant,game:'th09'},bytes,apiOrigin);
export function reportTh09ReplayUpload(grant,receipt,socket){
  if(grant?.notify!==true||typeof receipt!=='string'||socket?.readyState!==1)return false;
  socket.send(JSON.stringify({type:'th09-replay-saved',receipt}));return true;
}
