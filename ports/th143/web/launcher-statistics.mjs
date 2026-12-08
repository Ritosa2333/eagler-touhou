import {decodeScore, createScore} from './score-codec.mjs';

export function scoreStatistics(score) {
  const progress=Object.entries(score.records).map(([key,[attempts,clears,highScore]])=>{
    const [day,scene]=key.split('-').map(Number);
    // NativeScore.hpp / 004196e0: the file stores ten-point units.
    return {character:day-1,shot:scene-1,difficulty:'normal',cleared:clears>0,oneCreditClear:null,clearCount:clears,playCount:attempts,bestScore:(highScore*10)>>>0,playtimeSeconds:null};
  });
  return {progress,playtimeSeconds:Number(score.general.playCentis)/100,playCount:progress.reduce((n,row)=>n+row.playCount,0)};
}
export async function readNativeLauncherStatistics() {
  const database=await new Promise((resolve,reject)=>{
    let missing=false;const req=indexedDB.open('/savesth143');
    req.onupgradeneeded=()=>{missing=true;req.transaction.abort();};
    req.onerror=()=>missing?resolve(null):reject(req.error);req.onsuccess=()=>resolve(req.result);
  });
  if(!database)return scoreStatistics(createScore());
  try{
    const row=await new Promise((resolve,reject)=>{const req=database.transaction('FILE_DATA').objectStore('FILE_DATA').get('/savesth143/scoreth143.dat');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
    return scoreStatistics(row?decodeScore(row.contents):createScore());
  }finally{database.close();}
}
