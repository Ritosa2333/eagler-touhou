import {afterEach, expect, it, vi} from 'vitest';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function loadAccountClient(fetcher) {
  vi.stubEnv('VITE_ACCOUNTS_ENABLED', 'true');
  vi.stubGlobal('location', {origin: 'https://touhouonline.com'});
  vi.stubGlobal('fetch', fetcher);
  return import('../../app/services/account-client.ts');
}

it('preserves server validation codes and explains rejected account input', async () => {
  const {accountRequest, AccountRequestError, accountInputError} = await loadAccountClient(vi.fn(async url =>
    url === '/api/ready' ? Response.json({ready: true}) : Response.json({
      code: 'WEAK_PASSWORD', message: 'Choose a less predictable password.',
    }, {status: 400})));
  let rejected;
  try {await accountRequest('account/register/start', {username: 'pending'});} catch (error) {rejected = error;}
  expect(rejected).toMatchObject({code: 'WEAK_PASSWORD', status: 400});
  expect(accountInputError(rejected)).toBe('account.passwordWeak');
  expect(accountInputError(new AccountRequestError('PASSWORD_TOO_SHORT', 400))).toBe('account.passwordLength');
  expect(accountInputError(new AccountRequestError('PASSWORD_TOO_LONG', 400))).toBe('account.passwordTooLong');
  expect(accountInputError(new AccountRequestError('DISPOSABLE_EMAIL', 400))).toBe('account.disposableEmail');
  expect(accountInputError(new AccountRequestError('INVALID_OTP', 400))).toBeUndefined();
  expect(accountInputError(new TypeError('Network error'))).toBeUndefined();
});

it('shares a live cloud-save listing while cancellation belongs to each caller', async () => {
  let respond;
  const reads = [];
  const {accountRequest} = await loadAccountClient(vi.fn((url, init) => {
    if (url === '/api/ready') return Promise.resolve(Response.json({ready: true}));
    reads.push(init);
    return new Promise(resolve => {respond = resolve;});
  }));
  const controller = new AbortController();
  const cancelled = accountRequest('v1/me/cloud-saves', undefined, {signal: controller.signal});
  const other = accountRequest('v1/me/cloud-saves');
  await vi.waitFor(() => expect(reads).toHaveLength(1));
  controller.abort();
  await expect(cancelled).rejects.toMatchObject({name: 'AbortError'});
  expect(reads[0].signal.aborted).toBe(false);
  respond(Response.json({revision: 3}));
  await expect(other).resolves.toEqual({revision: 3});
});

it('starts a new cloud listing after an account change and rejects the old account response', async () => {
  const reads = [];
  const {accountRequest, cancelAccountRequests} = await loadAccountClient(vi.fn((url, init) => {
    if (url === '/api/ready') return Promise.resolve(Response.json({ready: true}));
    return new Promise(resolve => reads.push({init, resolve}));
  }));
  const old = accountRequest('v1/me/cloud-saves');
  await vi.waitFor(() => expect(reads).toHaveLength(1));
  cancelAccountRequests();
  const next = accountRequest('v1/me/cloud-saves');
  await vi.waitFor(() => expect(reads).toHaveLength(2));
  reads[0].resolve(Response.json({owner: 'alice'}));
  reads[1].resolve(Response.json({owner: 'bob'}));
  await expect(old).rejects.toMatchObject({name: 'AbortError'});
  await expect(next).resolves.toEqual({owner: 'bob'});
});

it('does not reuse a listing started before a cloud-save write', async () => {
  const reads = [];
  const {accountRequest} = await loadAccountClient(vi.fn((url, init) => {
    if (url === '/api/ready') return Promise.resolve(Response.json({ready: true}));
    if (init.method === 'POST') return Promise.resolve(Response.json({revision: 2}));
    return new Promise(resolve => reads.push(resolve));
  }));
  const old = accountRequest('v1/me/cloud-saves');
  await vi.waitFor(() => expect(reads).toHaveLength(1));
  await accountRequest('v1/me/cloud-saves/th06/delete', {baseRevision: 1});
  const next = accountRequest('v1/me/cloud-saves');
  await vi.waitFor(() => expect(reads).toHaveLength(2));
  reads[0](Response.json({revision: 1}));
  reads[1](Response.json({revision: 2}));
  await expect(old).resolves.toEqual({revision: 1});
  await expect(next).resolves.toEqual({revision: 2});
  await expect(accountRequest('v1/me/cloud-saves', undefined, {fresh: false})).resolves.toEqual({revision: 2});
  expect(reads).toHaveLength(2);
});

