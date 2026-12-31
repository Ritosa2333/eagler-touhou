import {Button as UiButton} from '../../ui/controls';
import {PRODUCT_GAMES} from '../../../src/contracts/product-catalog.mts';
import {touchMovementUsesJoystick} from '../../../src/launcher/game-preferences.mts';
import {functionKeyGames, nativePracticeKeyGames} from '../../../src/launcher/touch-function-key.mts';
import type {PlayerTouchSnapshot} from '../../services/player-touch';
import type {SettingsSnapshot} from '../../models/game-settings';
import {useLocale} from '../../i18n';
import {ChevronRight} from 'lucide-react';
import {JOYSTICK_DIRECTIONS, usesTh075DirectionPad} from '../../services/player-joystick';
const Resize = () => <span className="touch-layout-resize-handle" aria-hidden="true">↘</span>;
function padPoint(angle: number, radius: number) {
  return [50 + Math.cos(angle) * radius, 50 + Math.sin(angle) * radius];
}
function DirectionPad() {
  return <svg className="touch-direction-pad" viewBox="0 0 100 100" aria-hidden="true">
    {JOYSTICK_DIRECTIONS.map(direction => {
      const angle = direction * Math.PI / 4, start = angle - Math.PI / 8 + .025, end = angle + Math.PI / 8 - .025;
      const a = padPoint(start, 47), b = padPoint(end, 47), c = padPoint(end, 15), d = padPoint(start, 15), p = padPoint(angle, 33);
      const path = `M ${a} A 47 47 0 0 1 ${b} L ${c} A 15 15 0 0 0 ${d} Z`;
      return <g key={direction} data-joystick-direction={direction}>
        <path d={path}/><g transform={`translate(${p[0]} ${p[1]}) rotate(${direction * 45})`}><ChevronRight x={-8} y={-8} width={16} height={16} strokeWidth={2.5}/></g>
      </g>;
    })}
  </svg>;
}
/** Authored touch geometry/labels. Editor controls select/move; they never send
 * live Runtime input. All native input ownership stays with the Runtime host. */
