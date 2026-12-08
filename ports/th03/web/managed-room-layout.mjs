export function mountManagedRoom(){
 const screen=document.querySelector('#screen');screen.innerHTML='<canvas id="canvas" width="640" height="400" tabindex="0"></canvas><canvas id="versus-pause-surface" aria-hidden="true" hidden style="position:absolute;inset:0;margin:auto;width:min(100%,160vh);height:min(100%,62.5vw);pointer-events:none"></canvas><div id="cover" hidden></div>';
}
