import {thprac128Label} from './thprac128.mjs';
import {THPRAC128_SPEED, validateThprac128Speed} from './thprac128-tools.mjs';

const toolLabels = {
  zh: ['无敌', '锁残', '锁Bomb', '锁火力', '锁时', '自动B', '永续BGM'],
  en: ['Invincible', 'Inf. Lives', 'Inf. Bombs', 'Inf. Power', 'Time Lock', 'Auto Bomb', 'Everlasting BGM'],
  ja: ['無敵', '残機減らない', 'ボム減らない', '霊力減らない', '残り時間減らない', '自動喰らいボム', '永遠に続くBGM'],
};
const gameplayLabels = {
  zh: ['游戏进行', '禁用X键', '禁用X同时禁用C键', '禁用Z键', '禁用Shift键', '始终按住Shift键', '练习模式快速re', '打开按键显示', '显示APS(每秒按键数)'],
  en: ['Gameplay', 'Disable X key', 'Disable C key when X is disabled', 'Disable Z key', 'Disable Shift key', 'Hold Shift', 'Fast retry in practice', 'Open key monitor', 'Show APS'],
  ja: ['ゲームプレイ', 'Xキー無効', 'Xキー無効時にCキーも無効', 'Zキー無効', 'Shiftキー無効', 'Shiftキーを押し続ける', '練習のクイックリトライ', 'キー表示', 'APSを表示'],
};
const languageText = {
  zh: ['作弊菜单','高级状态信息','练习选项','练习录像','录像槽','姓名','确认覆盖','保存','播放','编辑姓名','退格','空格','清空','更多游戏信息'],
  en: ['Cheat menu','Advanced status','Practice Options','Practice Replay','Replay slot','Name','Confirm overwrite','Save','Play','Edit name','Delete','Space','Clear','in game info'],
  ja: ['チートメニュー','詳細情報','練習オプション','練習リプレイ','スロット','名前','上書きを確認','保存','再生','名前入力','削除','空白','消去','in game info'],
};
const aboutSource = {
  zh: ['thprac 版本', '网站'],
  en: ['thprac version', 'Website'],
  ja: ['thprac ver.', 'ウェブサイト'],
};
const purpleSourceVersion = '2.2.2.7';
const purpleSourceUrl = 'https://github.com/RUEEE/thprac';

