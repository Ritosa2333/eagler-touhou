import {z} from 'zod';
import {accountSession} from './account-session';
import {linkAbortSignals} from './abort-signals';
import {isGameId, isMultiplayerProductId, isProductId, type GameId} from '../../src/contracts/product-catalog.mts';
import {accountRequest, AccountRequestError} from './account-client';

const count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable(),time=z.number().finite().nonnegative().nullable();
const mode=z.enum(['pointdevice','legacy']).optional();
const identity={character:z.number().int().min(0).max(63),shot:z.number().int().min(0).max(63).nullable(),mode};
const spellCard=z.object({
  number:z.number().int().min(1).max(141),name:z.string().max(49).optional(),
  attempts:z.array(z.number().int().min(0).max(65535)).length(6),captures:z.array(z.number().int().min(0).max(65535)).length(6),
});
const spellCount = z.number().int().min(0).max(2147483647);
const spellTally = z.object({attempts:spellCount,captures:spellCount});
const spellArchive = z.object({
  scope:z.enum(['total','loadout']),
  cards:z.array(z.object({
    number:z.number().int().min(1).max(512),name:z.string().max(49).optional(),
    total:spellTally.optional(),
    loadouts:z.array(spellTally.extend({
      character:identity.character,shot:identity.shot,
      difficulty:z.enum(['easy','normal','hard','lunatic','extra','phantasm','overdrive','last-word']),
      activity:z.enum(['story','practice']).optional(),
    })).max(128).optional(),
  })).max(512),
});
const statistics=z.object({game:z.custom<GameId>(value=>typeof value==='string'&&isGameId(value)),parserVersion:z.literal(1),format:z.string(),complete:z.boolean(),
  playtimeSeconds:time,applicationTimeSeconds:time,playCount:count,clearCount:count,oneCreditClearCount:count.default(null),
  loadouts:z.array(z.object({...identity,playtimeSeconds:time,playCount:count})).max(128),
  progress:z.array(z.object({...identity,difficulty:z.enum(['easy','normal','hard','lunatic','extra','phantasm','overdrive']),cleared:z.boolean().nullable(),oneCreditClear:z.boolean().nullable(),clearCount:count,playCount:count,bestScore:count,playtimeSeconds:time})).max(1024),
  spellCards:z.array(spellCard).max(141).optional(),
  spellArchive:z.unknown().optional(),
  warnings:z.array(z.string()).max(6)}).transform(value=>{
    // Optional display statistics must not block access to the save files.
    const archive=spellArchive.optional().safeParse(value.spellArchive);
    return {...value,spellArchive:archive.success?archive.data:undefined,
      warnings:archive.success?value.warnings:[...new Set([...value.warnings,'spell-archive-unavailable'])]};
  });
