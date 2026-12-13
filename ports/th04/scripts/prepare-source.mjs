import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, relative, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outIdx = process.argv.indexOf('--out');
const out = outIdx >= 0 ? resolve(process.argv[outIdx + 1]) : resolve(root, 'build/staged');

function walk(dir) {
  if (!existsSync(dir)) return [];
  const res = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = resolve(dir, e.name);
    if (e.isDirectory()) res.push(...walk(p));
    else if (['.cpp', '.h', '.hpp', '.inc'].includes(extname(e.name))) res.push(p);
  }
  return res;
}

const files = ['Game', 'gameLib', 'third_party/imgui', 'portable', 'tests'].flatMap(d => walk(resolve(root, d)));
const spelling = new Map();
for (const p of files) {
  const rel = relative(root, p).replaceAll('\\', '/');
  spelling.set(rel.toLowerCase(), rel);
}

const sjisDecoder = new TextDecoder('shift_jis', { fatal: false });
const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

// Preserve exact CP932 bytes in string/char literals as octal escapes; convert non-UTF8 comments to UTF-8.
function transformSource(buf, isGameOrLib, filePath) {
  const n = buf.length;
  const outChunks = [];
  let i = 0;

  const pushSlice = (a, b) => { if (b > a) outChunks.push(buf.subarray(a, b)); };

  // First normalize #include paths and __EMSCRIPTEN__ guards on ASCII-safe line level after escaping literals/comments
  while (i < n) {
    const c = buf[i];
    if (c === 0x2F && i + 1 < n && buf[i + 1] === 0x2F) {
      // // line comment
      const start = i;
      while (i < n && buf[i] !== 0x0A) i++;
      const seg = buf.subarray(start, i);
      try {
        utf8Decoder.decode(seg);
        outChunks.push(seg);
      } catch {
        outChunks.push(Buffer.from(sjisDecoder.decode(seg), 'utf8'));
      }
      continue;
    }
    if (c === 0x2F && i + 1 < n && buf[i + 1] === 0x2A) {
      // /* block comment */
      const start = i;
      i += 2;
      while (i + 1 < n && !(buf[i] === 0x2A && buf[i + 1] === 0x2F)) i++;
      if (i + 1 < n) i += 2; else i = n;
      const seg = buf.subarray(start, i);
      try {
        utf8Decoder.decode(seg);
        outChunks.push(seg);
      } catch {
        outChunks.push(Buffer.from(sjisDecoder.decode(seg), 'utf8'));
      }
      continue;
    }
    if (c === 0x22 || c === 0x27) {
      // string or char literal (check if preceded by u8/L/u/U is fine: high bytes inside quotes escaped to octal)
      // Keep UTF-8 strings (e.g. u8"...") untouched if already valid UTF-8 and preceded by u8 or L
      const quote = c;
      const isUtf8OrWide = (i >= 2 && buf[i - 2] === 0x75 && buf[i - 1] === 0x38) || (i >= 1 && (buf[i - 1] === 0x4C || buf[i - 1] === 0x75 || buf[i - 1] === 0x55));
      const start = i++;
      while (i < n) {
        if (buf[i] === 0x5C && i + 1 < n) { i += 2; continue; }
        if (buf[i] === quote) { i++; break; }
        i++;
      }
      const seg = buf.subarray(start, i);
      if (isUtf8OrWide) {
        outChunks.push(seg);
      } else {
        let hasHigh = false;
        for (let k = 0; k < seg.length; k++) if (seg[k] >= 128) { hasHigh = true; break; }
        if (!hasHigh) {
          outChunks.push(seg);
        } else {
          let s = '';
          for (let k = 0; k < seg.length; k++) {
            const v = seg[k];
            s += v < 128 ? String.fromCharCode(v) : '\\' + v.toString(8).padStart(3, '0');
          }
          outChunks.push(Buffer.from(s, 'ascii'));
        }
      }
      continue;
    }
    const start = i++;
    while (i < n && buf[i] !== 0x2F && buf[i] !== 0x22 && buf[i] !== 0x27) i++;
    pushSlice(start, i);
  }

  let text = Buffer.concat(outChunks).toString('utf8');
  text = text.replace(/^(\s*#\s*include\s*")([^"\r\n]+)(")/gm, (m, p1, inc, p3) => {
    const norm = inc.replaceAll('\\', '/');
    const cand = resolve(dirname(filePath), norm);
    const key = relative(root, cand).replaceAll('\\', '/').toLowerCase();
    if (spelling.has(key)) {
      const fixed = relative(dirname(filePath), resolve(root, spelling.get(key))).replaceAll('\\', '/');
      return p1 + fixed + p3;
    }
    return p1 + norm + p3;
  });
  if (isGameOrLib) {
    text = text.replaceAll('#ifdef __EMSCRIPTEN__', '#if defined(__EMSCRIPTEN__) || defined(TH04_PORTABLE)');
    text = text.replaceAll('#ifndef __EMSCRIPTEN__', '#if !defined(__EMSCRIPTEN__) && !defined(TH04_PORTABLE)');
  }
  return Buffer.from(text, 'utf8');
}

for (const p of files) {
  const rel = relative(root, p).replaceAll('\\', '/');
  const isGameOrLib = rel.startsWith('Game/') || rel.startsWith('gameLib/');
  const target = resolve(out, rel);
  const transformed = transformSource(readFileSync(p), isGameOrLib, p);
  mkdirSync(dirname(target), { recursive: true });
  if (!existsSync(target) || Buffer.compare(readFileSync(target), transformed) !== 0) {
    writeFileSync(target, transformed);
  }
}
console.log('Staged', files.length, 'source files');