it('reuses recent cloud statistics for navigation while fresh reads and expiry reach the server', async () => {
  let reads = 0;
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
  try {
    const {accountRequest, cancelAccountRequests} = await loadAccountClient(vi.fn(async url =>
      url === '/api/ready' ? Response.json({ready: true}) : Response.json({revision: ++reads})));
    const hint = (cacheOwner = 'alice') => accountRequest('v1/me/cloud-saves', undefined, {fresh: false, cacheOwner});
    await expect(hint()).resolves.toEqual({revision: 1});
    await expect(hint()).resolves.toEqual({revision: 1});
    const cancelled = new AbortController();
    cancelled.abort();
    await expect(accountRequest('v1/me/cloud-saves', undefined, {fresh: false, signal: cancelled.signal}))
      .rejects.toMatchObject({name: 'AbortError'});
    await expect(accountRequest('v1/me/cloud-saves', undefined, {fresh: true})).resolves.toEqual({revision: 2});
    await expect(hint()).resolves.toEqual({revision: 2});
    clock.mockReturnValue(1_030_001);
    await expect(hint()).resolves.toEqual({revision: 3});
    await expect(hint('bob')).resolves.toEqual({revision: 4});
    cancelAccountRequests();
    await expect(hint()).resolves.toEqual({revision: 5});
    expect(reads).toBe(5);
  } finally {clock.mockRestore();}
});

it('invalidates statistics read while an upload was still pending', async () => {
  let revision = 1, finishWrite;
  const {accountRequest} = await loadAccountClient(vi.fn(async (url, init) => {
    if (url === '/api/ready') return Response.json({ready: true});
    if (init.method === 'POST') return new Promise(resolve => {finishWrite = () => {
      revision = 2;
      resolve(Response.json({revision}));
    };});
    return Response.json({revision});
  }));
  const hint = () => accountRequest('v1/me/cloud-saves', undefined, {fresh: false});
  await expect(hint()).resolves.toEqual({revision: 1});
  const writing = accountRequest('v1/me/cloud-saves/th06', {baseRevision: 1});
  await vi.waitFor(() => expect(finishWrite).toBeTypeOf('function'));
  await expect(hint()).resolves.toEqual({revision: 1});
  finishWrite();
  await writing;
  await expect(hint()).resolves.toEqual({revision: 2});
});

it('keeps writes on the account origin when readiness fails', async () => {
  const fetcher = vi.fn(async () => {throw new TypeError('connection lost');});
  const {accountRequest} = await loadAccountClient(fetcher);
  await expect(accountRequest('auth/sign-in/email', {email: 'player@example.com', password: 'private-pass'}))
    .rejects.toMatchObject({code: 'ACCOUNT_API_UNAVAILABLE'});
  expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual(['/api/ready']);
});

it('reports a transient read failure on the account origin', async () => {
  const fetcher = vi.fn(async input => input === '/api/ready' ? Response.json({ready: true}) : new Response(null, {status: 503}));
  const {accountRequest} = await loadAccountClient(fetcher);
  await expect(accountRequest('v1/profiles/reimu')).rejects.toMatchObject({code: 'ACCOUNT_API_UNAVAILABLE', status: 503});
  expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual(['/api/ready', '/api/v1/profiles/reimu']);
});

it('accepts usernames containing dots and underscores in public-profile paths', async () => {
  const fetcher = vi.fn(async input => {
    const url = String(input);
    if (url === '/api/ready') return Response.json({ready: true});
    if (url === '/api/v1/profiles/reimu.1_test') return Response.json({username: 'reimu.1_test'});
    throw new Error(`Unexpected request: ${url}`);
  });
  const {accountRequest} = await loadAccountClient(fetcher);

  await expect(accountRequest('v1/profiles/reimu.1_test')).resolves.toEqual({username: 'reimu.1_test'});
  expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual(['/api/ready', '/api/v1/profiles/reimu.1_test']);
});

