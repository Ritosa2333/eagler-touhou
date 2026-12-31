import {SITE_BRAND_FACES,SITE_BRAND_DEFAULT} from './site-brand.mjs';
import {MULTIPLAYER_GUIDE_TOPICS, multiplayerGuidePath} from './multiplayer-guide.mjs';

// Published with the UI, but fetched only when the selected files need conversion or extraction.
export function isOnDemandFrontendAsset(path) {
  return /^assets\/(?:ogg|ffmpeg-core|unrar|7zz)-[A-Za-z0-9_-]+\.wasm$/.test(path);
}
/** Router addresses and their mount-local publication files have one inventory. */
export function uiReviewEnabled(environment = globalThis.process?.env ?? {}) {
  const review = environment.VITE_UI_REVIEW_ENABLED;
  if (review === 'false' || review === 'true') return review === 'true';
  const preview = environment.VITE_PREVIEW_FEATURES;
  return preview === 'true' || (preview !== 'false' && environment.NODE_ENV === 'development');
}

export const UI_REVIEW_DOCUMENT = Object.freeze({path: '/ui-review.html', file: 'ui-review.html', source: 'app/routes/ui-review.tsx'});
export const TH09_RATINGS_DOCUMENT = Object.freeze({path: '/ratings.html', file: 'ratings.html'});

/** @param {Record<string, {src?: string, isEntry?: boolean}>} manifest */
export function hasUiReviewEntry(manifest) {
  return Object.values(manifest).some(entry => entry?.isEntry && entry.src?.split('?')[0] === UI_REVIEW_DOCUMENT.source);
}

