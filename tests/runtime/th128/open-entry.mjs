import {loadPage} from './page-module.mjs';

export function openEntry({window, document, handlers, Store, provider, play,
    indexedDB = {open() {}}, reopen = async () => provider, install = async () => provider,
    discover = async () => null, download, mount = () => {}, modules = {}}) {
  window.document = document;
  const page = {
    globals: {window, document, location: window.location, globalThis: {indexedDB},
      addEventListener: (name, fn) => { handlers[name] = fn; }},
    modules: {
      './runtime/dat-package-install.mjs': {DatPackageArchiveStore: Store, reopenDatPackage: reopen, installDatPackage: install},
      './resource-fetch.mjs': {installResourceFetchProvider: mount},
      './runtime/online-resources.mjs': {readOnlineDeployment: discover, loadOnlineResources: download},
      './runtime/page-launch-context.mjs': {installPageLaunchContext: context => { page.context = context; }},
      './runtime/local-launch-panel.mjs': {mountLocalLaunchPanel: () => ({ready() {}, dispose() {}, settings: () => ({})})},
      './runtime/local-player-settings.mjs': {configureLocalPlayerLaunch() {}},
      './play.mjs': () => play(page.context),
      ...modules,
    },
  };
  return {ready: loadPage('import-entry.mjs', page), get context() { return page.context; }};
}
