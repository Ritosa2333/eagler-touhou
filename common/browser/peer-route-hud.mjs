export function createPeerRouteHud(hudCanvas, state) {
    let element = null;
    function close() {
        element?.remove();
        element = null;
    }
    function refresh() {
        const status = state.routeSwitchStatus();
        if (!status || !hudCanvas?.isConnected || document.hidden) return close();
        const language = document.documentElement.lang;
        const words = /^ja/i.test(language) ? ['切替','切替中…'] :
            /^en/i.test(language) ? ['Switch','Switching…'] : ['切换','正在切换…'];
        if (!element) {
            const row = document.createElement('div');
            const button = document.createElement('button');
            const label = document.createElement('span');
            row.style.cssText = 'position:fixed;z-index:10;display:flex;align-items:center;gap:7px;color:#f2f5f0;font:12px/1.3 system-ui;text-shadow:0 1px 2px #000;white-space:nowrap;pointer-events:none';
            button.type = 'button';
            button.style.cssText = 'pointer-events:auto;padding:2px 6px;background:#171514;color:inherit;font:inherit';
            button.textContent = words[0];
            button.addEventListener('mousedown', event => event.preventDefault());
            button.addEventListener('click', () => {
                state.confirmRouteSwitch();
                refresh();
            });
            label.setAttribute('role','status');
            row.append(button,label);
            document.body.append(row);
            element = row;
        }
        const bounds = hudCanvas.getBoundingClientRect();
        const row = element;
        row.style.right = Math.max(12, innerWidth - bounds.right + 12) + 'px';
        row.style.bottom = Math.max(30, innerHeight - bounds.bottom + 30) + 'px';
        row.firstElementChild.hidden = status.switching;
        const label = status.switching ? words[1] : (state.playerCount > 2 ? 'P' + (status.peerId + 1) + ' | ' : '') +
            status.from + ' ' + (status.fromMs ?? '--') + ' ms \u2192 ' + status.to + ' ' + status.toMs + ' ms';
        if (row.lastElementChild.textContent !== label) row.lastElementChild.textContent = label;
    }
    return {refresh, close};
}
