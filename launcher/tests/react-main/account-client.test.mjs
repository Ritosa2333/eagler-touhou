import {afterEach, expect, it, vi} from 'vitest';

afterEach(() => {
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
  const {accountAssetUrl} = await import('../../app/navigation/addresses.ts');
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
  const {accountOrigin} = await import('../../app/navigation/addresses.ts');
  for (const site of ['https://touhouonline.com', 'https://ritosa.cyou', 'https://cn-site.touhouonline.com:8443']) {
    vi.stubGlobal('location', {origin: site});
    expect(accountOrigin()).toBe('');
  }
});

it.each(directOrigins)('isolates test accounts and profile media from %s', async production => {
  vi.stubEnv('VITE_ACCOUNT_DIRECT_ORIGIN', production);
  const origin = 'https://direct-api.test.touhouonline.com';
  const fetcher = vi.fn(async () => Response.json({ready:true}));
  const {accountRequest} = await loadAccountClient(fetcher);
  vi.stubGlobal('location', {origin:'https://test.touhouonline.com'});
  const {accountAssetUrl} = await import('../../app/navigation/addresses');
  await accountRequest('auth/get-session');
  await accountRequest('auth/sign-out', {});
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
    origin+'/api/ready', origin+'/api/auth/get-session', origin+'/api/auth/sign-out'
  ]);
  expect(accountAssetUrl('/api/v1/profiles/alice/avatar/0123456789abcdef'))
    .toBe(origin+'/api/v1/profiles/alice/avatar/0123456789abcdef');
});

it.each(directOrigins)('never falls back to a proxy when %s is unavailable', async origin => {
  vi.stubEnv('VITE_ACCOUNT_DIRECT_ORIGIN', origin);
  const fetcher = vi.fn(async () => new Response(null, {status:503}));
  const {accountRequest} = await loadAccountClient(fetcher);
  await expect(accountRequest('auth/get-session')).rejects.toMatchObject({code:'ACCOUNT_API_UNAVAILABLE'});
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([origin+'/api/ready']);
});