it.each([401, 403, 404])('preserves empty %s responses instead of treating them as an outage', async status => {
  const fetcher = vi.fn(async input => {
    const url = String(input);
    if (url === '/api/ready') return Response.json({ready: true});
    if (url === '/api/v1/profiles/missing_user') return new Response(null, {status});
    throw new Error(`Unexpected request: ${url}`);
  });
  const {accountRequest} = await loadAccountClient(fetcher);

  await expect(accountRequest('v1/profiles/missing_user')).rejects.toMatchObject({
    name: 'AccountRequestError', code: 'ACCOUNT_REQUEST_FAILED', status,
  });
  expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual(['/api/ready', '/api/v1/profiles/missing_user']);
});

it('blocks account requests when production flags disable account features', async () => {
  vi.stubEnv('VITE_PREVIEW_FEATURES', 'true');
  vi.stubEnv('VITE_ACCOUNTS_ENABLED', 'false');
  const fetcher = vi.fn();
  vi.stubGlobal('location', {origin: 'https://touhouonline.com'});
  vi.stubGlobal('fetch', fetcher);
  vi.resetModules();
  const {accountRequest} = await import('../../app/services/account-client.ts');

  await expect(accountRequest('auth/get-session')).rejects.toMatchObject({
    name: 'AccountRequestError', code: 'ACCOUNT_FEATURE_DISABLED',
  });
  expect(fetcher).not.toHaveBeenCalled();
});

it('does not replay a write after dispatch when the connection fails', async () => {
  const fetcher = vi.fn(async input => {
    const url = String(input);
    if (url === '/api/ready') return Response.json({ready: true});
    if (url === '/api/auth/email-otp/send-verification-otp') throw new Error('connection lost');
    throw new Error(`Unexpected request: ${url}`);
  });
  const {accountRequest, AccountRequestError} = await loadAccountClient(fetcher);

  await expect(accountRequest('auth/email-otp/send-verification-otp', {email: 'player@example.com'}))
    .rejects.toMatchObject({name: 'AccountRequestError', code: 'ACCOUNT_REQUEST_FAILED'});
  expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
    '/api/ready', '/api/auth/email-otp/send-verification-otp',
  ]);
  expect(AccountRequestError).toBeTypeOf('function');
});

it('does not dispatch an account request when its readiness probe is cancelled', async () => {
  let signal, rejectProbe;
  const fetcher = vi.fn((input, init = {}) => {
    const url = String(input);
    if (url === '/api/ready') {
      signal = init.signal;
      return new Promise((resolve, reject) => {
        rejectProbe = reject;
        signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), {once: true});
      });
    }
    throw new Error(`The account request must not be dispatched: ${url}`);
  });
  const {accountRequest} = await loadAccountClient(fetcher);
  const controller = new AbortController();
  const pending = accountRequest('auth/get-session', undefined, {signal: controller.signal});
  for (let attempt = 0; attempt < 20 && !rejectProbe; attempt++) await new Promise(resolve => setTimeout(resolve, 0));
  expect(signal).toBeDefined();
  controller.abort();
  await expect(pending).rejects.toMatchObject({name: 'AbortError'});
  expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual(['/api/ready']);
});

it('shares readiness and public profile reads across independent callers', async () => {
  let ready, respondProfile;
  const fetcher = vi.fn((url, init) => {
    if (url === '/api/ready') return new Promise(resolve => {ready=resolve;});
    if (url === '/api/v1/profiles/reimu') return new Promise(resolve => {
      expect(init.credentials).toBe('omit');
      respondProfile=resolve;
    });
    if (url === '/api/auth/get-session') return Promise.resolve(Response.json(null));
    throw new Error(`Unexpected request: ${url}`);
  });
  const {accountRequest,cancelAccountRequests} = await loadAccountClient(fetcher);
  const first = new AbortController();
  const cancelled = accountRequest('v1/profiles/reimu',undefined,{signal:first.signal});
  const profile = accountRequest('v1/profiles/reimu');
  const session = accountRequest('auth/get-session');
  expect(fetcher.mock.calls.map(([url])=>url)).toEqual(['/api/ready']);
  first.abort();
  await expect(cancelled).rejects.toMatchObject({name:'AbortError'});
  ready(Response.json({ready:true}));
  await expect(session).resolves.toBeNull();
  cancelAccountRequests();
  respondProfile(Response.json({username:'reimu'}));
  await expect(profile).resolves.toEqual({username:'reimu'});
  await expect(accountRequest('auth/get-session')).resolves.toBeNull();
  expect(fetcher.mock.calls.map(([url])=>url)).toEqual(['/api/ready','/api/v1/profiles/reimu','/api/auth/get-session','/api/auth/get-session']);
});

