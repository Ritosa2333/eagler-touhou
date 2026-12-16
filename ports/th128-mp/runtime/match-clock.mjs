const step=1000/60,epsilon=1e-7,discontinuityMs=250,maxDebt=step*3;

// Only presentation timestamps add game time. An input callback can spend an
// already due tick without waiting for the next draw, but never predicts.
// The parallel preview waits one tick before predicting. Co-op can use its
// negotiated rollback window on the first presentation tick.
export function createMatchClock({stepFrame,predictWhenDue=false,liveCoop=false}){
  if(typeof stepFrame!=='function')throw new TypeError('A synchronous multiplayer frame consumer is required');
  let last=null,credit=0,inside=false,slowFrame=false;
  const idle=(stalled=false)=>({advanced:0,stalled,reason:null});
  function reset(){last=null;credit=0;slowFrame=false;}
  function pump(mayPredict){
    if(inside)throw new Error('Reentrant multiplayer clock');
    inside=true;let advanced=0,reason=null;
    try{
      while(credit+epsilon>=step){
        const result=stepFrame({allowPrediction:mayPredict&&(predictWhenDue||credit+epsilon>=step*2)});
        if(typeof result?.advanced!=='boolean')throw new Error('Multiplayer frame consumer must return its step status');
        if(!result.advanced){
          reason=result.reason??null;
          if(reason!=='waiting-input')reset();
          break;
        }
        credit=Math.max(0,credit-step);advanced++;
      }
    }finally{inside=false;}
    return {advanced,stalled:false,reason};
  }
  function advance(now,active){
    if(!Number.isFinite(now))throw new Error('Invalid multiplayer presentation timestamp');
    if(!active){reset();return idle();}
    if(last===null){last=now;return idle();}
    const elapsed=now-last;last=now;
    if(elapsed<0||elapsed>discontinuityMs){
      const retry=slowFrame&&liveCoop&&elapsed>discontinuityMs;
      slowFrame=liveCoop&&elapsed>discontinuityMs;
      credit=retry?step:0;
      // Let a delayed packet complete the due tick. Never invent a remote input.
      return retry?{...pump(false),stalled:true}:idle(true);
    }
    slowFrame=false;
    credit=Math.min(maxDebt,credit+elapsed);return pump(true);
  }
  // Read-only presentation phase; input prediction and the 60 Hz debt are unchanged.
  const presentationPhase=()=>last===null?1:Math.min(1,Math.max(0,credit/step));
  return Object.freeze({advance,input:()=>last===null?idle():pump(false),reset,presentationPhase});
}
