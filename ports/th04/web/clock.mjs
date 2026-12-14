export class FrameClock {
    constructor(){this.reset();}
    reset(){this.last=null;this.credit=0;this.steps=0;}
    add(time){
        const elapsed=this.last===null?0:Math.max(0,time-this.last);
        this.last=time;
        // Limit a single stall, not the time saved toward a slow frame (14 fps = 71.4 ms).
        this.credit+=Math.min(.07,elapsed/1000);
        this.steps=0;
        return elapsed;
    }
    due(period){return this.steps<4 && this.credit+Math.min(.001,period/10)+1e-9>=period;}
    consume(period){
        if(!Number.isFinite(period)||period<=0)throw Error('Invalid TH04 frame period');
        if(!this.due(period))return false;
        this.credit-=period;
        this.steps++;
        if(this.steps===4 && this.credit>=period)this.credit%=period;
        return true;
    }
}
export class PresentationClock {
    constructor(){this.reset();}
    reset(){this.next=-Infinity;}
    present(time,limit){
        if(limit && time+.001<this.next)return false;
        const start=Number.isFinite(this.next)?this.next:time;
        this.next=limit?Math.max(start+1000/60,time-100):time+1000/60;
        return true;
    }
    fresh(time,limit,steps,period){return steps>0 && this.present(time,limit && period<1/60-1e-9);}
}

export function startClock(m,onScene,onError,onQuit) {
    const clock=new FrameClock(), display=new PresentationClock();
    let last=-1,paused=false;
    function focus() {
        const stop=document.hidden||!document.hasFocus();
        if(paused===stop)return;
        paused=stop;
        m._th05_focus(+!stop);
        clock.reset();
        display.reset();
    }
    document.addEventListener('visibilitychange',focus);
    window.addEventListener('focus',focus);
    window.addEventListener('blur',focus);
    function frame(now) {
        try {
            if(!paused) {
                clock.add(now);
                let smooth=false;
                // Draw every tick into the FBO. Only the final one is visible per rAF.
                while(clock.consume(m._th05_frame_seconds())) {
                    smooth=m._th05_motion(clock.credit/m._th05_frame_seconds(),0);
                    if(!m._th05_tick(1))throw Error('游戏已停止，请刷新页面重新启动');
                    m._th05_post_present();
                    const scene=m._th05_scene();
                    if(!scene && !m._th05_alive()){onQuit().catch(onError);return;}
                    if(last!==scene){last=scene;onScene(scene);}
                }
                const period=m._th05_frame_seconds();
                const extra=!clock.steps && m._th05_motion(clock.credit/period,1);
                if(extra || display.fresh(now,!smooth,clock.steps,period))m._th05_present();
            }
            requestAnimationFrame(frame);
        } catch(e){onError(e);}
    }
    requestAnimationFrame(frame);
}
