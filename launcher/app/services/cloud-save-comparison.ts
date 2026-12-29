import {sha256Hex} from '../../src/launcher/sha256.mts';
import type {DecisionComparison} from '../models/decisions';
import type {Translate} from '../i18n';
import {PRODUCT_GAMES} from '../../src/contracts/product-catalog.mts';
import {cloudSavePreview, type CloudSaveSnapshot, type SaveStatistics} from './cloud-saves';

export type SaveRelation = 'same' | 'browser-ahead' | 'cloud-ahead' | 'diverged' | 'unknown';
export type SaveBaseline = {revision: number; fingerprint: string; verifiedBase?: boolean};

export const manifestFingerprint = (files: readonly {name: string; sha256: string}[]) =>
  files.map(file => file.name + ':' + file.sha256).sort().join('|');

export async function localSaveFingerprint(files: readonly File[]) {
  return manifestFingerprint(await Promise.all(files.map(async file => ({
    name: file.name,
    sha256: await sha256Hex(new Uint8Array(await file.arrayBuffer())),
  }))));
}

export function relateSaveVersions(
  browser: string, cloud: CloudSaveSnapshot | null, revision: number, base?: SaveBaseline,
): SaveRelation {
  if (!cloud) return base && revision === base.revision && browser !== base.fingerprint ? 'browser-ahead' : 'unknown';
  const remote = manifestFingerprint(cloud.files);
  if (browser === remote) return 'same';
  if (!browser) return 'cloud-ahead';
  if (!base || revision < base.revision) return 'unknown';
  if (remote === base.fingerprint) return 'browser-ahead';
  if (!base.verifiedBase || revision === base.revision) return 'unknown';
  return browser === base.fingerprint ? 'cloud-ahead' : 'diverged';
}

type ComparisonStatistics = Pick<SaveStatistics, 'progress' | 'playtimeSeconds' | 'playCount'>;

export interface SaveVersionComparison {
  local: {files: readonly {name: string; bytes: number}[]; modifiedAt: number | null; statistics: ComparisonStatistics | null};
  cloud: CloudSaveSnapshot | null;
  relation: SaveRelation;
  preview?: ReturnType<typeof cloudSavePreview>;
}

async function localStatistics(product: string, files: readonly File[]) {
  if (product !== 'th16' && product !== 'th17') return null;
  const score = files.find(file => file.name === PRODUCT_GAMES[product].storage.scoreFile);
  if (!score) return null;
  const {parseWindowsClearRecords} = await import('./windows-clear-records');
  return parseWindowsClearRecords(product, new Uint8Array(await score.arrayBuffer()));
}

export async function compareSaveVersions(
  product: string, files: readonly File[], cloud: CloudSaveSnapshot | null, relation: SaveRelation, signal: AbortSignal,
): Promise<SaveVersionComparison> {
  // File bytes are immutable, but the reader may reuse its selection array.
  // Copy the selection before awaiting statistics so the card and request agree.
  const selection = [...files];
  const same = relation === 'same';
  const preview = same ? undefined : cloudSavePreview(product, selection, signal);
  const statistics = same ? cloud?.statistics ?? null : await localStatistics(product, selection).catch(() => null);
  const dates = selection.map(file => file.lastModified).filter(value => Number.isFinite(value) && value > 0 && value <= 8.64e15);
  return {
    local: {files: selection.map(file => ({name: file.name, bytes: file.size})), modifiedAt: dates.length ? Math.max(...dates) : null, statistics},
    cloud,
    relation,
    preview: statistics ? undefined : preview,
  };
}

export function saveComparisonCards(value: SaveVersionComparison, locale: string, t: Translate): DecisionComparison {
  const {local, cloud, relation, preview} = value;
  const missing = t('cloudSave.unknownValue');
  const none = t('cloudSave.noVersion');
  const numbers = new Intl.NumberFormat(locale);
  const sizes = new Intl.NumberFormat(locale, {maximumFractionDigits: 1});
  const units = {
    hour: new Intl.NumberFormat(locale, {style: 'unit', unit: 'hour', unitDisplay: 'narrow'}),
    minute: new Intl.NumberFormat(locale, {style: 'unit', unit: 'minute', unitDisplay: 'narrow'}),
    second: new Intl.NumberFormat(locale, {style: 'unit', unit: 'second', unitDisplay: 'narrow'}),
  };
  const duration = (seconds: number) => {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor(seconds / 60) % 60;
    const remainder = Math.floor(seconds) % 60;
    if (hours) return units.hour.format(hours) + (minutes ? ' ' + units.minute.format(minutes) : '');
    if (minutes) return units.minute.format(minutes) + (remainder ? ' ' + units.second.format(remainder) : '');
    return seconds > 0 && seconds < 1 ? '<' + units.second.format(1) : units.second.format(remainder);
  };
  const dates = new Intl.DateTimeFormat(locale, {dateStyle: 'medium', timeStyle: 'short'});
  const uploadedAt = cloud ? Date.parse(cloud.uploadedAt) : null;
  const mark = (side: 'browser' | 'cloud') => relation === 'diverged'
    ? {tone: 'changed' as const, label: t('cloudSave.changed')}
    : local.files.length && cloud && relation === side + '-ahead'
      ? {tone: 'newer' as const, label: t('cloudSave.newer')}
      : undefined;
  function version(side: 'browser' | 'cloud', timestamp: number | null, statistics: ComparisonStatistics | null | undefined,
    files: readonly {name: string; bytes: number}[]): DecisionComparison['versions'][number] {
    const empty = !files.length;
    const scores = statistics?.progress.flatMap(row => row.bestScore === null ? [] : [row.bestScore]) ?? [];
    const cleared = [...new Set(statistics?.progress.filter(row => row.cleared === true).map(row => row.difficulty))];
    const clear = cleared.length ? cleared.map(name => name[0]!.toUpperCase() + name.slice(1)).join(' | ')
      : statistics?.progress.some(row => row.cleared !== null) ? t('profile.clear.uncleared') : missing;
    return {
      title: t(side === 'browser' ? 'cloudSave.browserVersion' : 'cloudSave.accountVersion'),
      mark: mark(side),
      empty: empty ? none : undefined,
      timestamp: empty ? undefined : {
        label: t(side === 'browser' ? 'cloudSave.localModified' : 'cloudSave.cloudUploaded'),
        value: timestamp ? dates.format(timestamp) : missing,
      },
      rows: empty ? [] : [
        {label: t('cloudSave.duration'), value: statistics?.playtimeSeconds == null ? missing : duration(statistics.playtimeSeconds)},
        {label: t('cloudSave.playCount'), value: statistics?.playCount == null ? missing : numbers.format(statistics.playCount)},
        {label: t('cloudSave.clearDifficulties'), value: clear},
        {label: t('cloudSave.bestScore'), value: scores.length ? numbers.format(Math.max(...scores)) : missing},
      ],
      files: files.map(file => ({name: file.name, size: file.bytes < 1024 ? numbers.format(file.bytes) + ' B' : sizes.format(file.bytes / 1024) + ' KB'})),
    };
  }
  return {
    filesLabel: t('cloudSave.files'),
    preview: preview && {
      label: t('cloudSave.previewLocal', {username: preview.username}),
      loading: t('status.loading'),
      failed: t('cloudSave.statisticsFailed'),
      async request(signal) {
        return version('browser', local.modifiedAt, await preview.request(signal), local.files);
      },
    },
    versions: [
      version('browser', local.modifiedAt, local.statistics, local.files),
      version('cloud', uploadedAt, cloud?.statistics, cloud?.files ?? []),
    ],
  };
}
