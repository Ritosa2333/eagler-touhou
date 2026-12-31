import {readFileSync} from 'node:fs';

export function createTurnConfigReader(path, fallback, read = readFileSync, clock = Date.now) {
  let current = fallback.urls.length ? [fallback] : [];
  let nextRead = 0;
  return () => {
    const now = clock();
    if (!path || now < nextRead) return current;
    nextRead = now + 1000;
    try {
      const content = read(path, 'utf8');
      if (Buffer.byteLength(content, 'utf8') > 16384) return current;
      const value = JSON.parse(content);
      // Accept existing operator-generated single-node files during migration.
      if (!value || typeof value !== 'object' || !Array.isArray(value.backups ?? [])) return current;
      const nodes = 'nodes' in value ? value.nodes : [value, ...(value.backups ?? [])];
      if (!Array.isArray(nodes) || nodes.length > 4) return current;
      if (!nodes.every(node => Array.isArray(node?.urls) && node.urls.length && node.urls.length <= 8
          && node.urls.every(url => typeof url === 'string' && /^turns?:[^\s]+$/i.test(url))
          && typeof node.sharedSecret === 'string' && node.sharedSecret)) return current;
      // An explicit empty pool withdraws all TURN routes, including the fallback.
      current = nodes.map(({urls, sharedSecret}) => ({urls, sharedSecret}));
    } catch {
      // Retain the last valid configuration while an atomic publication is unavailable.
    }
    return current;
  };
}