export function TouchControlPreview({settings, live, spectator = false, fireEnabled = true, editing = false, hideBomb = false}: {settings: SettingsSnapshot; live?: PlayerTouchSnapshot; spectator?: boolean; fireEnabled?: boolean; editing?: boolean; hideBomb?: boolean}) {
  const {t} = useLocale(), {options} = settings, game = PRODUCT_GAMES[settings.gameId];
  const directionPad = usesTh075DirectionPad(settings.gameId, options.touchMovementMode);
  const th01Slide = settings.gameId === 'th01';
  const th19Charge = settings.gameId === 'th19';
  const th03Charge = settings.gameId === 'th03';
  const th128Freeze = settings.gameId === 'th128';
  const actions = 'touchActions' in game ? game.touchActions : null;
  const heldFire = game.touchFire.mode === 'held-key', heldFocus = th01Slide || options.touchFocusMode === 'hold-button';
  const focusOn = live?.focusEnabled ?? false, fireOn = heldFire ? live?.heldFire ?? false : live?.fireEnabled ?? fireEnabled;
  const touchSurfaceVisible = !spectator && options.touchEnabled || editing;
  const nativeKeys = nativePracticeKeyGames.has(settings.gameId);
  const nativePractice = nativeKeys && !settings.multiplayer;
  const browserPractice = 'practiceUI' in game && game.practiceUI === 'browser' && !nativeKeys;
  const thpracVisible = !spectator && (nativeKeys ? nativePractice : options.thpracTouchControlsEnabled) && (options.touchEnabled || editing) &&
    (!browserPractice || (!settings.multiplayer && options.thpracEnabled && !settings.context?.practiceKeyboardOnly));
  const extraU = 'thpracExtraFunctionKeys' in game && game.thpracExtraFunctionKeys.includes('U');
  return <>
    <nav className={`touch-hud${actions ? " native-actions" : ""}`} id="touchHud" aria-label={t('touch.leftControls')}>
      {actions ? <>
        <UiButton variant="unstyled" className={`touch-focus${(live?.actionButtons||0)&actions.focus.bit?' is-on':''}`} id="touchFocus" data-touch-layout-control="focus" type="button" aria-pressed={!!((live?.actionButtons||0)&actions.focus.bit)} aria-label={actions.focus.label+' '+t(actions.focus.descriptionKey)}><strong>{actions.focus.label}</strong><small>{t(actions.focus.descriptionKey)}</small><Resize/></UiButton>
        <UiButton variant="unstyled" className={`touch-fire${(live?.actionButtons||0)&actions.fire.bit?' is-on':''}`} id="touchFire" data-touch-layout-control="fire" type="button" aria-pressed={!!((live?.actionButtons||0)&actions.fire.bit)} aria-label={actions.fire.label+' '+t(actions.fire.descriptionKey)}><strong>{actions.fire.label}</strong><small>{t(actions.fire.descriptionKey)}</small><Resize/></UiButton>
        <UiButton variant="unstyled" className={`touch-bomb${(live?.actionButtons||0)&actions.bomb.bit?' is-on':''}`} id="touchBomb" data-touch-layout-control="bomb" type="button" hidden={hideBomb} aria-pressed={!!((live?.actionButtons||0)&actions.bomb.bit)} aria-label={actions.bomb.label+' '+t(actions.bomb.descriptionKey)}><span className="touch-icon">{actions.bomb.label}</span><strong>{t(actions.bomb.descriptionKey)}</strong><Resize/></UiButton>
        <UiButton variant="unstyled" className={`touch-dash${(live?.actionButtons||0)&actions.function.bit?' is-on':''}`} id="touchFunction" data-touch-layout-control="function" type="button" aria-pressed={!!((live?.actionButtons||0)&actions.function.bit)} aria-label={actions.function.label+' '+t(actions.function.descriptionKey)}><strong>{actions.function.label}</strong><small>{t(actions.function.descriptionKey)}</small><Resize/></UiButton>
      </> : <>
      <UiButton variant="unstyled" className={`touch-focus${focusOn ? ' is-on' : ''}`} id="touchFocus" data-touch-layout-control="focus" type="button" aria-pressed={focusOn} hidden={!th01Slide && options.touchFocusMode === 'two-finger'} aria-label={t(th01Slide ? 'touch.th01Slide' : 'touch.focus') + t(heldFocus ? 'touch.actionHold' : 'touch.actionToggle')}><strong><span className="touch-action-name">{t(th01Slide ? 'touch.th01Slide' : 'touch.focus')}</span><span className="touch-action-mode">{t(heldFocus ? 'touch.actionHold' : 'touch.actionToggle')}</span></strong><small>{t(th01Slide ? 'touch.th01SlideHold' : heldFocus ? 'touch.holdFocus' : 'touch.tapToggle')}</small><Resize/></UiButton>
      <UiButton variant="unstyled" className={`touch-fire${fireOn ? ' is-on' : ''}`} id="touchFire" data-touch-layout-control="fire" type="button" aria-pressed={fireOn} aria-label={t('touch.fire') + t(heldFire ? 'touch.actionHold' : 'touch.actionToggle')}><strong><span className="touch-action-name">{t('touch.fire')}</span><span className="touch-action-mode">{t(heldFire ? 'touch.actionHold' : 'touch.actionToggle')}</span></strong><small>{t(game.touchFire.labelKey)}</small><Resize/></UiButton>
      <UiButton variant="unstyled" className={`touch-function touch-fire${th19Charge||th03Charge?' touch-charge':''}${live?.functionDown?' is-on':''}`} id="touchFunction" data-touch-layout-control="function" type="button" aria-pressed={live?.functionDown ?? false} aria-label={th128Freeze ? `Z ${t('touch.actionHold')}` : th03Charge ? `${t('th19.charge')} ${t('touch.actionHold')}` : t(th19Charge?'th19.touchChargeHint':'touch.specialFunction')} hidden={spectator || !functionKeyGames.has(settings.gameId)}><span className="touch-icon" aria-hidden="true">{th128Freeze?'Z':th19Charge?'X':th03Charge?'⇧':'C'}</span><strong>{t(th128Freeze?'touch.actionHold':th19Charge||th03Charge?'th19.charge':'touch.specialFunction')}</strong><small>{t(th128Freeze||th03Charge?'touch.actionHold':th19Charge?'th19.touchChargeHint':'touch.functionKeyHint')}</small><Resize/></UiButton>
      <UiButton variant="unstyled" className="touch-bomb" id="touchBomb" data-touch-layout-control="bomb" type="button" hidden={hideBomb}><span className="touch-icon">{th19Charge?'C':'B'}</span><strong>BOMB</strong><Resize/></UiButton>
      </>}
    </nav>
    <div className={`touch-joystick${actions ? " native-joystick" : ""}${directionPad ? ' direction-pad' : ''}`} id="touchJoystick" data-touch-layout-control="joystick" aria-label={t(directionPad ? 'touch.movement.directionPad' : 'touch.joystickAria')} role="application" hidden={!(touchMovementUsesJoystick(options.touchMovementMode) && touchSurfaceVisible)}><div className="touch-joystick-base"><i className="touch-joystick-ring" aria-hidden="true"/>{directionPad && <DirectionPad/>}<b className="touch-joystick-knob" id="touchJoystickKnob" aria-hidden="true"/></div><Resize/></div>
    <UiButton variant="unstyled" className="touch-escape" id="touchEscape" data-touch-layout-control="escape" type="button" aria-label={t('touch.escapeAria')} title={t('touch.escapeTitle')}>ESC<Resize/></UiButton>
    <UiButton variant="unstyled" className="touch-restart" id="touchRestart" data-touch-layout-control="restart" type="button" aria-label="R" title={t('touch.restartTitle')} hidden={!options.restartButtonEnabled}>R<Resize/></UiButton>
    <UiButton variant="unstyled" className="touch-thprac-tab" id="touchThpracTab" data-touch-layout-control="thpracTab" data-thprac-key="Tab" type="button" hidden><strong>Tab</strong><small>Tracker</small><Resize/></UiButton>
    <div className={`touch-thprac-menu${nativePractice?' native-practice-touch-keys':''}`} id="touchThpracMenu" data-touch-layout-control="thpracMenu" hidden={!thpracVisible || (!nativePractice && !editing && !!live?.thpracPracticeOpen)}>
      <UiButton variant="unstyled" className="touch-thprac-backspace" id="touchThpracBackspace" type="button" aria-expanded={nativePractice ? undefined : live?.thpracMenuOpen ?? false}>{nativePractice ? 'Backspace' : t('touch.cheatsAndSettings')}</UiButton>
      <UiButton variant="unstyled" className="touch-thprac-backspace" id="touchNativePracticeF12" type="button" data-thprac-key="F12" hidden={!nativePractice}>F12</UiButton>
      {!th128Freeze && <div className="touch-thprac-function-keys" id="touchThpracFunctionKeys" hidden>
        {([['F12','touch.advancedMenu'],['F1','touch.invincible'],['F2','touch.infiniteLives'],['F3','touch.infiniteBombs'],['F4','touch.infinitePower'],['F5','touch.timeLock'],['F6','touch.autoBomb'],['F7','touch.enemyBgm'],['U','touch.enemyInvincible']] as const).map(([key, label]) => <UiButton variant="unstyled" key={key} type="button" data-thprac-key={key} hidden={key === 'U' && !extraU}><strong>{key}</strong><small>{t(label)}</small></UiButton>)}
      </div>}<Resize/>
    </div>
  </>;
}
