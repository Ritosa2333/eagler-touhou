import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const host = name => readFileSync(new URL('../portable/sdl/' + name, import.meta.url), 'utf8');
const options = text => [...text.matchAll(/"(--[a-z-]+)"/g)].map(match => match[1]);

test('the data directory scan skips the value of every option that takes one', () => {
  const scan = host('Platform.cpp').match(/void locate_data[\s\S]*?\n}/)[0];
  const skipped = new Set(options(scan));
  for (const file of ['Application.cpp', 'DesktopReplay.cpp'])
    for (const statement of host(file).split(';'))
      if (/\+\+i|i\+1<argc/.test(statement))
        for (const option of options(statement))
          assert(skipped.has(option), file + ' reads a value for ' + option + ' that locate_data does not skip');
});