it('cancels a write during readiness and allows a new account request afterward', async () => {
  let rejectFirstProbe, probes = 0;
  const fetcher = vi.fn((input, init = {}) => {
    const url = String(input);
    if (url === '/api/ready') {
      probes++;
      if (probes === 1) return new Promise((resolve, reject) => {
        rejectFirstProbe = reject;
        init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), {once: true});
      });
      return Promise.resolve(Response.json({ready: true}));
    }
    if (url === '/api/auth/get-session') return Promise.resolve(Response.json({user: {username: 'bob'}}));
    throw new Error(`The cancelled write must not be dispatched: ${url}`);
  });
  const {accountRequest, cancelAccountRequests} = await loadAccountClient(fetcher);
  const staleWrite = accountRequest('v1/me/profile', {name: 'Alice draft'});
  for (let attempt = 0; attempt < 20 && !rejectFirstProbe; attempt++) await new Promise(resolve => setTimeout(resolve, 0));
  expect(rejectFirstProbe).toBeTypeOf('function');
  cancelAccountRequests();
  await expect(staleWrite).rejects.toMatchObject({name: 'AbortError'});
  await expect(accountRequest('auth/get-session')).resolves.toEqual({user: {username: 'bob'}});
  expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
    '/api/ready', '/api/ready', '/api/auth/get-session',
  ]);
});

const direct = 'https://direct-api.touhouonline.com';
const directOrigins = [direct, direct + ':8443'];
it.each(directOrigins)('keeps reads, writes and profile media on %s regardless of route headers', async origin => {
  vi.stubEnv('VITE_ACCOUNT_DIRECT_ORIGIN', origin);
  const calls = [];
  const {accountAssetUrl} = await import('../../app/services/account-route');
  const {accountRequest} = await loadAccountClient(vi.fn(async url => {
    calls.push(url);
    return Response.json({ready: true}, {headers: {'X-Eagler-Account-Route': 'edge'}});
  }));
  await accountRequest('auth/get-session');
  await accountRequest('auth/sign-in/email', {email: 'player@example.com'});
  expect(calls).toEqual([origin+'/api/ready', origin+'/api/auth/get-session', origin+'/api/auth/sign-in/email']);
  const image = '/api/v1/profiles/alice/avatar/0123456789abcdef';
  expect(accountAssetUrl(image)).toBe(origin+image);
  expect(accountAssetUrl(origin+image)).toBe(origin+image);
  for (const mirror of ['https://ritosa.cyou', 'https://cn-site.touhouonline.com:8443']) {
    vi.stubGlobal('location', {origin: mirror});
    expect(accountAssetUrl(image)).toBe(origin+image);
  }
  vi.stubGlobal('location', {origin:'https://self-host.example'});
  expect(accountAssetUrl(image)).toBe(image);
});

it('does not trust other API ports on the official site or its mirrors', async () => {
  vi.stubEnv('VITE_ACCOUNT_DIRECT_ORIGIN', direct + ':8444');
  const {accountAssetUrl} = await import('../../app/services/account-route.ts');
  for (const site of ['https://touhouonline.com', 'https://ritosa.cyou', 'https://cn-site.touhouonline.com:8443']) {
    vi.stubGlobal('location', {origin: site});
    expect(accountAssetUrl('/api/ready')).toBe('/api/ready');
  }
});

it.each(directOrigins)('isolates test accounts and profile media from %s', async production => {
  vi.stubEnv('VITE_ACCOUNT_DIRECT_ORIGIN', production);
  const origin = 'https://direct-api.test.touhouonline.com';
  const fetcher = vi.fn(async () => Response.json({ready:true}));
  const {accountRequest} = await loadAccountClient(fetcher);
  vi.stubGlobal('location', {origin:'https://test.touhouonline.com'});
  const {accountAssetUrl} = await import('../../app/services/account-route');
  await accountRequest('auth/get-session');
  await accountRequest('auth/sign-out', {});
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
    origin+'/api/ready', origin+'/api/auth/get-session', origin+'/api/auth/sign-out'
  ]);
  expect(accountAssetUrl('/api/v1/profiles/alice/avatar/0123456789abcdef'))
    .toBe(origin+'/api/v1/profiles/alice/avatar/0123456789abcdef');
});

