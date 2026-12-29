import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {resolve} from 'node:path';

// Only for gameplay fixtures. Byte-for-byte comparisons still need the
// independent reference set, even when a game archive was provided.
export function stageInputs(c, {root, archive, memory, string}, consume) {
  if (!archive) {
    const directory = resolve(root, 'reference/assets');
    return consume(name => readFileSync(resolve(directory, name)), () => readdirSync(directory));
  }
  const bytes = readFileSync(archive);
  const handle = c.archive_create();
  const release = c.release || c.deallocate;
  const input = c.allocate(bytes.length);
  try {
    memory(c, input, bytes.length).set(bytes);
    assert.equal(c.archive_open(handle, input, bytes.length), 1, 'Invalid stage archive');
    const entries = new Map();
    for (let index = 0; index < c.archive_count(handle); ++index) {
      entries.set(string(c, c.archive_name(handle, index)), index);
    }
    return consume(name => {
      const index = entries.get(name);
      assert.notEqual(index, undefined, 'Missing stage input ' + name);
      const length = c.archive_field(handle, index, 1);
      const data = c.allocate(length);
      try {
        assert.equal(c.archive_read(handle, index, data, length), length, name);
        return Buffer.from(memory(c, data, length));
      } finally {
        release(data);
      }
    }, () => [...entries.keys()]);
  } finally {
    c.archive_delete(handle);
    release(input);
  }
}
