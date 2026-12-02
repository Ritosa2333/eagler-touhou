import {createThprac128Session, THPRAC128_DEFAULTS, THPRAC128_STAGE_MAP, THPRAC128_SECTIONS,
  thprac128SectionChoices, thprac128Label} from './thprac128.mjs';

const resourceOptions = [
  ['motivation', 'TH128_MOTIVATION', 100000, 1],
  ['perfect_freeze', 'TH128_PERFECT_FREEZE', 30000, 1],
  ['ice_area', 'TH128_ICE_AREA', 3000, 1],
  ['ice_power', 'TH128_ICE_POWER', 10000, 1],
  ['score', 'TH_SCORE', 9999999990, 10],
];
const warpLabels = ['TH_NONE', 'TH_STAGE_PORTION', 'TH_MID_STAGE', 'TH_END_STAGE', 'TH_NONSPELL', 'TH_SPELL'];
const ranks = ['Easy', 'Normal', 'Hard', 'Lunatic', 'Extra'];
const messages = {
  zh: ['练习选项', '替换当前局，放弃未保存进度', '准备练习中…', '请先确认替换当前局', '练习局不计正常成绩与解锁', '章节', '发狂'],
  en: ['Option', 'Replace the current run and discard unsaved progress', 'Preparing practice…', 'Confirm replacing the current run', 'Practice excludes normal scores and unlocks', 'Chapter', 'Rage'],
  ja: ['オプション', '現在のプレイと未保存の進行を破棄する', '練習を準備中…', '現在のプレイを破棄することを確認してください', '練習は通常スコア・解禁の対象外です', 'チャプター', '発狂'],
};
const practiceBounds = {zh: [250, 90, 360, 360], en: [250, 90, 360, 360], ja: [245, 80, 370, 375]};

export function thprac128ResourceText(key, value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid practice resource');
  return key === 'score' ? String(value) : `${key === 'ice_area' ? value : Math.floor(value / 100)}%`;
}

export function mountThprac128Menu({settings, getAvailability, onFocusGame, onOpen, onVisibilityChange,
  onCancel, onRouteChange, onRouteKey, launch}) {
  let visible = false, routeOpen = false, focus = false, pending = null, disposed = false;
  let start = 0, mode = 0, path = 0, stage = 0, difficulty = 1, warp = 0, section = 0, phase = 0;
  let dialogue = false, replace = false, status = '';
  const resources = Object.fromEntries(resourceOptions.map(([key]) => [key, THPRAC128_DEFAULTS[key]]));
  const stageId = () => THPRAC128_STAGE_MAP[start][path][stage];
  const locale = () => Object.hasOwn(messages, settings.locale) ? settings.locale : 'zh';
  const label = key => thprac128Label(key, locale());
  const list = names => names.map((name, value) => ({value, label: name}));
  function setVisible(value) {
    if (visible === value) return;
    visible = value;
    onVisibilityChange(value);
  }
  function selectRoute(value) {
    if (start === value) return;
    start = value;
    path = stage = section = phase = 0;
    difficulty = value === 3 ? 4 : routeOpen ? Math.min(difficulty, 3) : 1;
    if (routeOpen) onRouteChange(start);
  }
  function launchOptions() {
    const actualStage = stageId();
    const selected = warp >= 2 ? THPRAC128_SECTIONS[section - 1] : null;
    return createThprac128Session({...(mode ? resources : {}), mode, stage: actualStage,
      section: !mode || !warp ? 0 : warp === 1 ? 10000 + (actualStage + 1) * 100 + section : section,
      phase: mode && selected ? phase : 0, dlg: Boolean(mode && selected?.dlg && dialogue)}, difficulty);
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
    if (availability.inRun && !replace) { status = messages[locale()][3]; return; }
    if (restart && !availability.practiceSession) return;
    const controller = new AbortController();
    const current = () => pending === controller && !disposed && !controller.signal.aborted;
    try {
      const selected = restart ? createThprac128Session(availability.practiceSession.params, availability.practiceSession.difficulty) : launchOptions();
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
      if (start !== selection) { start = selection; path = stage = section = phase = 0; }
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
          const startLabel = label('TH128_START')+'###th128-start';
          selectRoute(ui.combo(startLabel, start, list(['A','B','C','EX'].map(name => label('TH128_START_'+name)))));
          if (focus) { ui.focus(startLabel); focus = false; }
          const nextMode = ui.combo(label('TH_MODE'), mode, list([label('TH128_NORMAL_PLAY'), label('TH128_PRACTICE_MODE')]));
          if (mode !== nextMode) { mode = nextMode; replace = false; }
          if (mode) {
            if (start !== 3) {
              const prefix = 'TH128_PATHDESC_'+String.fromCharCode(65 + start);
              const nextPath = ui.combo(label('TH128_PATH'), path, list([label(prefix+'1'), label(prefix+'2')]));
              const nextStage = ui.combo(label('TH_STAGE'), stage, list(['1','2','3']));
              if (path !== nextPath || stage !== nextStage) { path = nextPath; stage = nextStage; section = phase = 0; }
              if (!routeOpen) difficulty = ui.combo(label('TH_DIFFICULTY'), difficulty, list(ranks.slice(0, 4)));
            }
            const nextWarp = ui.combo(label('TH_WARP'), warp, list(warpLabels.map(label)));
            if (warp !== nextWarp) { warp = nextWarp; section = phase = 0; }
            if (warp) {
              const choices = thprac128SectionChoices(stageId(), warp, language);
              const nextSection = warp === 1
                ? ui.number(copy[5], section || 1, 1, choices.length, 1, {format: choices[section - 1]?.label ?? choices[0].label})
                : ui.combo(label(warpLabels[warp]), section, choices);
              if (section !== nextSection) { section = nextSection; phase = 0; dialogue = false; }
              const selected = warp >= 2 ? THPRAC128_SECTIONS[section - 1] : null;
              if (selected?.dlg) dialogue = ui.checkbox(label('TH_DLG'), dialogue);
              if (selected?.phaseMax) phase = ui.combo(label('TH_PHASE'), phase,
                list(['P1', 'P2', 'P3', copy[6]].slice(0, selected.phaseMax + 1)));
            }
            for (const [key, title, max, step] of resourceOptions) {
              const options = key === 'score' ? {drag: true} : {format: thprac128ResourceText(key, resources[key]).replace('%', '%%')};
              resources[key] = ui.number(label(title), resources[key], 0, max, step, options);
            }
          }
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
