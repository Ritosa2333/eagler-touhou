import {createRequire, registerHooks} from 'node:module';
import {after} from 'node:test';

const {parse} = createRequire(new URL('../../../launcher/package.json', import.meta.url))('acorn');
const site = new URL('../../../ports/th128/site/', import.meta.url);
const pages = new Map();
let initStart;
export const fixture = url => pages.get(url);

// Each document imports its actual entry, with its own browser and module cache key.
// Only direct dependencies of that entry can be substituted by the fixture.
const hooks = registerHooks({
  resolve(name, context, next) {
    const page = pages.get(context.parentURL);
    if (!page || !Object.hasOwn(page.modules, name)) return next(name, context);
    const url = new URL(name, context.parentURL);
    url.searchParams.set('document', context.parentURL);
    return {url: url.href, shortCircuit: true};
  },
  load(url, context, next) {
    if (!url.startsWith(site.href)) return next(url, context);
    const parent = new URL(url).searchParams.get('document');
    const page = pages.get(parent ?? url);
    if (!page) return next(url, context);
    const header = `import {fixture as getFixture} from ${JSON.stringify(import.meta.url)};
      const pageFixture = getFixture(${JSON.stringify(parent ?? url)});\n`;
    if (parent) {
      const name = './' + new URL(url).pathname.substring(site.pathname.length);
      const overrides = page.modules[name];
      const body = name === './play.mjs' ? 'await pageFixture.modules["./play.mjs"]()'
        : `export * from ${JSON.stringify(new URL(name, site).href)};
           export const {${Object.keys(overrides).join(',')}} = pageFixture.modules[${JSON.stringify(name)}];`;
      return {shortCircuit: true, format: 'module', source: header + body};
    }
    const result = next(url, context);
    let source = Buffer.from(result.source).toString('utf8');
    if (page.observe) {
      // Instrument the initializer's scope, never extract a function or reconstruct its body.
      if (initStart === undefined) {
        const program = parse(source, {ecmaVersion: 'latest', sourceType: 'module'});
        const init = program.body.find(n => n.type === 'FunctionDeclaration' && n.id.name === 'initialize');
        initStart = init.body.start + 1;
      }
      const at = initStart;
      const bind = Object.keys(page.replace).map(name => `${name}=pageFixture.replace.${name};`).join('\n');
      const inspect = `const originalRead = readJson;
      readJson = () => {
        readJson = originalRead;
        pageFixture.observe();
        return new Promise(() => {});
      };
      pageFixture.inspect = () => {
        ${bind}
        return {state, menu, ${page.expose.join(',')}};
      };`;
      source = source.substring(0, at) + inspect + source.substring(at);
    }
    return {...result, source: header + `const {${Object.keys(page.globals).join(',')}}=pageFixture.globals;\n` + source};
  },
});
after(() => {
  hooks.deregister();
  pages.clear();
});

export function loadPage(entry, page) {
  const url = new URL(entry, site);
  url.searchParams.set('page', String(pages.size));
  pages.set(url.href, page);
  return import(url.href);
}
