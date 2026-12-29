import {afterEach,expect,it,vi} from 'vitest';
import {windowsScoreFile} from '../fixtures/windows-score-file.mjs';

afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs();vi.resetModules();});

function snapshot(game,archive){
  return {product:game,revision:3,uploadedAt:'2026-11-27T00:00:00.000Z',
    files:[{name:'score.dat',bytes:2807,sha256:'a'.repeat(64)}],
    statistics:{game,parserVersion:1,format:'test',complete:true,
      playtimeSeconds:null,applicationTimeSeconds:null,playCount:null,clearCount:null,
      loadouts:[],progress:[],warnings:[],...(archive?{spellArchive:archive}:{})}};
}

// CATK parser regression sample: card 206 is Last Word, practice 19/1.
const archive={scope:'loadout',cards:[{number:206,loadouts:[{
  character:2,shot:0,difficulty:'last-word',activity:'practice',attempts:19,captures:1,
}]}]};

async function client(value){
  vi.stubEnv('VITE_ACCOUNTS_ENABLED','true');
  vi.stubGlobal('location',{origin:'https://touhouonline.com'});
  vi.stubGlobal('fetch',vi.fn(async input=>{
    if (input === '/api/ready') return Response.json({ready:true});
    if (input === '/api/auth/get-session') return Response.json({user:{username:'alice',name:'Alice'}});
    return Response.json(value);
  }));
  return import('../../app/services/cloud-saves.ts');
}

function listing(saves){return {products:[],saves,pending:[],limits:{fileBytes:4194304,totalBytes:8388608,files:6}};}

it('reads mixed saves with th08 Last Word and preserves practice counters',async()=>{
  const saves=[snapshot('th07'),snapshot('th08',archive)];
  const api=await client(listing(saves));
  const result=await readSaves(api);
  expect(result.saves).toHaveLength(2);
  expect(result.saves[1].statistics.spellArchive).toEqual(archive);
  expect(result.saves[1].files).toEqual(saves[1].files);
});

it.each(['new-difficulty',null])('isolates unsupported optional archive data (%s)',async difficulty=>{
  const unsupported=structuredClone(archive);
  unsupported.cards[0].loadouts[0].difficulty=difficulty;
  const saves=[snapshot('th07'),snapshot('th08',unsupported)];
  const api=await client(listing(saves));
  const result=await readSaves(api);
  expect(result.saves).toHaveLength(2);
  expect(result.saves[1]).toMatchObject({revision:3,files:saves[1].files});
  expect(result.saves[1].statistics.spellArchive).toBeUndefined();
  expect(result.saves[1].statistics.warnings).toContain('spell-archive-unavailable');
  expect(result.saves[0].statistics.warnings).toEqual([]);
});

async function readSaves(api) {
  const account = await signedIn();
  const {user, signal} = account.getSnapshot();
  return api.listCloudSaves({owner:user.username, signal});
}

async function signedIn() {
  const {accountSession} = await import('../../app/services/account-session.ts');
  await accountSession.whenReady();
  return accountSession;
}

it.each(['th16','th17'])('uses the selected %s file for local statistics', async game => {
  await client(snapshot(game));
  await signedIn();
  const requests = fetch.mock.calls.length;
  const {compareSaveVersions} = await import('../../app/services/cloud-save-comparison.ts');
  const score = new File([windowsScoreFile(game)], `score${game}.dat`);
  const comparison = await compareSaveVersions(game, [score], null, 'unknown', new AbortController().signal);
  expect(comparison.local.statistics).toMatchObject({playCount:3,playtimeSeconds:3600.25});
  expect(comparison.preview).toBeUndefined();
  expect(fetch.mock.calls).toHaveLength(requests);
});

it('reuses matching cloud statistics and never offers an empty file for preview', async () => {
  const cloud = snapshot('th06');
  await client(cloud);
  await signedIn();
  const requests = fetch.mock.calls.length;
  const {compareSaveVersions} = await import('../../app/services/cloud-save-comparison.ts');
  const signal = new AbortController().signal;
  const same = await compareSaveVersions('th06', [new File(['file'],'score.dat')], cloud, 'same', signal);
  expect(same.local.statistics).toEqual(cloud.statistics);
  expect(same.preview).toBeUndefined();
  const empty = await compareSaveVersions('th06', [], cloud, 'cloud-ahead', signal);
  expect(empty.local.statistics).toBeNull();
  expect(empty.preview).toBeUndefined();
  expect(fetch.mock.calls).toHaveLength(requests);
});

