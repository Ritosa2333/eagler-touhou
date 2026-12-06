import {afterEach, expect, it, vi} from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function loadAccountClient(fetcher) {
  vi.stubEnv('VITE_ACCOUNTS_ENABLED', 'true');
  vi.stubGlobal('location', {origin: 'https://accounts.example.invalid'});
  vi.stubGlobal('fetch', fetcher);
  return import('../../app/services/account-client.ts');
}

it('uses the advertised hosted CAPTCHA app and submits its ticket with the mail request', async () => {
  const open = vi.fn(async () => 'hosted-mail-fixture');
  vi.stubGlobal('window', Object.assign(new EventTarget(), {CaptchaSDK: {open, close() {}, isCancelled: () => false}}));
  vi.stubGlobal('document', {
    createElement: () => ({dataset: {}, remove() {}}),
    head: {append(script) {
      expect(script.src).toBe('https://cv.naids.com/sdk/load.min.js');
      script.onload();
    }},
  });
  const email = 'new-player@example.test';
  const fetcher = vi.fn(async (path, options) => {
    if (path === '/api/ready') return Response.json({ready: true, captchaAppId: 'hosted-app-fixture'});
    expect(path).toBe('/api/account/register/start');
    expect(JSON.parse(options.body)).toEqual({email, captchaToken: 'hosted-mail-fixture'});
    return Response.json({saved: true});
  });
  const {accountRequest} = await loadAccountClient(fetcher);
  await expect(accountRequest('account/register/start', {email}, {emailCaptcha: true})).resolves.toEqual({saved: true});
  expect(open).toHaveBeenCalledWith({appId: 'hosted-app-fixture'});
});

it('leaves mail dispatch blocked when readiness has no hosted CAPTCHA application', async () => {
  const fetcher = vi.fn(async () => Response.json({ready: true, mailCaptcha: true}));
  const {accountRequest} = await loadAccountClient(fetcher);
  await expect(accountRequest('account/register/start', {}, {emailCaptcha: true})).rejects.toMatchObject({code: 'CAPTCHA_UNAVAILABLE'});
  expect(fetcher).toHaveBeenCalledTimes(1);
});
