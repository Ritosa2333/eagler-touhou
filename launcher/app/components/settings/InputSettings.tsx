import { Button as UiButton } from '../../ui/button';
import { Keyboard, Gamepad2, ChevronRight, X } from 'lucide-react';
import { Collapsible } from '@base-ui/react/collapsible';
import { Dialog, DialogClose, DialogContent, DialogTitle } from '../../ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../ui/tabs';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { GamepadMappingModel } from '../../../src/launcher/gamepad-mapping.mts';
import type { KeyboardPreferences } from '../../../src/launcher/keyboard-preferences.mts';
import { useLocale } from '../../i18n';
import { KeyboardSettings } from './KeyboardSettings';
import { GamepadSettings } from './GamepadSettings';
import type { LocalInput } from '../../../src/launcher/local-input.mts';
import { LocalInputSettings } from './LocalInputSettings';
import { MainSelect } from '../launcher/MainSelect';
import { OptionsGroupHeading } from './OptionsGroup';
import { InputCapture } from './input-capture';

/** Keep detailed capture in a bounded dialog, outside the options rail. */
export function InputSettings({
  keyboard,
  gamepad,
  localInput,
  th03=false,
  th19=false,
  th075=false,
  defaultOpen=false,
  inline,
}: {
  keyboard?: KeyboardPreferences;
  gamepad?: GamepadMappingModel;
  localInput?: LocalInput;
  th03?:boolean;
  th19?:boolean;
  th075?:boolean;
  defaultOpen?:boolean;
  inline?: {device: 'keyboard' | 'gamepad'; active: boolean};
}) {
  const { t } = useLocale(),
    id = useId(),
    trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(defaultOpen),
    [editing, setEditing] = useState(false);
  const [device, setDevice] = useState<'keyboard' | 'gamepad'>(keyboard ? 'keyboard' : 'gamepad');
  const [scope, setScope] = useState<'general' | 'local'>('general');
  const capture = useRef<(() => void) | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Reset the new device or control-context pane's scroll position.
  useLayoutEffect(() => {
    if (editing && scroll.current) scroll.current.scrollTop = 0;
  }, [device, scope, editing]);
  useEffect(() => {
    if (!localInput) setScope('general');
  }, [localInput]);
  const title = t(th19?'th19.input':'input.text.input_settings');
  function edit(value: 'keyboard' | 'gamepad', node: HTMLButtonElement) {
    trigger.current = node;
    setDevice(value);
    setScope('general');
    setEditing(true);
  }
  const choices = (['keyboard', 'gamepad'] as const).filter((value) => (value === 'keyboard' ? keyboard : gamepad));
  const label = (value: 'keyboard' | 'gamepad') =>
    value === 'keyboard' ? t('input.text.keyboard_51') : t('input.text.gamepad_52');
  const selected = inline?.device ?? device;
  const active = inline?.active ?? editing;
  const context = localInput && gamepad && (
    <div className="input-context-toolbar">
      <label htmlFor={id + '-scope'}>{t('input.text.control_context')}</label>
      <MainSelect
        id={id + '-scope'}
        aria-label={t('input.text.control_context')}
        className="option-select"
        value={scope}
        onChange={(e) => setScope(e.target.value === 'local' ? 'local' : 'general')}
      >
        <option value="general">{t('input.text.single_player_online')}</option>
        <option value="local">{t('input.text.local_two_player')}</option>
      </MainSelect>
    </div>
  );
  const controls = scope === 'local' && localInput && gamepad ? (
    <LocalInputSettings model={localInput} gamepad={gamepad} active={active}/>
  ) : (
    <>
      {selected === 'keyboard' && keyboard && (
        <KeyboardSettings model={keyboard} active={active} th03={th03} th19={th19} th075={th075}/>
      )}
      {selected === 'gamepad' && gamepad && <GamepadSettings model={gamepad} active={active} th03={th03} th19={th19} th075={th075}/>}
    </>
  );
  if (inline) return <div className="game-input-settings">
    {context}
    {controls}
  </div>;
  return (
    <Collapsible.Root open={open} onOpenChange={setOpen} render={<section />} className="options-group input-settings" data-open={open || undefined}>
      <Collapsible.Trigger render={<OptionsGroupHeading icon={Keyboard} className="input-settings-heading" />} aria-controls={id}>
        {title}
      </Collapsible.Trigger>
      <Collapsible.Panel keepMounted id={id} className="input-settings-collapse" inert={!open} aria-hidden={!open}>
        <div className="input-settings-content">
          <div className="input-settings-entries">
            {choices.map((value) => (
              <UiButton
                variant="ghost"
                size="row"
                className="input-settings-entry settings-entry"
                type="button"
                key={value}
                onClick={(event) => edit(value, event.currentTarget)}
                aria-haspopup="dialog"
              >
                {value === 'keyboard' ? <Keyboard aria-hidden="true" /> : <Gamepad2 aria-hidden="true" />}
                <span>{label(value)}</span>
                <ChevronRight aria-hidden="true" />
              </UiButton>
            ))}
          </div>
        </div>
      </Collapsible.Panel>
      <Dialog open={editing} onOpenChange={(open, details) => {
        if (details.reason === 'escape-key' && capture.current) {
          details.cancel();
          capture.current();
          return;
        }
        setEditing(open);
      }}>
        <DialogContent
          className="input-settings-dialog settings-ui"
          showClose={false}
          portalAnchor={trigger.current}
          aria-labelledby={id + '-title'}
          aria-describedby={undefined}
          finalFocus={trigger}
        >
          <InputCapture.Provider value={capture}>
            <Tabs value={device} onValueChange={(value) => setDevice(value as 'keyboard' | 'gamepad')} className="input-settings-body">
              <header>
                <DialogTitle id={id + '-title'}>{title}</DialogTitle>
                <DialogClose render={
                  <UiButton
                    variant="ghost"
                    size="icon"
                    type="button"
                    className="input-dialog-close"
                    aria-label={t('input.text.close_input_settings')}
                  >
                    <X aria-hidden="true" />
                  </UiButton>
                }/>
              </header>
              {context}
              {scope === 'general' && (
                <TabsList className="input-device-tabs" aria-label={t('input.text.input_device')}>
                  {choices.map((value) => (
                    <TabsTrigger id={id + '-' + value} value={value} key={value}>
                      {label(value)}
                    </TabsTrigger>
                  ))}
                </TabsList>
              )}
              <div ref={scroll} className="input-dialog-scroll">
                <TabsContent
                  value={device}
                  className="input-device-panel"
                  key={scope + device}
                >
                  {controls}
                </TabsContent>
              </div>
            </Tabs>
          </InputCapture.Provider>
        </DialogContent>
      </Dialog>
    </Collapsible.Root>
  );
}
