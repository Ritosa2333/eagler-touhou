import {createThprac128Session, thprac128Label} from './thprac128.mjs';

const messages = {
  zh: ['练习选项', '替换当前局，放弃未保存进度', '准备练习中…', '请先确认替换当前局', '练习局不计正常成绩与解锁', '章节', '发狂'],
  en: ['Option', 'Replace the current run and discard unsaved progress', 'Preparing practice…', 'Confirm replacing the current run', 'Practice excludes normal scores and unlocks', 'Chapter', 'Rage'],
  ja: ['オプション', '現在のプレイと未保存の進行を破棄する', '練習を準備中…', '現在のプレイを破棄することを確認してください', '練習は通常スコア・解禁の対象外です', 'チャプター', '発狂'],
};
const practiceBounds = {zh: [250, 90, 360, 360], en: [250, 90, 360, 360], ja: [245, 80, 370, 375]};

export function mountThprac128Menu({settings, getAvailability, onFocusGame, onOpen, onVisibilityChange,
  onCancel, onRouteChange, onRouteKey, launch}) {
  let visible = false, routeOpen = false, focus = false, pending = null, disposed = false;
  let start = 0, mode = 0, difficulty = 1, selection = null;
  let replace = false, status = '';
  const locale = () => Object.hasOwn(messages, settings.locale) ? settings.locale : 'zh';
  const label = key => thprac128Label(key, locale());
  function setVisible(value) {
    if (visible === value) return;
    visible = value;
    onVisibilityChange(value);
  }
  function close({focus: moveFocus = true} = {}) {
    pending?.abort();
    pending = null;
    setVisible(false);
    replace = false;
    if (moveFocus) onFocusGame();
  }
  function back() { close(); onCancel(); }
  async function begin(restart = false) {
    const availability = getAvailability();
    if (!visible || pending || !settings.enabled || !availability.ready || availability.busy) return;
    if (routeOpen && !mode && !restart) {
      close({focus: false});
      onRouteKey('KeyZ');
      return;
    }
    if (!restart && !selection) return;
    if (availability.inRun && !replace) { status = messages[locale()][3]; return; }
    if (restart && !availability.practiceSession) return;
    const controller = new AbortController();
    const current = () => pending === controller && !disposed && !controller.signal.aborted;
    try {
      const selected = restart ? createThprac128Session(availability.practiceSession.params, availability.practiceSession.difficulty) : createThprac128Session(selection, difficulty);
      pending = controller;
      status = messages[locale()][2];
      const receipt = await launch(selected, {signal: controller.signal, isCurrent: current});
      if (!current()) return;
      if (receipt?.stageId !== selected.params.stage + 1 || receipt.difficulty !== selected.difficulty ||
          JSON.stringify(receipt.session?.params) !== JSON.stringify(selected.params) ||
          selected.params.mode && (receipt.nativeTainted !== true || receipt.normalModeClear !== false))
        throw new Error('TH128 native practice launch receipt differs');
      pending = null;
      close();
    } catch (error) {
      if (current() || !pending && !controller.signal.aborted) status = error.message;
    } finally { if (pending === controller) pending = null; }
  }
  return {
    get isOpen() { return visible; },
    open({route = false} = {}) {
      const availability = getAvailability();
      if (disposed || visible || pending || !settings.enabled || !availability.ready || availability.busy) return;
      routeOpen = route;
      if (!route) mode = 1;
      selection = {mode, stage: start * 5};
      replace = false;
      status = '';
      focus = true;
      setVisible(true);
      onOpen({route});
    },
    close, back,
    dismissTitleRoute() { if (routeOpen && visible && !pending) close({focus: false}); },
    confirmTitleRoute() {
      if (!visible || !routeOpen) return false;
      if (mode) { void begin(); return true; }
      close({focus: false});
      return false;
    },
    syncRoute(selection, rank) {
      if (!routeOpen || !visible || selection < 0 || selection > 3) return;
      start = selection;
      difficulty = selection === 3 ? 4 : rank;
    },
    keyDown(event, ui) {
      if (!visible) return false;
      const code = ['KeyC', 'ControlLeft'].includes(event.code) ? 'KeyZ' : event.code;
      if (!ui?.busy() && ['Escape', 'KeyX', 'KeyZ', 'Enter'].includes(code)) {
        event.preventDefault();
        if (!event.repeat) {
          if (code === 'Escape' || code === 'KeyX') back();
          else void begin();
        }
      } else { event.preventDefault(); ui?.key(event, true); }
      return true;
    },
    render(ui) {
      if (!visible) return;
      const language = locale(), copy = messages[language], available = getAvailability(), editable = !pending && !available.busy;
      // The normal-play panel needs one extra row for the browser's touch actions.
      const bounds = mode ? practiceBounds[language] : language === 'en' ? [250, 290, 360, 116] : [290, 290, 280, 116];
      ui.window(copy[0]+'###th128-practice', -1, ['zh', 'en', 'ja'].indexOf(language), bounds, () => {
        ui.text(copy[0]);
        ui.separator();
        ui.enabled(editable, () => {
          const next = ui.practice(start, difficulty, mode, focus, routeOpen);
          focus = false;
          if (mode !== next.params.mode) replace = false;
          if (routeOpen && start !== next.origin) onRouteChange(next.origin);
          start = next.origin;
          difficulty = next.difficulty;
          selection = next.params;
          mode = selection.mode;
          if (available.inRun) replace = ui.checkbox(copy[1], replace);
          if (ui.button(label('TH_BEGIN'))) void begin();
          ui.sameLine();
          ui.enabled(!!available.practiceSession, () => { if (ui.button(label('TH_RESTART'))) void begin(true); });
        });
        ui.sameLine();
        if (ui.button(label('TH_CLOSE'))) back();
        if (mode || status) ui.text(status || copy[4]);
      });
    },
    dispose() { disposed = true; close({focus: false}); },
  };
}