const primary = direct + ':8443';
const backup = 'https://api-fallback.touhouonline.com';
const official = ['https://touhouonline.com', 'https://ritosa.cyou', 'https://cn-site.touhouonline.com:8443'];

it.each(official)('selects the account endpoint anonymously before sending data on %s', async site => {
  vi.stubEnv('VITE_ACCOUNT_DIRECT_ORIGIN', primary);
  const fetcher = vi.fn(async url => {
    if (url === primary + '/api/ready') throw new TypeError('connection timed out');
    return Response.json(url.endsWith('/api/ready') ? {ready:true} : {ok:true});
  });
  const {accountRequest} = await loadAccountClient(fetcher);
  vi.stubGlobal('location', {origin:site});
  await Promise.all([accountRequest('auth/get-session'), accountRequest('auth/sign-in/email', {email:'a@example.com'})]);
  const calls = fetcher.mock.calls;
  expect(calls.slice(0, 2).map(([url]) => url)).toEqual([primary+'/api/ready', backup+'/api/ready']);
  for (const [, init] of calls.slice(0, 2)) {
    expect(init.credentials).toBe('omit');
    expect(init.redirect).toBe('error');
    expect(init.body).toBeUndefined();
  }
  expect(calls.slice(2).map(([url]) => url).sort()).toEqual([backup+'/api/auth/get-session', backup+'/api/auth/sign-in/email']);
  expect(calls.filter(([,init]) => init.method === 'POST')).toHaveLength(1);
  expect(calls[3][1]).toMatchObject({credentials:'include', redirect:'error'});
});

it('allows a slow overseas readiness response after direct times out, then writes once', async () => {
  vi.stubEnv('VITE_ACCOUNT_DIRECT_ORIGIN', primary);
  vi.useFakeTimers();
  const fetcher = vi.fn((url, init) => {
    if (!url.endsWith('/api/ready')) return Promise.resolve(Response.json({ok:true}));
    return new Promise((resolve, reject) => {
      if (url.startsWith(backup)) setTimeout(() => resolve(Response.json({ready:true})), 8_300);
      init.signal.addEventListener('abort', () => reject(init.signal.reason), {once:true});
    });
  });
  const {accountRequest} = await loadAccountClient(fetcher);
  const result = accountRequest('auth/sign-out', {}).catch(error => error.code);
  await vi.advanceTimersByTimeAsync(3_500 + 8_299);
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([primary+'/api/ready', backup+'/api/ready']);
  await vi.advanceTimersByTimeAsync(1);
  expect(await result).toEqual({ok:true});
  expect(fetcher.mock.calls.map(([url]) => url).slice(2)).toEqual([backup+'/api/auth/sign-out']);
});

it('sends nothing private when neither account entry is ready', async () => {
  vi.stubEnv('VITE_ACCOUNT_DIRECT_ORIGIN', primary);
  const fetcher = vi.fn(async () => new Response(null, {status:503}));
  const {accountRequest} = await loadAccountClient(fetcher);
  await expect(accountRequest('auth/sign-out', {})).rejects.toMatchObject({code:'ACCOUNT_API_UNAVAILABLE'});
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([primary+'/api/ready', backup+'/api/ready']);
});

it('moves cached media with the route and retries direct after the existing readiness TTL', async () => {
  vi.stubEnv('VITE_ACCOUNT_DIRECT_ORIGIN', primary);
  vi.useFakeTimers();
  let online = false;
  const fetcher = vi.fn(async url => Response.json({ready:online || url.startsWith(backup)}));
  const {accountAssetUrl} = await import('../../app/services/account-route');
  const {accountRequest} = await loadAccountClient(fetcher);
  const image = '/api/v1/profiles/alice/avatar/0123456789abcdef';
  await accountRequest('auth/get-session');
  for (const prefix of ['', primary, direct, backup]) expect(accountAssetUrl(prefix+image)).toBe(backup+image);
  const external = 'https://unrelated.example' + image;
  expect(accountAssetUrl(external)).toBe(external);
  online = true;
  await accountRequest('auth/get-session');
  expect(fetcher.mock.calls.at(-1)[0]).toBe(backup+'/api/auth/get-session');
  await vi.advanceTimersByTimeAsync(30_001);
  await accountRequest('auth/get-session');
  expect(accountAssetUrl(backup+image)).toBe(primary+image);
  expect(fetcher.mock.calls.slice(-2).map(([url]) => url)).toEqual([primary+'/api/ready',primary+'/api/auth/get-session']);
});

