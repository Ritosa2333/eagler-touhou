// Each process owns one WASM world. Only confirmed input enters the engine.
export function createPeer(m,seat) {
    document.title='TH04 · P'+(seat+1);
    const codes=['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyX','KeyZ','ShiftLeft','ControlLeft','Escape','Enter'];
    const native=[38,40,37,39,88,90,160,17,27,13];
    const layouts=[codes,['KeyW','KeyS','KeyA','KeyD','KeyG','KeyF','KeyH'],
        ['KeyI','KeyK','KeyJ','KeyL','KeyO','KeyU','KeyP']];
    const held=new Set();
    const taps=new Set();
    function key(e) {
        if (!layouts.some(keys=>keys.includes(e.code))) return;
        e.preventDefault();
        if (e.type==='keyup') held.delete(e.code);
        else if (!e.repeat) { held.add(e.code); taps.add(e.code); }
    }
    window.addEventListener('keydown',key);
    window.addEventListener('keyup',key);
    window.addEventListener('blur',()=>{held.clear();taps.clear();});
    function sample() {
        const inputs=[0,0,0];
        layouts.forEach((keys,i)=>keys.forEach((code,bit)=>{
            if (held.has(code)||taps.has(code)) inputs[i || seat]|=1<<bit;
        }));
        taps.clear();
        return inputs;
    }
    let frame=0;
    function advance([number,one,two,three]) {
        if (number!==frame) throw Error('Unexpected frame '+number);
        native.forEach((code,i)=>m._th05_key(code,(one>>i)&1));
        m._th04_local_input(two,three);
        m._th05_motion(1,0);
        if (!m._th05_tick(1)) throw Error('TH04 stopped at '+frame);
        m._th05_post_present();
        m._th05_present();
        return {frame:++frame,scene:m._th05_scene(),hash:m._th04_coop_hash(),
                period:m._th05_frame_seconds(),inputs:sample()};
    }
    return {advance,seat,get frame(){return frame;}};
}
