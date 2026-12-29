export const helpSources = {
  'zh-CN': {
    firstUse: '../docs/play/first-use.md',
    faq: '../docs/play/faq.md',
    multiplayer: '../docs/play/multiplayer.md',
    about: '../docs/play/about.html',
    terms: '../docs/play/terms.zh-CN.md',
    privacy: '../docs/play/privacy.md',
  },
  en: {
    terms: '../docs/play/terms.md',
    privacy: '../docs/play/privacy.en.md',
  },
  ja: {
    terms: '../docs/play/terms.ja.md',
    privacy: '../docs/play/privacy.ja.md',
  },
};

export const selfHostDocuments = ['SELF-HOSTING.md', 'SELF-HOSTING-REFERENCE.md', 'EXTERNAL_RESOURCE_MODE.md']
  .map(target => ({source: '../docs/dev/self-host/' + target, target}));

export const publisherInputs = [
  'launcher',
  'docs/TOUHOU_PROGRESS.md',
  ...Object.values(helpSources).flatMap(files => Object.values(files).map(source => source.replace(/^\.\.\//, ''))),
  ...selfHostDocuments.map(({source}) => source.replace(/^\.\.\//, '')),
];
