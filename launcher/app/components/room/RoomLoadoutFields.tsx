import type {GameId} from '../../../src/contracts/product-catalog.mts';
import type {UiMessageKey} from '../../../src/launcher/i18n.mts';
import type {RoomOwnerSnapshot, MultiplayerRoomService} from '../../services/multiplayer-room';
import type {RoomLoadoutFieldConfig} from '../../models/room-loadout-fields';
import {fixedSeason} from '../../models/loadout-guide';
import {useLocale} from '../../i18n';
import {RoomLoadoutArrow} from './RoomLoadoutArrow';
import {RoomLoadoutPortraits} from './RoomLoadoutPortraits';

export function RoomLoadoutFields({game, config, state, service, assetUrl}: {
  game: GameId; config: RoomLoadoutFieldConfig;
  state: RoomOwnerSnapshot; service: Pick<MultiplayerRoomService, 'changeLoadout'>;
  assetUrl(path: string): string;
}) {
  const {t} = useLocale(), selected = config.loadouts[state.preferredLoadout]?.selection;
  if (!config.loadoutFields || !selected || state.spectatorRequested) return null;
  const disabled = !state.connected || !state.room?.synced || state.room.phase !== 'lobby' || state.launchBusy || state.loadoutPending;
  return <div className="mp-loadout-fields">
    {config.loadoutFields.map((field, index) => {
      const choices = new Set<number>();
      for (const loadout of config.loadouts) {
        const values = loadout.selection, choice = values?.[index];
        if (!choice || field.dependsOn?.some(dependency => values?.[dependency]?.value !== selected[dependency]?.value)) continue;
        choices.add(choice.value);
      }
      const current = selected[index]!, values = [...choices];
      const fixed = field.labelKey === 'multiplayer.subSeason' && fixedSeason(game, state.room?.difficulty);
      const locked = disabled || values.length < 2 || !!fixed;
      const id = `mpLoadoutField${index}`, label = t(field.labelKey as UiMessageKey);
      const cycle = (delta: -1 | 1) => {
        const value = values[(values.indexOf(current.value) + delta + values.length) % values.length];
        const next = config.loadouts.findIndex(loadout => loadout.selection?.every((choice, dimension) =>
          choice.value === (dimension === index ? value : selected[dimension]?.value)));
        if (next >= 0 && next !== state.preferredLoadout) service.changeLoadout(next - state.preferredLoadout);
      };
      return <fieldset key={field.labelKey} className="mp-loadout-field" aria-labelledby={`${id}Label`}>
        <span id={`${id}Label`} className="mp-loadout-field-label">{label}</span>
        <div className="mp-loadout-field-controls">
          <RoomLoadoutArrow id={`${id}Prev`} previous assetUrl={assetUrl}
            label={t('multiplayer.previousLoadoutOption', {field: label})} disabled={locked} onClick={() => cycle(-1)}/>
          <span id={id} className="mp-loadout-field-value" aria-live="polite">
            {field.labelKey === 'multiplayer.character' && <RoomLoadoutPortraits game={game} character={current.value}/>}
            <span>{field.lettered && `[${String.fromCharCode(65 + current.value)}] `}{t(fixed ? fixed.label : current.labelKey as UiMessageKey)}</span>
          </span>
          <RoomLoadoutArrow id={`${id}Next`} previous={false} assetUrl={assetUrl}
            label={t('multiplayer.nextLoadoutOption', {field: label})} disabled={locked} onClick={() => cycle(1)}/>
        </div>
      </fieldset>;
    })}
  </div>;
}