it.each(['auth/sign-in/email', 'v1/me/cloud-saves/th05', 'v1/feedback/posts'])('does not resend %s after a lost response', async path => {
  vi.stubEnv('VITE_ACCOUNT_DIRECT_ORIGIN', primary);
  let failed = false;
  const fetcher = vi.fn(async (url, init) => {
    if (init.method === 'POST') {failed = true; throw new TypeError('lost response');}
    return Response.json({ready:!failed || url.startsWith(backup)});
  });
  const {accountRequest} = await loadAccountClient(fetcher);
  await expect(accountRequest(path, {test:true})).rejects.toMatchObject({code:'ACCOUNT_REQUEST_FAILED'});
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([primary+'/api/ready', primary+'/api/'+path]);
  await accountRequest('auth/get-session');
  expect(fetcher.mock.calls.slice(2).map(([url]) => url)).toEqual([primary+'/api/ready',backup+'/api/ready',backup+'/api/auth/get-session']);
});

it.each(['https://test.touhouonline.com', 'https://self-host.example'])('never enters production on %s', async site => {
  vi.stubEnv('VITE_ACCOUNT_DIRECT_ORIGIN', primary);
  const fetcher = vi.fn(async () => Response.json({ready:false}));
  const {accountRequest} = await loadAccountClient(fetcher);
  vi.stubGlobal('location',{origin:site});
  await expect(accountRequest('auth/get-session')).rejects.toMatchObject({code:'ACCOUNT_API_UNAVAILABLE'});
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([site.includes('test.') ? 'https://direct-api.test.touhouonline.com/api/ready' : '/api/ready']);
});

it('stops an abandoned probe without probing another route', async () => {
  vi.stubEnv('VITE_ACCOUNT_DIRECT_ORIGIN', primary);
  const fetcher = vi.fn((_,init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason))));
  const {accountRequest} = await loadAccountClient(fetcher);
  const request = new AbortController();
  const result = accountRequest('auth/sign-out', {}, {signal: request.signal});
  request.abort();
  await expect(result).rejects.toMatchObject({name:'AbortError'});
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it.each(['th03','th075','th09'])('pins %s retries to one route even when a new request has switched back', async game => {
  vi.stubEnv('VITE_ACCOUNT_DIRECT_ORIGIN', primary);
  vi.useFakeTimers();
  let directReady = false;
  const attempts = [];
  const fetcher = vi.fn(async (url, init) => {
    if (url.endsWith('/api/ready')) return Response.json({ready:directReady || url.startsWith(backup)});
    if (init.method === 'POST') {
      attempts.push({url, init});
      if (attempts.length === 1) throw new TypeError('lost response');
      return Response.json({receipt:'accepted'});
    }
    return Response.json(null);
  });
  const {accountRequest} = await loadAccountClient(fetcher);
  const {uploadAccountReplay,uploadHostedTh09Replay} = await import('../../app/services/account-replay');
  const {createReplayUploads} = await import('../../../common/browser/competition-replay-upload.mjs');
  const bytes = Uint8Array.of(8,9,10);
  const grant = {game, token:'original', expiresAt:Date.now()+90_000, session:'room/1', start:0};
  const queue = createReplayUploads(game, {upload:uploadAccountReplay});
  if (game !== 'th09') queue.capture(grant.session, grant.start, bytes);
  const result = game === 'th09' ? uploadHostedTh09Replay(grant, bytes) : queue.request(grant);
  queue.close();
  structuredClone(bytes, {transfer:[bytes.buffer]});
  await vi.advanceTimersByTimeAsync(1);
  expect(attempts).toHaveLength(1);
  directReady = true;
  vi.setSystemTime(Date.now()+31_000);
  await accountRequest('auth/get-session');
  expect(fetcher.mock.calls.at(-1)[0]).toBe(primary+'/api/auth/get-session');
  await vi.advanceTimersByTimeAsync(250);
  await expect(result).resolves.toBe('accepted');
  expect(attempts).toHaveLength(2);
  for (const {url,init} of attempts) {
    expect(url).toBe(backup+'/api/v1/'+game+'/replays');
    expect(init).toMatchObject({redirect:'error', credentials:'omit', headers:{Authorization:'Bearer original'}});
    expect([...init.body]).toEqual([8,9,10]);
  }
});
