import { Button as UiButton } from '../../ui/button';
import { ButtonGroup } from '../../ui/button-group';
import { Field, FieldContent, FieldGroup } from '../../ui/field';
import { PopoverClose } from '../../ui/popover';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../ui/tabs';
import { Collapsible } from '@base-ui/react/collapsible';
import { Download, Upload, FileText, FolderOpen, Trash2, ChevronRight, Hand, Monitor, SlidersHorizontal, Volume2 } from 'lucide-react';
import { useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { PRODUCT_GAMES, productFeatureAvailable } from '../../../src/contracts/product-catalog.mts';
import { isMusicMode } from '../../../src/launcher/game-preferences.mts';
import { resolveMusicAvailability } from '../../../src/launcher/music-availability.mts';
import { practiceHelp, type GameSettingsModel, type SettingsDisclosureState } from '../../models/game-settings';
import { useLocale } from '../../i18n';
import { OptionsGroup, OptionsGroupHeading } from './OptionsGroup';
import { InputSettings } from './InputSettings';
import { GameAudioFields, QuickChatVolumeField } from './GameAudioControls';
import type { SitePreferencesModel } from '../../models/site-preferences';
import { OptionRow } from './OptionRow';
import { OptionSwitch } from './TouchSettingsFields';
import { SettingsSelect } from './SettingsSelect';
import type { SettingsActions, SettingsFileAction } from './types';
import './settings-group.css';

export type GameSettingsTab = 'display' | 'keyboard' | 'gamepad' | 'touch' | 'replay' | 'advanced';

/** Both library and lobby mount this exact component against the same model.
 * Room timing/launch rows are composed by their existing domain owner. */
export function SettingsBody({
  model,
  actions,
  onOpenTouchLayout,
  multiplayerControls,
  preferences,
  gamePage: gamePageOptions,
  tabs,
}: {
  model: GameSettingsModel;
  actions: SettingsActions;
  onOpenTouchLayout(): void;
  multiplayerControls?: ReactNode;
  preferences?: SitePreferencesModel;
  tabs?: {value: GameSettingsTab; setValue(value: GameSettingsTab): void; active: boolean; visited: boolean};
  gamePage?: {
    disclosures: Partial<SettingsDisclosureState>;
    setDisclosure(name: keyof SettingsDisclosureState, open: boolean): void;
  };
}) {
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot, model.getSnapshot);
  const midi = useSyncExternalStore(
    actions.externalMidi.subscribe,
    actions.externalMidi.getSnapshot,
    actions.externalMidi.getSnapshot,
  );
  const { t } = useLocale();
  const midiVisible = !!state && PRODUCT_GAMES[state.gameId].musicCapabilities.midi && state.music === 'midi';
  useEffect(() => {
    if (!midiVisible && midi.enabled) void actions.externalMidi.setEnabled(false).catch(actions.reportError);
  }, [midiVisible, midi.enabled, actions]);
  // Keep device synchronisation above independent of the settings UI.
  if (!state || (tabs && !tabs.visited)) return null;
  const gamePage = !!gamePageOptions;
  const { context, options, multiplayer } = state,
    disclosure = gamePageOptions ? {display: true, touch: true, files: true, audio: true, advanced: true, ...gamePageOptions.disclosures} : state.disclosure,
    mobileOpen = !!tabs || disclosure.touch,
    product = PRODUCT_GAMES[state.gameId];
  const setDisclosure = (name: keyof typeof disclosure, open: boolean) => {
    if (gamePageOptions) gamePageOptions.setDisclosure(name, open);
    else model.setDisclosure(name, open);
  };
  const availability = resolveMusicAvailability(context.musicAvailability);
  const id = (name: string) => (multiplayer ? `mp${name[0].toUpperCase()}${name.slice(1)}` : name);
  const item = (extra: string) => `item ${extra}`;
  const hasFaith = 'display' in product && product.display.faithBar;
  const hasHints = 'hintFiles' in product.storage && product.storage.hintFiles.length > 0;
  const scoreReadOnly = 'scoreReadOnly' in product.storage && product.storage.scoreReadOnly;
  const th128 = state.gameId === 'th128';
  const th05Display = options.th05MultiplayerDisplay;
  const setTh05Display = (patch: Partial<typeof th05Display>) =>
    model.setOption('th05MultiplayerDisplay', {...th05Display, ...patch});
  const switchOption =
    (
      name:
        | 'alwaysHitbox'
        | 'magnifierEnabled'
        | 'focusHitboxEnabled'
        | 'faithBarEnabled'
        | 'thpracEnabled'
        | 'multiplayerLocalPlayerVisibility'
        | 'th075NativeResolution'
        | 'th075RecoveryMarkers'
        | 'pixelPerfectEnabled',
    ) =>
    () =>
      model.setOption(name, !options[name]);
  function actionButton(action: SettingsFileAction, title: string) {
    const Icon =
      action === 'manage-replay'
        ? FolderOpen
        : action === 'delete-hint'
          ? Trash2
          : action.startsWith('export')
            ? Download
            : Upload;
    return (
      <UiButton
        variant={action === 'delete-hint' ? 'destructive' : 'outline'}
        size="sm"
        type="button"
        data-action={action}
        onClick={() => {
          void actions.file(action, context.productId).catch(actions.reportError);
        }}
      >
        <Icon aria-hidden="true" />
        <span>{title}</span>
      </UiButton>
    );
  }
  const pack = context.languages.find((entry) => entry.id === state.language);
  const selectedPack = pack?.offlinePack || pack?.pack;
  const packBytes = Number((selectedPack as { bytes?: number } | undefined)?.bytes) || 0;
  const packSize = selectedPack
    ? packBytes < 1024 * 1024
      ? `${(packBytes / 1024).toFixed(1)} KiB`
      : `${(packBytes / 1024 / 1024).toFixed(2)} MiB`
    : t('settings.builtin');
  // Main reorders this one section for mobile, rather than rebuilding it.
  // Its stable sibling key lets React move the same controls across the file,
  // display and advanced groups while preserving focus and local owners.
  const touch = (
    <Collapsible.Root key="touch-options" render={<section/>} open={mobileOpen} onOpenChange={open => setDisclosure('touch', open)}
      className={`item mobile-options options-group${mobileOpen ? ' open' : ''}`}
      id={id('mobileOptions')}
    >
      {!tabs && <Collapsible.Trigger render={<OptionsGroupHeading icon={Hand}/>}
        className="mobile-options-head"
        id={id('mobileOptionsToggle')}
        aria-controls={id('mobileOptionsBody')}
      >
        {t('options.touch')}
      </Collapsible.Trigger>}
      <Collapsible.Panel id={id('mobileOptionsBody')} inert={!mobileOpen}
        className={gamePage ? 'settings-disclosure-content' : undefined}
        keepMounted={!gamePage} hidden={gamePage ? undefined : !mobileOpen}>
      <FieldGroup className="mobile-options-body">
        <OptionRow
          className="mobile-option"
          label={t('settings.touchEnabled')}
          control={
            <OptionSwitch
              id={id('touchToggle')}
              label={t('settings.touchEnabled')}
              checked={options.touchEnabled}
              onChange={() => model.setOption('touchEnabled', !options.touchEnabled)}
            />
          }
        />
        <OptionRow
          className="mobile-option"
          label={t('settings.alwaysHitbox')}
          hidden={th128}
          control={
            <OptionSwitch
              id={id('alwaysHitboxToggle')}
              label={t('settings.alwaysHitbox')}
              checked={options.alwaysHitbox}
              onChange={switchOption('alwaysHitbox')}
            />
          }
        />
        <OptionRow
          className="mobile-option"
          id={id('magnifierOption')}
          label={t('settings.magnifier')}
          hint={t('settings.magnifierHint')}
          hintId={id('magnifierHint')}
          control={
            <OptionSwitch
              id={id('magnifierToggle')}
              describedBy={id('magnifierHint')}
              label={t('settings.magnifier')}
              checked={options.magnifierEnabled}
              onChange={switchOption('magnifierEnabled')}
            />
          }
        />
        <UiButton
          variant={gamePage ? 'ghost' : 'outline'}
          size="row"
          className="settings-entry touch-layout-option settings-navigation-row"
          id={id('touchLayoutEdit')}
          type="button"
          onClick={onOpenTouchLayout}
        >
          {!gamePage && <SlidersHorizontal aria-hidden="true" />}
          <span className="min-w-0 flex-1">{t('settings.touchLayout')}</span>
          <ChevronRight className="settings-row-chevron" aria-hidden="true" />
        </UiButton>
      </FieldGroup>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
  const files = (
      <OptionsGroup
        id={id('fileOptions')}
        animated={gamePage}
        icon={FileText}
        title={t('options.files')}
        open={disclosure.files}
        onOpenChange={(open) => setDisclosure('files', open)}
        bodyClassName="file-tools-grid"
      >
        <Field className="file-tool-item" id={id('saveFileTool')} orientation="horizontal">
          <FieldContent>
            <span className="ui-field-label">{t('settings.save')}</span>
          </FieldContent>
          <ButtonGroup className={gamePage ? 'settings-file-actions' : undefined} aria-label={t('settings.save')}>
            {actionButton('export-save', t('settings.download'))}
            {!scoreReadOnly && actionButton('import-save', t('settings.import'))}
          </ButtonGroup>
        </Field>
        <Field className="file-tool-item" id={id('replayFileTool')} orientation="horizontal">
          <FieldContent>
            <span className="ui-field-label">{t('settings.replay')}</span>
          </FieldContent>
          <ButtonGroup className={gamePage ? 'settings-file-actions' : undefined} aria-label={t('settings.replay')}>
            {actionButton('export-replay', t('settings.download'))}
            {actionButton('manage-replay', t('settings.manage'))}
          </ButtonGroup>
        </Field>
        <Field className="file-tool-item" id={id('hintFileTool')} hidden={!hasHints} orientation="horizontal">
          <FieldContent>
            <span className="ui-field-label">{t('settings.hint')}</span>
          </FieldContent>
          <ButtonGroup className={gamePage ? 'settings-file-actions' : undefined} aria-label={t('settings.hint')}>
            {actionButton('import-hint', t('settings.import'))}
            {actionButton('delete-hint', t('action.delete'))}
          </ButtonGroup>
        </Field>
      </OptionsGroup>
  );
  const display = (
      <OptionsGroup
        id={id('displayOptions')}
        animated={gamePage}
        icon={Monitor}
        title={t('options.display')}
        open={disclosure.display}
        onOpenChange={(open) => setDisclosure('display', open)}
        bodyClassName="options-advanced-body"
      >
        {state.gameId === 'th03' && multiplayer && <OptionRow className={item('option-frame-limit')} label={t('settings.th02RapidFire')} control={<OptionSwitch id={id('th03RapidFireToggle')} label={t('settings.th02RapidFire')} checked={options.th03RapidFire} onChange={() => model.setOption('th03RapidFire', !options.th03RapidFire)}/>}/>}
        {state.gameId==='th03'&&<OptionRow className={item('option-frame-limit')} label={t('settings.reduceFlash')} control={<OptionSwitch id={id('reducedFlashToggle')} label={t('settings.reduceFlash')} checked={options.th03ReducedFlash} onChange={()=>model.setOption('th03ReducedFlash',!options.th03ReducedFlash)}/>}/>}
        <OptionRow
          className={item('option-frame-limit')}
          hidden={!product.support.highRefreshRate}
          label={t('settings.frameLimit')}
          hint={t('settings.frameLimitHint')}
          hintAction={
            <PopoverClose render={
              <UiButton
                variant="link"
                size="sm"
                className="frame-limit-apple-note"
                id={id('frameLimitAppleNote')}
                type="button"
                onClick={actions.showAppleNotice}
              >
                {t('settings.appleNotice')}
              </UiButton>
            }/>
          }
          hintId={id('frameLimitHint')}
          control={
            <OptionSwitch
              id={id('frameLimitToggle')}
              describedBy={id('frameLimitHint')}
              label={t('settings.frameLimit')}
              checked={product.support.highRefreshRate && !options.frameLimit60Enabled}
              disabled={!product.support.highRefreshRate}
              onChange={() => model.setOption('frameLimit60Enabled', !options.frameLimit60Enabled)}
            />
          }
        />
        {'renderScales' in product && (
          <SettingsSelect
            id={id('renderResolution')}
            label={t('settings.renderResolution')}
            description={t('settings.renderResolutionHint')}
            value={String(options.renderScale ?? product.renderScales[0])}
            onChange={(event) => model.setOption('renderScale', event.target.value === '1' ? 1 : 2)}
          >
            {product.renderScales.map(scale => (
              <option key={scale} value={scale}>{640 * scale}×{480 * scale}</option>
            ))}
          </SettingsSelect>
        )}
        {context.productId === 'th075mp' && (
          <OptionRow
            className={item('option-frame-limit')}
            label={t('settings.th075NativeResolution')}
            hint={t('settings.th075NativeResolutionHint')}
            hintId={id('nativeResolutionHint')}
            control={
              <OptionSwitch
                id={id('nativeResolutionToggle')}
                describedBy={id('nativeResolutionHint')}
                label={t('settings.th075NativeResolution')}
                checked={options.th075NativeResolution}
                onChange={switchOption('th075NativeResolution')}
              />
            }
          />
        )}
        {context.productId === 'th075mp' && (
          <OptionRow
            className={item('option-frame-limit')}
            label={t('settings.th075RecoveryMarkers')}
            hint={t('settings.th075RecoveryMarkersHint')}
            hintId={id('recoveryMarkersHint')}
            control={
              <OptionSwitch
                id={id('recoveryMarkersToggle')}
                describedBy={id('recoveryMarkersHint')}
                label={t('settings.th075RecoveryMarkers')}
                checked={options.th075RecoveryMarkers}
                onChange={switchOption('th075RecoveryMarkers')}
              />
            }
          />
        )}
        <div id={id('languageOption')} hidden={!multiplayer && context.languages.length <= 1}>
          <SettingsSelect
            id={id('languageSelect')}
            label={
              <>
                {t('settings.language')}
                {!multiplayer && <small id="languagePackSize">{packSize}</small>}
              </>
            }
            aria-label={t('settings.gameLanguage')}
            value={state.language}
            onChange={(event) => model.setLanguage(event.target.value)}
          >
            {context.languages.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.title || entry.id}
              </option>
            ))}
          </SettingsSelect>
        </div>
        <OptionRow
          className={item('option-pixel-perfect')}
          label={t('settings.pixelPerfect')}
          control={
            <OptionSwitch
              id={id('pixelPerfectToggle')}
              label={t('settings.pixelPerfect')}
              checked={options.pixelPerfectEnabled}
              onChange={switchOption('pixelPerfectEnabled')}
            />
          }
        />
        {state.gameId === 'th03' && <OptionRow className={item('option-focus-hitbox')} label={t('settings.focusHitbox')} control={<OptionSwitch id={id('th03FocusHitboxToggle')} label={t('settings.focusHitbox')} checked={options.th03FocusPointEnabled} onChange={()=>model.setOption('th03FocusPointEnabled', !options.th03FocusPointEnabled)}/>}/>}
        <OptionRow
          className={item('option-focus-hitbox')}
          id={id('focusHitboxOption')}
          hidden={!productFeatureAvailable(state.gameId, 'focusHitbox', context.hostFeatures)}
          label={t('settings.focusHitbox')}
          control={
            <OptionSwitch
              id={id('focusHitboxToggle')}
              label={t('settings.focusHitbox')}
              checked={options.focusHitboxEnabled}
              onChange={switchOption('focusHitboxEnabled')}
            />
          }
        />
        <OptionRow
          className={item('option-focus-hitbox')}
          id={id('faithBarOption')}
          hidden={!hasFaith}
          label={t('settings.faithBar')}
          control={
            <OptionSwitch
              id={id('faithBarToggle')}
              label={t('settings.faithBar')}
              checked={options.faithBarEnabled}
              onChange={switchOption('faithBarEnabled')}
            />
          }
        />
        {state.gameId === 'th05' && multiplayer && <>
          <SettingsSelect id="mpTh05BossBarSelect" label={t('settings.th05.bossBar')} value={th05Display.bossBar}
            onChange={event => {
              const bossBar = event.target.value;
              if (bossBar === 'native' || bossBar === 'eosd' || bossBar === 'ring') setTh05Display({bossBar});
            }}>
            {(['native', 'eosd', 'ring'] as const).map(style => <option key={style} value={style}>{t(`settings.th05.bar.${style}`)}</option>)}
          </SettingsSelect>
          {(['phaseMarkers', 'phaseStars', 'phaseTimeout', 'timeoutAsTime', 'numericDream', 'numericPower'] as const).map(key =>
            <OptionRow key={key} className="item" label={t(`settings.th05.${key}`)} control={
              <OptionSwitch id={`mpTh05${key[0].toUpperCase()}${key.slice(1)}Toggle`} label={t(`settings.th05.${key}`)} checked={th05Display[key]}
                disabled={key === 'phaseMarkers' && th05Display.bossBar !== 'native' || key === 'phaseStars' && th05Display.bossBar !== 'eosd'
                  || key === 'phaseTimeout' && th05Display.bossBar !== 'native' || key === 'timeoutAsTime' && !th05Display.phaseTimeout}
                onChange={() => setTh05Display({[key]: !th05Display[key]})}/>
            }/>)}
        </>}
      </OptionsGroup>
  );
  const keyboard = state.gameId === 'th075' ? actions.th075Keyboard : state.gameId === 'th19' ? actions.th19Keyboard : actions.keyboard;
  const gamepad = state.gameId === 'th075' ? actions.th075Gamepad : state.gameId === 'th19' ? actions.th19Gamepad : actions.gamepad;
  const inputs = {
    keyboard, gamepad, th03: state.gameId === 'th03', th19: state.gameId === 'th19', th075: state.gameId === 'th075',
    localInput: multiplayer ? undefined : actions.localInputs?.[state.gameId],
  };
  const audio = (
      <OptionsGroup
        id={id('audioOptions')}
        animated={gamePage}
        icon={Volume2}
        title={t('options.volume')}
        open={disclosure.audio}
        onOpenChange={(open) => setDisclosure('audio', open)}
        bodyClassName="options-advanced-body"
      >
        <GameAudioFields model={model} />
        {preferences && <QuickChatVolumeField preferences={preferences}/>}
      </OptionsGroup>
  );
  const advanced = (
      <OptionsGroup
        id={id('advancedOptions')}
        animated={gamePage}
        icon={SlidersHorizontal}
        title={t('options.advanced')}
        open={disclosure.advanced}
        onOpenChange={(open) => setDisclosure('advanced', open)}
        bodyClassName="options-advanced-body"
      >
        <div id={id('gameVersionOption')} hidden={th128}>
          <SettingsSelect
            id={id('gameVersionSelect')}
            label={t('settings.gameVersion')}
            description={t('settings.version.hint')}
            aria-label={t('settings.gameVersion')}
            value={state.gameVersion}
            onChange={(event) => {
              if (event.target.value === 'original' || event.target.value === 'beauty')
                model.setGameVersion(event.target.value);
            }}
          >
            <option value="original">{t('settings.version.original')}</option>
            {state.gameId !== 'th075' && !th128 && (
              <option value="beauty" disabled={context.beautyInstalled === false}>
                {t('settings.version.beauty')}
              </option>
            )}
          </SettingsSelect>
        </div>
        <div id={id('musicOption')} hidden={!multiplayer && !th128 && !availability.ogg && !availability.midi}>
          <SettingsSelect
            id={id('musicSelect')}
            label={t('settings.music')}
            aria-label={t('settings.music')}
            description={availability.audio ? undefined : t('settings.webAudioUnavailable')}
            value={th128 && availability.audio ? state.musicPreference : state.music}
            onChange={(event) => {
              if (isMusicMode(event.target.value)) model.setMusic(event.target.value);
            }}
          >
            {!th128 && <option value="ogg-stream" disabled={!availability.ogg}>
              {t('settings.music.oggStream')}
            </option>}
            <option value="ogg-full" disabled={th128 ? !availability.audio : !availability.ogg}>
              {t('settings.music.oggFull')}
            </option>
            {'sources' in product.musicRuntime && product.musicRuntime.sources.includes('akyu') && (
              <option value="ogg-akyu" disabled={!availability.ogg}>{t('settings.music.akyu')}</option>
            )}
            {!th128 && <option value="midi" disabled={!availability.midi}>
              midi
            </option>}
            <option value="none">{t('settings.music.none')}</option>
          </SettingsSelect>
        </div>
        <OptionRow
          className="item feature-section"
          id={id('thpracOption')}
          hidden={!productFeatureAvailable(state.gameId, 'thprac', context.hostFeatures)}
          label={'thprac'}
          hint={t(practiceHelp(state) ?? 'settings.thpracHint')}
          control={
            <OptionSwitch
              id={id('thpracToggle')}
              label="thprac"
              disabled={multiplayer}
              checked={!multiplayer && options.thpracEnabled}
              onChange={switchOption('thpracEnabled')}
            />
          }
        />
        {multiplayer && (
          <OptionRow
            className={item('option-frame-limit')}
            label={t('settings.localPlayerVisibility')}
            hint={t('settings.localPlayerVisibilityHint')}
            control={
              <OptionSwitch
                id="mpLocalPlayerVisibilityToggle"
                label={t('settings.localPlayerVisibility')}
                checked={options.multiplayerLocalPlayerVisibility}
                onChange={switchOption('multiplayerLocalPlayerVisibility')}
              />
            }
          />
        )}
        <OptionRow
          className={item('option-frame-limit option-external-midi')}
          id={id('externalMidiOption')}
          hidden={!midiVisible}
          label={t('settings.externalMidi')}
          hint={midi.enabled ? undefined : midi.hint}
          status={midi.enabled ? midi.hint : undefined}
          hintId={id('externalMidiHint')}
          control={
            <OptionSwitch
              id={id('externalMidiToggle')}
              label={t('settings.externalMidi')}
              describedBy={id('externalMidiHint')}
              checked={midiVisible && midi.enabled}
              disabled={!midiVisible || !midi.supported}
              onChange={() => {
                void actions.externalMidi.setEnabled(!midi.enabled).catch(actions.reportError);
              }}
            />
          }
        />
        <div id={id('externalMidiDeviceOption')} hidden={!midiVisible || !midi.enabled || !midi.granted}>
          <SettingsSelect
            id={id('externalMidiDeviceSelect')}
            label={t('settings.externalMidiDevice')}
            aria-label={t('settings.externalMidiDevice')}
            value={midi.selectedId}
            disabled={!midi.outputs.length}
            onChange={(event) => {
              const value = event.target.value;
              void actions.externalMidi.selectOutput(value).catch(actions.reportError);
            }}
          >
            {midi.outputs.length ? (
              midi.outputs.map((output) => (
                <option key={output.id} value={output.id}>
                  {output.name}
                </option>
              ))
            ) : (
              <option value="" disabled>
                {t('settings.externalMidiNoDeviceOption')}
              </option>
            )}
          </SettingsSelect>
        </div>
      </OptionsGroup>
  );
  if (tabs) {
    const current = (tabs.value === 'keyboard' && !keyboard) || (tabs.value === 'gamepad' && !gamepad)
      ? 'display' : tabs.value;
    return <Tabs value={current} onValueChange={value => tabs.setValue(value as GameSettingsTab)}
      className="options-singleplayer options-settings game-settings-tabs">
      <TabsList className="game-settings-categories" aria-label={t('game.settings')}>
        <TabsTrigger value="display">{t('game.pictureAndSound')}</TabsTrigger>
        {keyboard && <TabsTrigger value="keyboard">{t('input.text.keyboard')}</TabsTrigger>}
        {gamepad && <TabsTrigger value="gamepad">{t('input.text.gamepad')}</TabsTrigger>}
        <TabsTrigger value="touch">{t('game.touch')}</TabsTrigger>
        <TabsTrigger value="replay">{t('settings.replay')}</TabsTrigger>
        <TabsTrigger value="advanced">{t('game.advanced')}</TabsTrigger>
      </TabsList>
      <TabsContent keepMounted value="display">{display}{audio}</TabsContent>
      {keyboard && <TabsContent value="keyboard">
        <InputSettings {...inputs} inline={{device: 'keyboard', active: tabs.active && current === 'keyboard'}}/>
      </TabsContent>}
      {gamepad && <TabsContent value="gamepad">
        <InputSettings {...inputs} inline={{device: 'gamepad', active: tabs.active && current === 'gamepad'}}/>
      </TabsContent>}
      <TabsContent keepMounted value="touch">{touch}</TabsContent>
      <TabsContent keepMounted value="replay">{files}</TabsContent>
      <TabsContent keepMounted value="advanced">{advanced}</TabsContent>
    </Tabs>;
  }
  return (
    <div className={multiplayer ? 'mp-settings-body options-settings' : 'options-singleplayer options-settings'}>
      {multiplayer && multiplayerControls}
      {!gamePage && context.mobile && touch}
      {!gamePage && files}
      {display}
      {(keyboard || gamepad) && <InputSettings {...inputs} defaultOpen={gamePage}/>}
      {gamePage && touch}
      {audio}
      {gamePage && files}
      {advanced}
      {!gamePage && !context.mobile && touch}
    </div>
  );
}
