import {registerHooks} from 'node:module';

// Keep the packaged URL so relative imports and import.meta.url resolve as shipped.
export async function importProjection(url, source) {
  const hooks = registerHooks({
    resolve(name, context, next) {
      return name === url ? {url, shortCircuit: true} : next(name, context);
    },
    load(name, context, next) {
      return name === url ? {format: 'module', source, shortCircuit: true} : next(name, context);
    },
  });
  try {
    return await import(url);
  } finally {
    hooks.deregister();
  }
}