const productId=z.custom<string>(value=>typeof value==='string'&&isProductId(value));
const fileInfo=z.object({name:z.string(),bytes:z.number().int().positive(),sha256:z.string().regex(/^[a-f0-9]{64}$/)});
const snapshot=z.object({product:productId,revision:z.number().int().positive(),uploadedAt:z.string().datetime(),files:z.array(fileInfo).max(6),statistics});
const pendingSession=z.object({product:productId,deviceId:z.string().uuid(),runId:z.string().uuid(),baseRevision:z.number().int().nonnegative(),startedAt:z.string().datetime()});
const listing=z.object({products:z.array(z.object({id:productId,game:z.custom<GameId>(value=>typeof value==='string'&&isGameId(value)),multiplayer:z.boolean(),files:z.array(z.string()),requiredFiles:z.array(z.string()),revision:z.number().int().nonnegative()})).max(32),saves:z.array(snapshot).max(64),pending:z.array(pendingSession).max(512).default([]),limits:z.object({fileBytes:z.number().positive(),totalBytes:z.number().positive(),files:z.number().int().positive().max(6)})});
const profile=z.object({career:z.boolean(),records:z.boolean(),playtimeSeconds:time,games:z.array(z.object({product:productId,uploadedAt:z.string().datetime(),statistics})).max(16)});
export type CloudSaveList=z.infer<typeof listing>;
export type CloudSaveSnapshot=z.infer<typeof snapshot>;
export type SelectedCloudSave = CloudSaveSnapshot & {owner: string};
export class CloudSaveRecoveryError extends AggregateError {
  // Keep local bytes out of diagnostics, status snapshots and account requests.
  readonly #originals = new Map<string, Uint8Array>();
  constructor(errors: unknown[], readonly recovery: 'incomplete' | 'unverified',
      originals: ReadonlyMap<string, number[] | null>) {
    super(errors, recovery === 'incomplete' ? 'Cloud save rollback did not restore all original files'
      : 'Cloud save restore failed and the original files could not be verified');
    this.name = 'CloudSaveRecoveryError';
    for (const [name, bytes] of originals) if (bytes) this.#originals.set(name, Uint8Array.from(bytes));
  }
  get originals(): ReadonlyMap<string, Uint8Array> { return this.#originals; }
}
export type SaveStatistics=z.infer<typeof statistics>;
export type SaveProgress=SaveStatistics['progress'][number];
export type SpellCardCapture=z.infer<typeof spellCard>;
export type SpellArchive=z.infer<typeof spellArchive>;
export type ProfileStatistics=z.infer<typeof profile>;
export function supportsCloudSaveSync(product: string) {
  return isProductId(product) && !isMultiplayerProductId(product);
}
export function cloudSaveFileName(allowed:readonly string[],name:string) {
  const normalized=name.normalize('NFC').toLowerCase();
  const matches=allowed.filter(path=>{const value=path.normalize('NFC').toLowerCase();return value===normalized||value.slice(value.lastIndexOf('/')+1)===normalized;});
  return matches.length===1?matches[0]:undefined;
}
function parse<S extends z.ZodTypeAny>(schema:S,value:unknown):z.output<S> {const result=schema.safeParse(value);if(!result.success)throw new AccountRequestError('ACCOUNT_RESPONSE_INVALID');return result.data;}

type SaveAccess = {owner: string; signal: AbortSignal};
type SaveRequest = SaveAccess & {product: string};
type SaveVersion = SaveRequest & {revision: number};
type SaveSession = SaveVersion & Pick<CloudSaveList['pending'][number], 'deviceId' | 'runId'>;
type SaveTransfer = SaveRequest & {files: readonly File[]};
type Upload = SaveTransfer & {revision: number};
type Preview = SaveTransfer & {comparison: AbortSignal; membership: AbortSignal};

async function requestSave<T>(
  request: SaveAccess | SaveRequest | Preview,
  suffix: string,
  body: FormData | Record<string, unknown> | undefined,
  options: {timeoutMs?: number; responseType?: 'blob'; fresh?: boolean} = {},
) {
  const {owner, signal} = request;
  const preview = 'comparison' in request;
  const account = accountSession.getSnapshot();
  if (account.status !== 'member' || account.user.username.toLowerCase() !== owner.toLowerCase() ||
      (preview && account.signal !== request.membership) ||
      (account.expiresAt !== undefined && account.expiresAt <= Date.now()))
    throw new DOMException('Account changed', 'AbortError');
  const linked = linkAbortSignals(signal, account.signal, preview ? request.comparison : undefined);
  try {
    if (linked.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    const path = 'product' in request ? `v1/me/cloud-saves/${request.product}${suffix}` : 'v1/me/cloud-saves';
    const result = await accountRequest<T>(path, body, {
      ...options, signal: linked.signal, cacheOwner: owner.toLowerCase(),
      checkSession: session => accountSession.confirmRecipient(owner, session),
    });
    if (linked.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    return result;
  } finally {
    linked.dispose();
  }
}

export async function listCloudSaves({owner, signal, fresh = true}: SaveAccess & {fresh?: boolean}) {
  return parse(listing, await requestSave({owner, signal}, '', undefined, {fresh}));
}

export function startCloudSaveSession(session: SaveSession) {
  const {deviceId, runId, revision} = session;
  return requestSave(session, '/sessions', {deviceId, runId, baseRevision: revision, allowPending: true});
}

export function completeCloudSaveSession(session: SaveSession) {
  const {deviceId, runId, revision} = session;
  return requestSave(session, '/sessions/complete', {deviceId, runId, baseRevision: revision});
}

function sendSaveFiles(transfer: Upload | Preview) {
  const preview = 'comparison' in transfer;
  const form = new FormData();
  if (!preview) form.append('baseRevision', String(transfer.revision));
  for (const file of transfer.files) form.append('files', file, file.name);
  return requestSave(transfer, preview ? '/preview' : '', form, {timeoutMs: preview ? 2500 : 90_000});
}

export async function uploadCloudSave(upload: Upload) {
  return parse(snapshot, await sendSaveFiles(upload));
}

export function cloudSavePreview(product: string, files: readonly File[], comparison: AbortSignal) {
  const account = accountSession.getSnapshot();
  if (account.status !== 'member' || comparison.aborted || !files.length) return;
  const preview = {owner: account.user.username, product, files: [...files], comparison, membership: account.signal};
  return {
    username: preview.owner,
    async request(signal: AbortSignal) {
      const result = await sendSaveFiles({...preview, signal});
      return parse(z.object({product: z.literal(product), files: z.array(fileInfo).max(6), statistics}), result).statistics;
    },
  };
}
export async function deleteCloudSave(target: SaveVersion) {
  return parse(z.object({revision: z.number().int().nonnegative()}),
    await requestSave(target, '/delete', {baseRevision: target.revision}));
}
export function downloadCloudSave(target: SaveVersion) {
  return requestSave<Blob>(target, `/${target.revision}/download`, undefined, {responseType: 'blob', timeoutMs: 90_000});
}
export async function getProfileStatistics(username:string,signal?:AbortSignal,anonymous=false) {return parse(profile,await accountRequest(`v1/profiles/${encodeURIComponent(username)}/statistics`,undefined,{signal,anonymous}));}
export function formatPlaytime(seconds:number,locale:string) {
  const minutes=Math.floor(seconds/60),hours=Math.floor(minutes/60);
  const format = (value:number,unit:'hour'|'minute'|'second') => {
    if (locale === 'zh-CN') {
      const label = unit === 'hour' ? '小时' : unit === 'second' ? '秒' : hours ? '分' : '分钟';
      return new Intl.NumberFormat(locale).format(value) + ' ' + label;
    }
    return new Intl.NumberFormat(locale,{style:'unit',unit,unitDisplay:'short'}).format(value);
  };
  if (minutes===0) return seconds>0 && seconds<1 ? '<' + format(1,'second') : format(Math.floor(seconds),'second');
  return hours ? [format(hours,'hour'), minutes%60 ? format(minutes%60,'minute') : ''].filter(Boolean).join(' ') : format(minutes,'minute');
}
