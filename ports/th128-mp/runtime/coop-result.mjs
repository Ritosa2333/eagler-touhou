const resultReasons=new Map([
  ['left','ended'],['completed','ended'],['time-limit','time-limit'],['cleared','cleared'],['team-over','team-over'],
]);

// Only the confirmed run can publish a recording. The Launcher owns the UI.
export function createCoopResult({signal,makeFile,publish,onError}){
  let result=null,suspended=false;
  function emit(){
    publish(!result||suspended?null:{reason:result.reason,recording:!!result.file,saved:result.saved});
  }
  function clear(){result=null;suspended=false;emit();}
  signal.addEventListener('abort',clear,{once:true});
  return Object.freeze({
    clear,
    suspend(value){suspended=value;emit();},
    async show(value){
      const reason=value?.active&&resultReasons.get(value.result);
      if(signal.aborted||!reason){result=null;emit();return;}
      const current={reason,file:null,saved:value.saved===true};
      result=current;emit();
      if(!value.replayBytes)return;
      try{
        const file=await makeFile(value.replayBytes);
        if(result===current&&!signal.aborted){current.file=file;emit();}
      }catch(error){if(result===current&&!signal.aborted)onError(error);}
    },
    file(){return suspended?null:result?.file??null;},
    saved(file){if(result?.file===file){result.saved=true;emit();}},
  });
}