it('also accepts Last Word in preview, upload and public profile responses',async()=>{
  const save=snapshot('th08',archive);
  const api=await client(save);
  const account=await signedIn();
  const signal=account.getSnapshot().signal;
  const files=[new File(['file'],'score.dat')];
  const preview=api.cloudSavePreview('th08',files,signal);
  expect((await preview.request(signal)).spellArchive).toEqual(archive);
  const upload=await api.uploadCloudSave({owner:'alice',product:'th08',revision:2,files,signal});
  expect(upload.statistics.spellArchive).toEqual(archive);
  vi.stubGlobal('fetch',async()=>Response.json({career:true,records:true,playtimeSeconds:null,games:[save]}));
  expect((await api.getProfileStatistics('test')).games[0].statistics.spellArchive).toEqual(archive);
});

it('continues to reject invalid revision and file integrity metadata',async()=>{
  const save=snapshot('th08',archive);save.revision=-1;save.files[0].sha256='invalid';
  const api=await client(listing([save]));
  await expect(readSaves(api)).rejects.toMatchObject({code:'ACCOUNT_RESPONSE_INVALID'});
});

it('accepts older archives without activity',async()=>{
  const legacy=structuredClone(archive);delete legacy.cards[0].loadouts[0].activity;
  legacy.cards[0].loadouts[0].difficulty='normal';
  const api=await client(listing([snapshot('th07',legacy)]));
  expect((await readSaves(api)).saves[0].statistics.spellArchive).toEqual(legacy);
});

it.each(['preview','upload'])('keeps %s files on this device after a silent account change', async action => {
  const save = snapshot('th06');
  const api = await client(save);
  let username = 'bob';
  const sent = [];
  vi.stubGlobal('fetch', async (path, options) => {
    if (path === '/api/ready') return Response.json({ready:true});
    if (path === '/api/auth/get-session') return Response.json({user:{username,name:username}});
    const file = options.body.get('files');
    sent.push({username,path,revision:options.body.get('baseRevision'),bytes:[...new Uint8Array(await file.arrayBuffer())]});
    return Response.json(save);
  });
  const account = await signedIn();
  const files = [new File([new Uint8Array([4,5,6])],'score.dat')];
  const signal = new AbortController().signal;
  const preview = api.cloudSavePreview('th06', files, signal);
  const send = () => action === 'preview' ? preview.request(signal) :
    api.uploadCloudSave({owner:'bob',product:'th06',revision:1,files,signal});
  await send();
  username = 'carol';
  await expect(send()).rejects.toMatchObject({name:'AbortError'});
  expect(sent).toEqual([{
    username:'bob', path:'/api/v1/me/cloud-saves/th06'+(action === 'preview' ? '/preview' : ''),
    revision:action === 'preview' ? null : '1', bytes:[4,5,6],
  }]);
  expect(account.getSnapshot().user.username).toBe('carol');
});

it('does not let a backup endpoint confirm the recipient at a different origin', async () => {
  const edge = 'https://api.touhouonline.com';
  vi.stubEnv('VITE_ACCOUNT_EDGE_ORIGIN', edge);
  vi.stubEnv('VITE_ACCOUNT_DIRECT_ORIGIN', 'https://direct-api.touhouonline.com');
  const api = await client(snapshot('th06'));
  const sent = [];
  let unavailable = false;
  vi.stubGlobal('fetch', async (url, options) => {
    const {origin,pathname} = new URL(url,location.origin);
    if (pathname === '/api/ready') return Response.json({ready:true},{headers:{'X-Eagler-Account-Route':'edge'}});
    if (pathname === '/api/auth/get-session') {
      if (unavailable && origin === edge) return new Response(null,{status:522});
      return Response.json({user:{username:'bob',name:'Bob'}});
    }
    sent.push([origin,options.body.get('files').name]);
    return Response.json(snapshot('th06'));
  });
  const account = await signedIn();
  const preview = api.cloudSavePreview('th06',[new File(['file'],'score.dat')],account.getSnapshot().signal);
  const signal = new AbortController().signal;
  unavailable = true;
  await expect(preview.request(signal)).rejects.toMatchObject({code:'ACCOUNT_API_UNAVAILABLE'});
  expect(sent).toEqual([]);
  unavailable = false;
  await preview.request(signal);
  expect(sent).toEqual([[edge,'score.dat']]);
});

it.each(['list', 'begin', 'finish'])('checks the cloud account before %s even with identical progress', async action => {
  const saves = listing([snapshot('th06')]);
  const api = await client(saves);
  let username = 'bob';
  const calls = [];
  vi.stubGlobal('fetch', async (path, options) => {
    if (path === '/api/ready') return Response.json({ready:true});
    if (path === '/api/auth/get-session') return Response.json({user:{username,name:username}});
    calls.push([username,path,options.body && JSON.parse(options.body)]);
    return Response.json(saves);
  });
  const account = await signedIn();
  const owner = 'bob', signal = new AbortController().signal;
  const marker = {owner, signal, product:'th06', revision:3, runId:'round', deviceId:'browser'};
  const run = () => action === 'list' ? api.listCloudSaves({owner, signal}) :
    action === 'begin' ? api.startCloudSaveSession(marker) : api.completeCloudSaveSession(marker);
  await run();
  username = 'carol';
  await expect(run()).rejects.toMatchObject({name:'AbortError'});
  expect(account.getSnapshot().user.username).toBe('carol');
  const session = {deviceId:'browser',runId:'round',baseRevision:3};
  const expected = {
    list:['bob','/api/v1/me/cloud-saves',undefined],
    begin:['bob','/api/v1/me/cloud-saves/th06/sessions',{...session,allowPending:true}],
    finish:['bob','/api/v1/me/cloud-saves/th06/sessions/complete',session],
  };
  expect(calls).toEqual([expected[action]]);
});