export function mountThprac128ToolsPanel({getOwner, getLocale, onOpen, onClose, onChange, getStatus,
  openPractice, onInputSettings = () => {}, getKeyState = () => null, getReplay, refreshReplay, saveReplay, watchReplay, loadLicense, openWebsite}) {
  let cheat = false, advanced = false, information = false, mobile = false, mobileVisible = false, captured = false;
  let draftOwner = null, appliedKey = '', message = '', license = '', loadingLicense = false;
  let slot = 0, name = 'PLAYER', overwrite = false, busy = false, replayExpanded = false;
  let expandAdvanced = null, expandInformation = null;
  const input = {disableX:false, disableC:true, disableZ:false, disableShift:false, forceShift:false, retry:false, monitor:false, aps:true};
  function gameplayOptions(ui, language) {
    const labels = gameplayLabels[language];
    if (!ui.heading(labels[0])) return;
    const old = JSON.stringify(input);
    for (const [index, key] of Object.keys(input).entries()) {
      ui.enabled(key !== 'disableC' || input.disableX, () => { input[key] = ui.checkbox(labels[index + 1], input[key]); });
    }
    if (JSON.stringify(input) !== old) onInputSettings({...input});
  }
  const locale = () => Object.hasOwn(languageText, getLocale()) ? getLocale() : 'zh';
  const label = key => thprac128Label(key, locale());
  function capture(value) {
    if (captured === value) return;
    captured = value;
    if (value) onOpen(true);
    else onClose(true);
  }
  function visibilityChanged() { onChange(); }
  function close() {
    if (!cheat && !advanced && !information && !mobileVisible && !captured) return;
    cheat = advanced = information = mobileVisible = false;
    expandAdvanced = expandInformation = null;
    capture(false);
    visibilityChanged();
  }
  function open(isAdvanced = false) {
    if (isAdvanced) {
      advanced = !captured && !advanced;
      if (mobile) { mobileVisible = advanced || mobileVisible; expandAdvanced = advanced; }
      if (advanced) void updateReplay();
    } else if (mobile) mobileVisible = !mobileVisible;
    else cheat = !cheat;
    capture(advanced);
    visibilityChanged();
  }
  function setMobile(enabled, visible) {
    if (mobile === enabled && mobileVisible === (enabled && visible)) return;
    mobile = enabled;
    mobileVisible = enabled && visible;
    if (!mobileVisible) { advanced = false; capture(false); }
    visibilityChanged();
  }
  function apply(action) {
    try { action(); message = ''; onChange(); }
    catch (error) { message = error.message; }
  }
  async function updateReplay() {
    try { await refreshReplay(); }
    catch (error) { message = error.message; }
  }
  async function replayAction(action) {
    if (busy) return;
    busy = true;
    try { message = await action() ?? ''; overwrite = false; }
    catch (error) { message = error.message; }
    finally { busy = false; }
  }
  function speedOptions(ui, owner) {
    const current = owner?.speedFor(owner.snapshot().frame) ?? THPRAC128_SPEED;
    const key = JSON.stringify(current);
    const reset = draftOwner !== owner || appliedKey !== key;
    draftOwner = owner;
    appliedKey = key;
    ui.enabled(!!owner && !owner.playback, () => {
      const next = ui.speed(current, reset, ['TH_FPS_ADJ','TH_FPS_FREE_ADJ','TH_FPS_RPY_SLOW','TH_FPS_RPY_FAST','TH_ADV_OPT_APPLY'].map(label));
      if (next) apply(() => owner.setSpeed(validateThprac128Speed(next)));
    });
  }
  function replayOptions(ui, copy) {
    const replay = getReplay();
    const choices = Array.from({length: 25}, (_, value) => ({value,
      label: `No.${String(value + 1).padStart(2, '0')}${replay.rows?.[value] ? ' · Replay' : ' · —'}`}));
    const next = ui.combo(copy[4], slot, choices);
    if (next !== slot) { slot = next; overwrite = false; }
    name = ui.input(copy[5], name, 9).replace(/[^\x20-\x7e]/g, '');
    if (mobile && ui.heading(copy[9])) {
      // Browsers cannot put a software keyboard on a canvas. The name also
      // supports direct ASCII typing through ImGui on keyboard devices.
      for (const row of ['ABCDEFGHI','JKLMNOPQR','STUVWXYZ','0123456789']) {
        for (const [index, char] of [...row].entries()) {
          if (index) ui.sameLine();
          if (ui.button(char) && name.length < 8) name += char;
        }
      }
      if (ui.button(copy[10])) name = name.slice(0, -1);
      ui.sameLine(); if (ui.button(copy[11]) && name.length < 8) name += ' ';
      ui.sameLine(); if (ui.button(copy[12])) name = '';
    }
    if (replay.rows?.[slot]) overwrite = ui.checkbox(copy[6], overwrite);
    ui.enabled(!busy && replay.canSave && !!name && (!replay.rows?.[slot] || overwrite), () => {
      if (ui.button(copy[7])) void replayAction(() => saveReplay({slot, name, overwrite}));
    });
    ui.sameLine();
    ui.enabled(!busy && replay.canWatch && !!replay.rows?.[slot], () => {
      if (ui.button(copy[8])) void replayAction(() => watchReplay(slot));
    });
  }
  return {
    open, close, setMobile,
    get isOpen() { return captured; },
    get overlayOpen() { return mobile && mobileVisible; },
    get visible() { return cheat || advanced || information || mobileVisible || input.monitor; },
    get fastRetry() { return input.retry; },
    get mobile() { return mobile; },
    get mobileVisible() { return mobileVisible; },
    get advanced() { return advanced; },
    toggleInfo() {
      information = !information;
      if (mobile) { mobileVisible = information || mobileVisible; expandInformation = information; }
      visibilityChanged();
    },
    render(ui, active) {
      if (!active) { capture(false); return; }
      if (expandAdvanced !== null) { ui.expand(1, expandAdvanced); expandAdvanced = null; }
      if (expandInformation !== null) { ui.expand(2, expandInformation); expandInformation = null; }
      const language = locale(), copy = languageText[language], localeIndex = ['zh','en','ja'].indexOf(language);
      const owner = getOwner(false), snapshot = owner?.snapshot();
      if (cheat || mobileVisible) ui.window(copy[0]+'###th128-cheat', 0, localeIndex, [10, 10, 0, 0], () => {
        ui.enabled(!!owner && !owner.playback, () => {
          for (const [index, name] of toolLabels[language].entries()) {
            const bit = 1 << index, set = Boolean(snapshot?.mask & bit);
            if (ui.hotkey(`F${index+1}: ${name}`, set) !== set) apply(() => owner.setMask(owner.snapshot().mask ^ bit));
          }
        });
        if (!mobile && ui.hotkey(`F8 / Tab: ${copy[13]}`, information) !== information) { information = !information; visibilityChanged(); }
      });
      if (advanced || mobileVisible) ui.window(label('TH_ADV_OPT')+'###th128-advanced', 1, localeIndex, [0, 0, 640, 480], () => {
        if (!mobile) { ui.text(label('TH_ADV_OPT')); ui.separator(); }
        if (ui.heading(label('TH_GAME_SPEED'), true)) speedOptions(ui, getOwner(true));
        gameplayOptions(ui, language);
        if (ui.heading(label('TH_ABOUT_THPRAC'))) {
          const [version, website] = aboutSource[language];
          ui.text(`${version} ${purpleSourceVersion}`);
          if (ui.button(`${website}: ${purpleSourceUrl}`)) openWebsite(purpleSourceUrl);
          ui.text(label('TH_ABOUT_THANKS').replace('%s', 'You!'));
          if (ui.heading(label('TH_ABOUT_SHOW_LICENCE'))) {
            if (!license && !loadingLicense) {
              loadingLicense = true;
              void loadLicense().then(value => { license = value; }).catch(error => { license = error.message; });
            }
            if (license) ui.scrollText(license);
          }
        }
        if (ui.button(copy[2])) { close(); openPractice(); }
        const replayOpen = ui.heading(copy[3]);
        if (replayOpen && !replayExpanded) void updateReplay();
        replayExpanded = replayOpen;
        if (replayOpen) replayOptions(ui, copy);
        if (message) ui.text(message);
        if (ui.button(label('TH_CLOSE'))) close();
      });
      if ((information || mobileVisible) && !advanced && !ui.advancedExpanded()) {
        const status = getStatus();
        if (status) ui.window(copy[1]+'###th128-information', 2, localeIndex, [516, 226, 120, 0], () => {
          ui.trackerRow('miss:', String(status.misses));
          ui.trackerRow('bomb:', String(status.bombs));
        });
        if (status && mobile) information = ui.informationExpanded();
      }
      const keyState = input.monitor && getKeyState();
      if (keyState && !advanced && !ui.advancedExpanded()) ui.keys(keyState.frame, keyState.held, input.aps);
      capture(mobile ? mobileVisible && ui.advancedExpanded() : advanced);
    },
  };
}
