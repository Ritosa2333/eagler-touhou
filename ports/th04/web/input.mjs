export function configurePractice(m) {
    const languages = {'zh-CN':'zh-CN','zh-TW':'zh-TW','ja-JP':'ja-JP','en-US':'en-US',
        'lang_zh-hans':'zh-CN','lang_zh-hant':'zh-TW',lang_ja:'ja-JP',lang_en:'en-US'};
    const language = languages[new URLSearchParams(location.search).get('lang')];
    if(language)m.ccall('th05_language_configure', null, ['string','string'], [language, language]);
    m._th05_practice_configure(1);
}

export const localPlayers = ({2:2,3:3})[new URLSearchParams(location.search).get('players')] ?? 1;

export function configureCoop(m) {
    const params = new URLSearchParams(location.search);
    m._th04_local_players(localPlayers);
    m._th04_coop_rules(Number(params.get('spares') ?? 2), Number(params.get('bombs') ?? 3),
        +(params.get('challenge')==='1'));
}

export function bindInput(m, canvas) {
    const held = new Set();
    const layouts = [
        {KeyW:1,KeyS:2,KeyA:4,KeyD:8,KeyG:16,KeyF:32,KeyH:64},
        {KeyI:1,KeyK:2,KeyJ:4,KeyL:8,KeyO:16,KeyU:32,KeyP:64},
    ].slice(0,localPlayers-1);
    const masks = [0,0];
    function clear() {
        held.clear();
        masks.fill(0);
        m._th04_local_input(...masks);
        m._th05_clear();
    }
    const keypad = {Numpad1:97,Numpad3:99,Numpad7:103,Numpad9:105};
    const code = e => keypad[e.code] ?? (e.code === 'ShiftLeft' ? 160 : e.code === 'ShiftRight' ? 161 : e.keyCode);
    function key(e) {
        if (document.activeElement === canvas && !e.altKey && !e.metaKey && !e.repeat &&
            e.type === 'keydown' && /^Key[A-Z]$/.test(e.code)) m._th04_about_letter(e.code.charCodeAt(3));
        for (const [seat,layout] of layouts.entries()) {
            const bit = layout[e.code];
            if (!bit || e.altKey || e.metaKey || document.activeElement !== canvas) continue;
            e.preventDefault();
            if (e.type==='keydown') masks[seat] |= bit;
            else masks[seat] &= ~bit;
            m._th04_local_input(...masks);
            return;
        }
        const k = code(e);
        if ((e.metaKey || e.altKey || (e.ctrlKey && k===82)) && !held.has(k)) return;
        if (document.activeElement !== canvas && !held.has(k)) return;
        if (![8,9,13,16,17,27,32,33,34,35,36,37,38,39,40,45,46,65,68,70,74,75,81,82,83,85,88,90,97,99,103,105,160,161].includes(k)
            && !(k >= 112 && k <= 118) && k !== 123 && !(k >= 48 && k <= 57)) return;
        e.preventDefault();
        if (e.repeat) return;
        if (e.type === 'keydown') held.add(k); else held.delete(k);
        m._th05_key(k, +held.has(k));
    }
    for (const type of ['keyup','keydown']) window.addEventListener(type,key);
    canvas.addEventListener('blur',clear);
    window.addEventListener('blur',clear);
    canvas.addEventListener('wheel', e => {
        if (document.activeElement !== canvas || e.ctrlKey) return;
        e.preventDefault();
        m._th04_wheel(-Math.sign(e.deltaY));
    }, {passive:false});
    for (const type of ['pointerdown','pointermove','pointerup','pointercancel']) {
        canvas.addEventListener(type, e => {
            const r = canvas.getBoundingClientRect();
            const x = 640*(e.clientX-r.left)/r.width, y = 480*(e.clientY-r.top)/r.height;
            if (type==='pointerdown') { canvas.focus(); canvas.setPointerCapture(e.pointerId); }
            m._th05_pointer(type==='pointermove' ? 1 : type==='pointerdown' ? 0 : 2,e.pointerId,x,y,1);
        });
    }
}
