import './settings-ui.css';
import {Toggle} from '../../ui/controls';
import {Button as UiButton} from '../../ui/button';
import {FieldHelp} from '../../ui/field-help';
import {ChoiceGroup,ChoiceItem} from '../../ui/choice-group';
import {Slider} from '../../ui/slider';
import {PRODUCT_GAMES} from '../../../src/contracts/product-catalog.mts';
import {nativePracticeKeyGames} from '../../../src/launcher/touch-function-key.mts';
import {useRef, useState, useSyncExternalStore} from 'react';
import {isTouchFocusMode, isTouchMovementMode, touchMovementUsesJoystick} from '../../../src/launcher/game-preferences.mts';
import type {GameSettingsModel} from '../../models/game-settings';
import {useLocale} from '../../i18n';
import {MainSelect} from '../launcher/MainSelect';
import type {SettingsActions} from './types';

export function OptionSwitch({id, checked, onChange, label, describedBy, title, disabled = false, 'aria-describedby': ariaDescription}: {
  id: string; checked: boolean; onChange(): void; label?: string; describedBy?: string; title?: string; disabled?: boolean; 'aria-describedby'?: string;
}) {
  return <Toggle id={id} checked={checked} aria-label={label} aria-describedby={describedBy ?? ariaDescription}
    title={title} disabled={disabled} onCheckedChange={onChange}/>;
}
export function TouchSettingsFields({model, actions, onAdjustViewport, onResetViewport}: {
  model: GameSettingsModel; actions: Pick<SettingsActions, 'feedback' | 'reportError'>; onAdjustViewport(): void; onResetViewport(): void;
}) {
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot, model.getSnapshot);
  const {t} = useLocale(), [customOpen, setCustomOpen] = useState(false);
  const sensitivityBeforeDrag = useRef(100);
  if (!state) return null;
  const options = state.options, wheel = touchMovementUsesJoystick(options.touchMovementMode);
  const nativeActions = 'touchActions' in PRODUCT_GAMES[state.gameId];
  const custom = customOpen || ![100, 150, 200].includes(options.touchSensitivity);
  function setMovement(value: string) {
    if (!isTouchMovementMode(value) || value === options.touchMovementMode) return;
    try {model.setOption('touchMovementMode', value);} catch (error) {
      if (error instanceof Error && error.message === 'room.movementRequired') actions.feedback(t('room.movementRequired'));
      else actions.reportError(error);
    }
  }
  const rowSwitch = (id: string, name: 'doubleTapBombEnabled' | 'restartButtonEnabled' | 'thpracTouchControlsEnabled', title: string, hint: string) =>
    <div className="touch-layout-setting-row">
      <div className="option-label-with-help"><label htmlFor={id}>{title}</label><FieldHelp id={id+'-hint'} label={title} option>{hint}</FieldHelp></div>
      <OptionSwitch id={id} checked={options[name]} label={title} describedBy={id+'-hint'} onChange={() => model.setOption(name, !options[name])}/>
    </div>;
  return <section className="touch-layout-settings touch-settings-fields" id="touchLayoutSettingsPanel" aria-label={t('touch.settingsAria')}><div className="touch-layout-settings-list">
    <div className="touch-layout-setting-row"><label htmlFor="touchMovementMode">{t('touch.movement')}</label><MainSelect className="option-select" id="touchMovementMode" value={options.touchMovementMode} aria-label={t('touch.movement')} onChange={event => setMovement(event.target.value)}>
      <option value="touch" hidden={nativeActions}>{t('touch.movement.touch')}</option>
      <option value="touch-unlimited" hidden={nativeActions}>{t('touch.movement.unlimited')}</option>
      <option value="joystick">{t(state.gameId === 'th075' ? 'touch.movement.directionPad' : 'multiplayer.control.normal')}</option>
      <option value="joystick-free">{t('touch.movement.joystickFree')}</option>
    </MainSelect></div>
    <div className="touch-layout-setting-row" hidden={nativeActions || state.gameId === 'th01'}><label htmlFor="touchFocusMode">{t('touch.focusMethod')}</label><MainSelect className="option-select" id="touchFocusMode" value={options.touchFocusMode} aria-label={t('touch.focusMethod')} onChange={event => {if (isTouchFocusMode(event.target.value)) model.setOption('touchFocusMode', event.target.value);}}>
      <option value="hold-button">{t('touch.focus.hold')}</option><option value="toggle-button">{t('touch.focus.toggle')}</option><option value="two-finger" disabled={wheel}>{t('touch.focus.twoFinger')}</option>
    </MainSelect></div>
    <div className="touch-layout-setting-row touch-sensitivity-row" hidden={nativeActions}>
      <div className="touch-sensitivity-heading">
        <div className="option-label-with-help"><span>{t('touch.sensitivity')}</span><FieldHelp id="touchSensitivityHint" label={t('touch.sensitivity')} option>{t('touch.sensitivityHint')}</FieldHelp></div>
        <output id="touchSensitivityValue">{options.touchSensitivity}%</output>
      </div>
      <ChoiceGroup type="single" value={custom?'custom':String(options.touchSensitivity)} disabled={wheel} className="touch-sensitivity-presets" aria-label={t('touch.sensitivityPresets')} aria-describedby="touchSensitivityHint"
        onValueChange={value=>{if(!value)return;setCustomOpen(value==='custom');if(value!=='custom')model.setOption('touchSensitivity',Number(value));}}>
        {[100, 150, 200].map(value => <ChoiceItem key={value} value={String(value)} type="button" data-touch-sensitivity-preset={value}>{value}%</ChoiceItem>)}
        <ChoiceItem value="custom" type="button" id="touchSensitivityCustomToggle" aria-expanded={custom}>{t('touch.custom')}</ChoiceItem>
      </ChoiceGroup>
      <div className="touch-sensitivity-custom" id="touchSensitivityCustom" hidden={!custom}><span>{t('touch.customSensitivity')}</span><Slider id="touchSensitivity" min={100} max={300} step={1} value={options.touchSensitivity} disabled={wheel} aria-label={t('touch.customSensitivity')}
        onPointerDownCapture={() => {sensitivityBeforeDrag.current = options.touchSensitivity;}}
        onValueChange={value => {setCustomOpen(true); model.previewSensitivity(value);}} onValueCommit={() => model.commitPreferences()}
        onValueCancel={() => model.previewSensitivity(sensitivityBeforeDrag.current)}/></div>
    </div>
    {!nativeActions && rowSwitch('doubleTapBombToggle', 'doubleTapBombEnabled', t('touch.doubleTapBomb'), t('touch.doubleTapBombHint'))}
    {rowSwitch('restartButtonToggle', 'restartButtonEnabled', 'R', t('touch.restartHint'))}
    {!nativePracticeKeyGames.has(state.gameId) && !state.context?.practiceKeyboardOnly &&
      rowSwitch('thpracTouchControlsToggle', 'thpracTouchControlsEnabled', t('touch.thpracButtons'), t('touch.thpracButtonsHint'))}
    <div className="touch-layout-setting-row touch-layout-viewport-row">
      <div className="option-label-with-help"><span>{t('touch.viewportPosition')}</span><FieldHelp id="touchViewportHint" label={t('touch.viewportPosition')} option>{t('touch.viewportHint')}</FieldHelp></div>
      <div className="touch-layout-viewport-actions"><UiButton variant="outline" id="touchViewportAdjust" type="button" onClick={onAdjustViewport} aria-describedby="touchViewportHint">{t('touch.adjustViewport')}</UiButton><UiButton variant="outline" id="touchViewportReset" type="button" onClick={onResetViewport}>{t('action.reset')}</UiButton></div>
    </div>
    <div className="touch-layout-setting-row touch-opacity-row">
      <div className="touch-opacity-heading">
        <div className="option-label-with-help"><span>{t('touch.opacity')}</span><FieldHelp id="touchControlOpacityHint" label={t('touch.opacity')} option>{t('touch.opacityHint')}</FieldHelp></div>
        <output id="touchControlOpacityValue">{options.touchControlOpacity}%</output>
      </div>
      <Slider id="touchControlOpacity" min={20} max={100} step={5} value={options.touchControlOpacity} aria-label={t('touch.opacity')} aria-valuetext={`${options.touchControlOpacity}%`} aria-describedby="touchControlOpacityHint" onValueChange={value => model.setOption('touchControlOpacity', value)}/>
    </div>
  </div></section>;
}
