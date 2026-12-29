import {mkdir, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {loadChromium} from '../validation/chromium.mjs';
import {startServe} from '../serve.mjs';

export const env = (name, fallback) => process.env[name] ?? fallback;

export async function outputDirectory(name) {
  const i = process.argv.indexOf('--out');
  const out = resolve(i > 0 ? process.argv[i + 1] : env('TH13_OUT', join(tmpdir(), name + '-' + Date.now())));
  await mkdir(out, {recursive: true});
  return out;
}

const percentile = (sorted, p) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] : 0;
export const dist = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const mean = sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : 0;
  return {n: sorted.length, mean: +mean.toFixed(3), p50: +percentile(sorted, .5).toFixed(3),
          p95: +percentile(sorted, .95).toFixed(3), p99: +percentile(sorted, .99).toFixed(3),
          max: +(sorted.at(-1) ?? 0).toFixed(3)};
};

export async function launchBenchmarkBrowser() {
  const chromium = await loadChromium();
  return chromium.launch({
    executablePath: env('CHROME_PATH', '/usr/local/bin/google-chrome'),
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--ignore-gpu-blocklist',
           '--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader',
           '--autoplay-policy=no-user-gesture-required',
           '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
           '--disable-renderer-backgrounding', ...env('TH13_CHROME_FLAGS', '').split(' ').filter(Boolean)],
  });
}

export async function runProbe(name, params, summarize, cpu = 1) {
  const out = await outputDirectory('th13-' + name);
  const server = await startServe();
  const logs = [];
  let browser;
  try {
    browser = await launchBenchmarkBrowser();
    const context = await browser.newContext({viewport: {width: 800, height: 700}});
    const page = await context.newPage();
    page.on('pageerror', error => logs.push({kind: 'pageerror', text: String(error)}));
    page.on('console', message => {
      if (['error', 'warning'].includes(message.type())) logs.push({kind: message.type(), text: message.text().slice(0, 300)});
    });
    if (cpu > 1) {
      const session = await context.newCDPSession(page);
      await session.send('Emulation.setCPUThrottlingRate', {rate: cpu});
    }
    const query = new URLSearchParams(params);
    await page.goto(server.origin + '/bench/' + name + '.html?' + query);
    const deadline = Date.now() + 600_000;
    for (;;) {
      const state = await page.evaluate(() => ({done: window.__probe.done, failure: window.__probe.failure,
        samples: window.__probe.samples.length}));
      if (state.failure) throw new Error('client failed: ' + state.failure);
      if (state.done) break;
      if (Date.now() > deadline) throw new Error('probe timeout at ' + state.samples + ' samples');
      await new Promise(done => setTimeout(done, 1000));
    }
    const samples = await page.evaluate(() => window.__probe.samples);
    await writeFile(join(out, 'samples.json'), JSON.stringify(samples));
    if (!samples.length) throw new Error(name + ' captured no samples');
    const report = summarize(samples, logs);
    await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2));
    await page.screenshot({path: join(out, 'end.png')}).catch(() => {});
    console.log(JSON.stringify(report, null, 2));
    console.log('report:', join(out, 'report.json'));
  } finally {
    if (browser) await browser.close().catch(() => {});
    await server.close().catch(() => {});
  }
}
