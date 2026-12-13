export function configurePractice(m) {
    const languages = {'zh-CN':'zh-CN','zh-TW':'zh-TW','ja-JP':'ja-JP','en-US':'en-US',
        'lang_zh-hans':'zh-CN','lang_zh-hant':'zh-TW',lang_ja:'ja-JP',lang_en:'en-US'};
    const language = languages[new URLSearchParams(location.search).get('lang')];
    if(language)m.ccall('th05_language_configure', null, ['string','string'], [language, language]);
    m._th05_practice_configure(1);
}

export function bindInput(m, canvas) {
    const held = new Set();
    const keypad = {Numpad1:97,Numpad3:99,Numpad7:103,Numpad9:105};
    const code = e => keypad[e.code] ?? (e.code === 'ShiftLeft' ? 160 : e.code === 'ShiftRight' ? 161 : e.keyCode);
    function key(e) {
        const k = code(e);
        if ((e.metaKey || e.altKey || (e.ctrlKey && k===82)) && !held.has(k)) return;
        if (document.activeElement !== canvas && !held.has(k)) return;
        if (![8,9,13,16,17,27,32,33,34,35,36,37,38,39,40,45,46,65,68,70,81,82,83,85,88,90,97,99,103,105,160,161].includes(k)
            && !(k >= 112 && k <= 118) && k !== 123 && !(k >= 48 && k <= 57)) return;
        e.preventDefault();
        if (e.repeat) return;
        if (e.type === 'keydown') held.add(k); else held.delete(k);
        m._th05_key(k, +held.has(k));
    }
    for (const type of ['keyup','keydown']) window.addEventListener(type,key);
    canvas.addEventListener('blur', () => { held.clear(); m._th05_clear(); });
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
