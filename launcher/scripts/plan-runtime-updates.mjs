import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

const [base, head, siteManifestFile, releaseManifestFile] = process.argv.slice(2);
if (![4, 6].includes(process.argv.length) || ![base, head].every(value => /^[a-f0-9]{40}$/.test(value ?? ""))) {
  throw new Error("Usage: node launcher/scripts/plan-runtime-updates.mjs BASE_COMMIT CANDIDATE_COMMIT [DEPLOYED_SITE_MANIFEST RELEASE_MANIFEST]");
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8", cwd: new URL("../../", import.meta.url) });
git("merge-base", "--is-ancestor", base, head);
const paths = git("diff", "--name-only", "--no-renames", "-z", base, head).split("\0").filter(Boolean);
const config = revision => JSON.parse(git("show", `${revision}:launcher/config/runtime-builds.json`));
const workspace = revision => JSON.parse(git("show", `${revision}:launcher/config/workspace.json`)).repositories;
const catalog = revision => import(`data:text/javascript;base64,${Buffer.from(
  git("show", `${revision}:common/contracts/product-catalog.mjs`),
).toString("base64")}`);

const [previousCatalog, nextCatalog] = await Promise.all([catalog(base), catalog(head)]);
const previousConfig = config(base), nextConfig = config(head);
const previousWorkspace = workspace(base), nextWorkspace = workspace(head);
const catalogPaths = new Set([
  "common/contracts/product-catalog.mjs",
  "common/contracts/product-catalog.d.mts",
]);
const sourcePath = path => !/(^|\/)(?:docs|tests)(\/|$)|\.(?:md|rst)$/i.test(path);
const shared = paths.filter(path => sourcePath(path) && (
  (path.startsWith("common/") && !catalogPaths.has(path)) ||
  /^(?:tools\/build\/|launcher\/(?:lib\/runtime-(?:release|source-plan)\.mjs|scripts\/(?:build-runtime|package-runtime-release)\.mjs))/.test(path)
));
const contractChanged = previousCatalog.HOST_PROTOCOL !== nextCatalog.HOST_PROTOCOL ||
  !isDeepStrictEqual(previousCatalog.PRODUCT_FEATURE_POLICY, nextCatalog.PRODUCT_FEATURE_POLICY);
const buildDefaultsChanged = !isDeepStrictEqual(previousConfig.defaults, nextConfig.defaults);
const languageBuilderChanged = paths.some(path => (
  path === "launcher/scripts/prepare-th06-language-pack.mjs" ||
  path === "launcher/scripts/subset-font.py" ||
  path === "launcher/integrations/thcrap.mjs" ||
  path === "launcher/lib/language-pack-preparation.mjs" ||
  /^launcher\/server\/(?:th[a-z0-9]*-)?(?:thcrap|thtk)-/.test(path)
));
const contentPackagingChanged = paths.some(path => [
  "launcher/host/lib/site-builder.mjs",
  "launcher/lib/content-definition.mjs",
  "launcher/scripts/package-server.mjs",
  "launcher/scripts/prepare-host-artwork.py",
].includes(path));
const removedGames = Object.keys(previousCatalog.PRODUCT_GAMES)
  .filter(game => !Object.hasOwn(nextCatalog.PRODUCT_GAMES, game));
const updates = [];
const publishedGames = siteManifestFile ? JSON.parse(readFileSync(siteManifestFile, "utf8")).games : {};
const releasedFiles = new Set(releaseManifestFile
  ? JSON.parse(readFileSync(releaseManifestFile, "utf8")).files.map(file => file.path)
  : []);
function isPublishedRuntime(entry) {
  return typeof entry === "string" && releasedFiles.has(entry.split("?")[0].replace(/^\.\//, ""));
}
function resourcePolicy(product) {
  if (!product) return null;
  const {testOnly, buildOptIn, ...policy} = product;
  return policy;
}

for (const [game, product] of Object.entries(nextCatalog.PRODUCT_GAMES)) {
  const previous = previousConfig.games[game], next = nextConfig.games[game];
  if (!next && !product.importOnly) throw new Error(`${game}: missing Runtime build definition`);
  const gameConfigChanged = !isDeepStrictEqual(previous, next);
  const previousProduct = previousCatalog.PRODUCT_GAMES[game];
  // Once both required variants are published, changing Launcher visibility
  // or the default build selection only requires a frontend refresh.
  const published = publishedGames[game];
  const variantsPublished = isPublishedRuntime(published?.runtime) &&
    (!product.multiplayerRuntime || isPublishedRuntime(published.multiplayerRuntime));
  const productChanged = variantsPublished
    ? !isDeepStrictEqual(resourcePolicy(previousProduct), resourcePolicy(product))
    : !isDeepStrictEqual(previousProduct, product);
  const ownerChanged = Object.values(next?.variants ?? {}).some(variant => {
    const owner = variant.workspaceRepository ?? next.workspaceRepository;
    const path = nextWorkspace[owner];
    if (!path) throw new Error(`${game}: Runtime owner ${owner} is missing from the workspace`);
    return path !== previousWorkspace[owner] || paths.some(file => file.startsWith(`${path}/`) && sourcePath(file));
  });
  const runtimeAssemblyChanged = paths.some(path => path === `launcher/scripts/prepare-${game}-runtime.mjs` ||
    path.startsWith(`launcher/scripts/assemble-${game}-`));
  const contentChanged = paths.some(path => path === `launcher/lib/${game}-content-layout.mjs` ||
    path.startsWith(`launcher/scripts/prepare-${game}-`) && path !== `launcher/scripts/prepare-${game}-runtime.mjs`);
  const rebuild = ownerChanged || gameConfigChanged || contractChanged || buildDefaultsChanged || shared.length > 0;
  const resources = contentChanged || productChanged || contentPackagingChanged ||
    (product.features?.languages === true && languageBuilderChanged);
  if (rebuild || resources || runtimeAssemblyChanged) {
    updates.push({
      game,
      rebuild,
      resources,
      testOnly: product.testOnly === true,
      newGame: !Object.hasOwn(previousCatalog.PRODUCT_GAMES, game),
      managedImport: product.importOnly === true,
    });
  }
}

console.log(JSON.stringify({ base, head, updates, removedGames }, null, 2));