it.each(['download','delete'])('rejects %s under another account even at the same revision', async action => {
  const api = await client(null);
  let username = 'bob';
  const calls = [];
  vi.stubGlobal('fetch', async (path, options) => {
    if (path === '/api/ready') return Response.json({ready:true});
    if (path === '/api/auth/get-session') return Response.json({user:{username,name:username}});
    calls.push([username,path,options.body && JSON.parse(options.body)]);
    return Response.json({revision:2});
  });
  const account = await signedIn();
  const target = {owner:'bob',product:'th06',revision:1,signal:new AbortController().signal};
  const run = () => action === 'delete' ? api.deleteCloudSave(target) : api.downloadCloudSave(target);
  await run();
  username = 'carol';
  await expect(run()).rejects.toMatchObject({name:'AbortError'});
  expect(account.getSnapshot().user.username).toBe('carol');
  expect(calls).toEqual([action === 'delete'
    ? ['bob','/api/v1/me/cloud-saves/th06/delete',{baseRevision:1}]
    : ['bob','/api/v1/me/cloud-saves/th06/1/download',undefined]]);
});

it.each(['bob','carol'])('only retries a download at the backup for its owner (backup signed in as %s)', async backup => {
  const edge = 'https://api.touhouonline.com', direct = 'https://direct-api.touhouonline.com';
  vi.stubEnv('VITE_ACCOUNT_EDGE_ORIGIN', edge);
  vi.stubEnv('VITE_ACCOUNT_DIRECT_ORIGIN', direct);
  const api = await client(null);
  const downloads = [];
  vi.stubGlobal('fetch', async url => {
    const {origin,pathname} = new URL(url,location.origin);
    if (pathname === '/api/ready') return Response.json({ready:true},{headers:{'X-Eagler-Account-Route':'edge'}});
    if (pathname === '/api/auth/get-session') {
      const username = origin === direct ? backup : 'bob';
      return Response.json({user:{username,name:username}});
    }
    downloads.push(origin);
    return origin === edge ? new Response(null,{status:522}) : new Response(backup);
  });
  await signedIn();
  const result = api.downloadCloudSave({owner:'bob',product:'th06',revision:1,signal:new AbortController().signal});
  if (backup === 'bob') {
    expect(await (await result).text()).toBe('bob');
    expect(downloads).toEqual([edge,direct]);
  } else {
    await expect(result).rejects.toMatchObject({name:'AbortError'});
    expect(downloads).toEqual([edge]);
  }
});

it('shows the same local files and account that authorize the multipart preview',async()=>{
  const save=snapshot('th06');
  await client(save);
  await signedIn();
  const sent=[];
  vi.stubGlobal('fetch',async(path,{body}={})=>{
    if(path==='/api/ready')return Response.json({ready:true});
    if(path==='/api/auth/get-session')return Response.json({user:{username:'alice',name:'Alice'}});
    sent.push({path,fields:[...body.keys()],files:await Promise.all(body.getAll('files').map(async file=>
      [file.name,[...new Uint8Array(await file.arrayBuffer())]]))});
    return Response.json(save);
  });
  const {compareSaveVersions,saveComparisonCards}=await import('../../app/services/cloud-save-comparison.ts');
  const selected=[new File([Uint8Array.of(0,255,7)],'score.dat'),new File([Uint8Array.of(88)],'th06.cfg')];
  const choice=new AbortController();
  const comparing=compareSaveVersions('th06',selected,save,'unknown',choice.signal);
  selected.splice(0,2,new File(['other'],'other.dat'));
  const cards=saveComparisonCards(await comparing,'en', (key,params)=>params?.username??key);
  expect(cards.preview.label).toBe('alice');
  expect(cards.versions[0].files).toEqual([{name:'score.dat',size:'3 B'},{name:'th06.cfg',size:'1 B'}]);
  expect(sent).toEqual([]);
  await cards.preview.request(new AbortController().signal);
  expect(sent).toEqual([{path:'/api/v1/me/cloud-saves/th06/preview',fields:['files','files'],
    files:[['score.dat',[0,255,7]],['th06.cfg',[88]]]}]);
  choice.abort();
  await expect(cards.preview.request(new AbortController().signal)).rejects.toMatchObject({name:'AbortError'});
  expect(sent).toHaveLength(1);
});
