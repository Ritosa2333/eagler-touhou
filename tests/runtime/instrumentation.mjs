import {execFileSync} from 'node:child_process';
import {mkdirSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';

// Only the diagnostic compiler sees these overlays. Each edit must still apply
// to a complete file read from the current checkout.
export function instrumentSources(workspace, {inputs, patches, headers, sources, flags}) {
  inputs = [import.meta.filename, ...inputs, ...patches, ...Object.values(headers)];
  function prepare(out, observe) {
    const stage = resolve(out, 'instrumented');
    mkdirSync(stage, {recursive: true});
    const roots = [];
    for (const patch of patches) {
      const bytes = observe(patch).toString().replaceAll('\r\n', '\n');
      for (const [, name] of bytes.matchAll(/^\+\+\+ b\/([\w./-]+)$/gm)) {
        if ((!name.startsWith('web/cpp/') && !name.startsWith('portable/')) || name.split('/').includes('..'))
          throw Error('Unexpected diagnostic path ' + name);
        const file = resolve(workspace, name);
        const copy = resolve(stage, name);
        mkdirSync(dirname(copy), {recursive: true});
        writeFileSync(copy, observe(file).toString().replaceAll('\r\n', '\n'));
        roots.push({type: 'file', name: file, 'external-contents': copy});
      }
      execFileSync('git', ['apply', '--no-index', '--whitespace=nowarn', '-'], {input: bytes, cwd: stage});
    }
    for (const [name, path] of Object.entries(headers)) {
      // -MD must name the real header. Only patched production files have an
      // original path that exists on disk and can be hashed for object reuse.
      roots.push({type: 'file', name: resolve(workspace, name), 'external-contents': path, 'use-external-name': true});
    }
    const map = resolve(stage, 'sources.json');
    writeFileSync(map, JSON.stringify({version: 0, 'use-external-names': false, roots}));
    return ['-ivfsoverlay', map];
  }
  return {inputs, sources, flags, prepare};
}