export const REACT_DOCUMENTS = Object.freeze([
  {path: '/', file: 'index.html'},
  {path: '/en.html', file: 'en.html'},
  {path: '/ja.html', file: 'ja.html'},
  {path: '/lobby.html', file: 'lobby.html'},
  TH09_RATINGS_DOCUMENT,
  {path: '/profile.html', file: 'profile.html'},
  {path: '/login.html', file: 'login.html'},
  {path: '/u/account-profile-template', file: 'profile-entry.html'},
  {path: '/terms.html', file: 'terms.html'},
  {path: '/privacy.html', file: 'privacy.html'},
  {path: '/faq.html', file: 'faq.html'},
  {path: '/about.html', file: 'about.html'},
  {path: '/guide.html', file: 'guide.html'},
  {path: '/multiplayer.html', file: 'multiplayer.html'},
  ...[multiplayerGuidePath(), ...MULTIPLAYER_GUIDE_TOPICS.map(multiplayerGuidePath)].map(path => ({
    path, file: `${path.slice(1)}/index.html`,
  })),
].map(document => Object.freeze(document)));
export const REACT_DOCUMENT_FILES = Object.freeze(REACT_DOCUMENTS.map(document => document.file));
export const REACT_PRERENDER_PATHS = Object.freeze(REACT_DOCUMENTS.filter(document => document.path !== '/').map(document => document.path));
// Repository-owned non-module frontend delivery manifest. Original-game-
// derived artwork is intentionally absent: host assembly supplies it later.
/** @type {Array<[string, boolean]>} */
const entries = [
  ...REACT_DOCUMENT_FILES.map(file => /** @type {[string, boolean]} */([file, true])),
  ['lobby.css', true],
  ['site.webmanifest', true],
  ['favicon.ico', true],
  ['assets/favicon.ico', true],
  ['assets/favicon.png', true],
  ['assets/site-brand.mjs', true],
  ['assets/brand/LICENSE.txt', false],
  ['assets/brand/portrait.png', false],
  ...SITE_BRAND_FACES.map(face=>/** @type {[string,boolean]} */([`assets/brand/${face}.svg`,face===SITE_BRAND_DEFAULT])),
  // Hosts can override crawler rules, so the packaged bytes need not match the response.
  ['robots.txt', false],
  ['sitemap.xml', false],
  ['styles.css', true],
  ['features.css', true],
  ['ui-fonts.css', false],
  ['ui-fonts-deferred.css', false],
  // Origin migration must always use the current network document. Caching it
  // in the App Shell could leave either side of a cutover on stale protocol
  // code even when the server correctly marks the page for revalidation.
  ['legacy-mount-retirement-sw.js', false],
  ['runtime-program-sw.js', false],
  // Bounded read-only compatibility for previously published game packs and
  // storage. These remain network-addressable until the retirement conditions
  // in compat/README.md are met, but they are not part of the App Shell.
  ['legacy/legacy-game-pack.mjs', false],
  ['legacy/legacy-import-storage.mjs', false],
  ['legacy/legacy-package-adapter.mjs', false],
  // Deliberately standalone ES5/CSS2-friendly help page: unsupported browsers
  // must be able to read it without loading the modern Launcher or its fonts.
  ['compatibility.html', true],
  ['compatibility.en.html', true],
  ['compatibility.ja.html', true],
  ['vendor/fflate.min.js', true],
  ['vendor/webaudio-tinysynth.min.js', true],
  ['vendor/browser-image-compression.min.js', false],
  ['vendor/browser-image-compression.LICENSE', false],
  ['vendor/react-easy-crop.LICENSE', false],
  ['vendor/normalize-wheel.LICENSE', false],
  ['vendor/uzip.LICENSE', false],
  ['vendor/fflate.LICENSE', false],
  ['vendor/country-flag-icons.LICENSE', false],
  ['vendor/webaudio-tinysynth.LICENSE', false],
  ['assets/touch-rotate-landscape.webp', true],
  ['assets/launcher-background.webp', true],
  ['assets/launcher-wordmark-dark.png', false],
  ['assets/launcher-wordmark-light.png', false],
  ['assets/launcher-wordmark.svg', false],
  ['assets/launcher-loading.svg', true],
  ['assets/room-caret-left.svg', true],
  ['assets/room-caret-right.svg', true],
  ['assets/room-copy.svg', true],
  ['assets/room-gear-six.svg', true],
  ['assets/room-sliders-horizontal.svg', true],
  ['assets/room-chart-bar.svg', true],
  ['assets/room-users.svg', true],
  ['assets/room-user.svg', true],
  ['assets/player-pause.svg', true],
  ['assets/player-play.svg', true],
  ['assets/player-live.svg', true],
  ['assets/player-chat.svg', true],
  ['assets/replay-arrow-left.svg', true],
  ['assets/replay-arrow-counter-clockwise.svg', true],
  ['assets/replay-file-text.svg', true],
  ['assets/replay-folder.svg', true],
  ['assets/replay-upload-simple.svg', true],
  ['assets/replay-dots-three.svg', true],
  ['assets/LICENSE-Phosphor.txt', false],
  ['assets/phosphor-ui-icons.json', false],
  ['assets/room-icons-LICENSE.txt', false],
  ['assets/donation.webp', false],
  ['assets/quick-chat/1.wav', true],
  ['assets/quick-chat/request-life.wav', true],
  ['assets/quick-chat/request-power.wav', true],
  ['assets/quick-chat/share-resources.wav', true],
  ['assets/quick-chat/follow-me.wav', true],
  ['assets/quick-chat/spread-out.wav', true],
  ['assets/quick-chat/stop-fire.wav', true],
  ['assets/quick-chat/bomb-me.wav', true],
  ['assets/quick-chat/bomb-you.wav', true],
  ['assets/quick-chat/leaving.wav', true],
  ['assets/quick-chat/last-game.wav', true],
  ['assets/quick-chat/last.wav', true],
  ['assets/quick-chat/thanks.wav', true],
  ['assets/quick-chat/xxzj.wav', true],
  ['assets/quick-chat/wait.wav', true],
  ['assets/quick-chat/sorry.wav', true],
  ['assets/quick-chat/continue.wav', true],
  ['assets/quick-chat/lagging.wav', true],
  ['assets/quick-chat/no-worries.wav', true],
  ['assets/quick-chat/laugh.wav', true],
  ['assets/quick-chat/retry.wav', true],
  ['assets/quick-chat/no-no.wav', true],
  ['assets/quick-chat/yes-yes.wav', true],
  ['assets/quick-chat/ah.wav', true],
  ['assets/quick-chat/move-right.wav', true],
  ['assets/quick-chat/move-left.wav', true],
  ['assets/quick-chat/busy.wav', true],
  ['assets/quick-chat/you-first.wav', true],
  ['assets/quick-chat/nice.wav', true],
  ['assets/quick-chat/amazing.wav', true],
  ['assets/quick-chat/great-opportunity.wav', true],
  ['assets/quick-chat/feels-good.wav', true],
  ['assets/fonts/touhou98.woff2', true],
  ['assets/fonts/unifont-site.woff2', true],
  ['assets/fonts/yatra-one-latin.woff2', true],
  ['assets/fonts/chill-round-gothic-site-medium.woff2', false],
  ['assets/fonts/chill-round-gothic-site-bold.woff2', false],
  ['assets/fonts/chill-round-gothic-site-medium-critical.woff2', true],
  ['assets/fonts/chill-round-gothic-site-medium-deferred.woff2', false],
  ['assets/fonts/chill-round-gothic-site-bold-critical.woff2', true],
  ['assets/fonts/chill-round-gothic-site-bold-deferred.woff2', false],
  ['assets/fonts/chill-round-gothic-site-heavy.woff2', true],
  ['assets/fonts/OFL-Unifont.txt', false],
  ['assets/fonts/OFL-YatraOne.txt', false],
  ['assets/fonts/OFL-ChillRoundGothic.txt', false],
  ['assets/fonts/OFL-NotoSansSC.txt', false],
  ['assets/fonts/OFL-NotoSansJP.txt', false],
  ['assets/fonts/OFL-IBMPlexMono.txt', false],
  ['content/FIRST_USE_NOTICE.html', true],
  ['content/MULTIPLAYER.html', true],
  ['README.md', false],
  ['ASSETS.md', false],
  ['THIRD_PARTY.md', false],
];
export const STATIC_FRONTEND_PACKAGE_FILES = Object.freeze(entries.map(([path]) => path));
export const STATIC_APP_SHELL_FILES = Object.freeze(
  entries.filter(([, appShell]) => appShell).map(([path]) => path),
);

// Host-generated site branding is global publication state, not a per-game
// capability. Keep it separate from PRODUCT_GAMES so adding/selecting a title
// cannot accidentally drop a shell-level asset.
export const HOST_SITE_ARTWORK_FILES = Object.freeze([
  'favicon.ico',
  'pwa/icon-192.png',
  'pwa/icon-512.png',
  'pwa/icon-maskable-512.png',
  'pwa/apple-touch-icon.png',
]);

/** Host branding is assembled after the frontend's Vite graph is built. */
export function isHostSiteArtworkLink(rel, path) {
  return rel === 'apple-touch-icon' && path.startsWith('assets/') && HOST_SITE_ARTWORK_FILES.includes(path.slice('assets/'.length));
}
