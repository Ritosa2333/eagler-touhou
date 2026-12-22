const $=id=>document.getElementById(id);
const presets=[['直连',0,0,0],['80 ms',80,0,0],['150 ms',150,0,0],['200 ms',200,0,0],['200 ± 50 ms',200,50,0],['弱网',200,50,5]];
const sliders=['rtt','jitter','loss'].map($);
let run,peers,playing=false,ready=0,held=new Set();
function show(s){$('state').textContent=s;}
function config(){
    return {target:+$('target').value,rtt:+$('rtt').value,jitter:+$('jitter').value,loss:+$('loss').value};
}
function broadcast(type,value){
    for(const p of peers)p.frame.contentWindow.postMessage({type,value},p.origin);
}
function refresh(){
    $('jitter').max=Math.min(200,+$('rtt').value);
    sliders.forEach((e,i)=>e.nextElementSibling.textContent=(i===1?'±':'')+e.value+(i===2?'%':' ms'));
    presets.forEach((p,i)=>$('modes').children[i].setAttribute('aria-pressed',sliders.every((e,j)=>+e.value===p[j+1])));
    broadcast('config',config());
}
for(const [label,...values] of presets){
    const btn=document.createElement('button');btn.textContent=label;
    btn.onclick=()=>{sliders[1].max=200;sliders.forEach((e,i)=>e.value=values[i]);refresh();};
    $('modes').append(btn);
}
for(const slider of sliders)slider.oninput=refresh;
$('target').onchange=refresh;
$('cut').onclick=()=>{
    broadcast('cut',500);$('cut').classList.add('cutting');
    setTimeout(()=>$('cut').classList.remove('cutting'),500);
};
$('reset').onclick=()=>broadcast('reset');
$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();
function setup(){
    playing=false;ready=0;held.clear();run=crypto.randomUUID();
    show('加载中');$('start').disabled=$('cut').disabled=true;
    $('sync').textContent='校验帧 · —';$('gap').textContent='最大间隔 · —';
    $('views').replaceChildren();
    peers=[0,1,2].map(i=>{
        const el=document.createElement('article'),origin='http://127.0.0.'+(1+i)+':'+location.port;
        el.innerHTML='<div class="meta"><b>'+(i+1)+'P</b><span>'+(i?'自动':'手动')+'</span><output></output></div>';
        const frame=document.createElement('iframe');
        frame.src=origin+'/device.html?seat='+i+'&run='+run;
        frame.title=(i+1)+'P';frame.tabIndex=-1;
        el.append(frame);$('views').append(el);
        return {origin,frame,out:el.querySelector('output')};
    });
    refresh();
}
$('start').onclick=()=>{
    playing=true;show('连接中');$('start').disabled=true;broadcast('start',config());
};
$('restart').onclick=setup;
addEventListener('message',e=>{
    const d=e.data;
    if(d?.run!==run)return;
    const p=peers[d.seat];
    if(!p||e.origin!==p.origin||e.source!==p.frame.contentWindow)return;
    if(d.type==='ready'){
        p.out.textContent='就绪';
        if(++ready===3){show('待开始');$('start').disabled=false;}
    }
    if(d.type==='error'||d.type==='end'){
        playing=false;show(d.value||'本局结束');$('cut').disabled=true;
    }
    if(d.type!=='stats'||!playing)return;
    const s=p.stats=d.value;
    p.out.textContent=(s.fps??'–')+' FPS   '+(s.rtt??'–')+' ms   '+s.inputDelay+'f   F'+s.confirmed;
    if(peers.every(o=>o.stats?.confirmed)){
        $('cut').disabled=false;
        const min=Math.min(...peers.map(o=>o.stats.checkedFrame));
        $('sync').textContent='校验帧 · '+min;
        $('gap').textContent='最大间隔 · '+Math.max(...peers.map(o=>o.stats.gap))+' ms';
        show('联机中');
    }
});
const buttons={ArrowUp:1,ArrowDown:2,ArrowLeft:4,ArrowRight:8,KeyX:16,KeyZ:32,ShiftLeft:64,ShiftRight:64,Escape:128,Enter:256};
function keys(tap=0){
    let mask=0;
    for(const code of held)mask|=buttons[code];
    peers[0].frame.contentWindow.postMessage({type:'key',value:{mask,tap}},peers[0].origin);
}
for(const type of ['keydown','keyup'])addEventListener(type,e=>{
    if(!playing||!buttons[e.code])return;
    e.preventDefault();
    if(e.repeat)return;
    if(type==='keydown')held.add(e.code);else held.delete(e.code);
    keys(type==='keydown'?buttons[e.code]:0);
});
addEventListener('blur',()=>{held.clear();keys();});
setup();
