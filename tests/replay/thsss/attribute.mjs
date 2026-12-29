export function attribute(result, expected, actual) {
  const category = result.firstDifference?.category;
  const fieldDiff = result.status === 'DIVERGED' ? firstFieldDiff(expected, actual, category) : null;
  let attributionHint = result.status === 'PASS' ? 'match' : result.status === 'DIVERGED' ? 'web' : 'capture';
  if (result.reason === 'category-digest' && category === 'rng') {
    const left = expected?.categories?.rng?.shape;
    const right = actual?.categories?.rng?.shape;
    if (left && right && left !== right) attributionHint = 'rng-runtime';
  }
  return {...result, attributionHint, fieldDiff};
}

function firstFieldDiff(expected, actual, category) {
  if (!expected || !actual) return null;
  const left = category ? expected.categories?.[category] : expected.categories || expected;
  const right = category ? actual.categories?.[category] : actual.categories || actual;
  return diff(left, right, category || '');
}

function diff(left, right, path) {
  if (Object.is(left, right)) return null;
  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) return {path: `${path}.length`, expected: left.length, actual: right.length};
    for (let i = 0; i < left.length; i++) {
      const found = diff(left[i], right[i], `${path}[${i}]`);
      if (found) return found;
    }
    return null;
  }
  if (left && right && typeof left === 'object' && typeof right === 'object') {
    for (const key of [...new Set([...Object.keys(left), ...Object.keys(right)])].sort()) {
      if (!Object.hasOwn(left, key) || !Object.hasOwn(right, key)) return {path: path ? `${path}.${key}` : key, expected: left[key], actual: right[key]};
      const found = diff(left[key], right[key], path ? `${path}.${key}` : key);
      if (found) return found;
    }
    return null;
  }
  return {path, expected: left, actual: right};
}
