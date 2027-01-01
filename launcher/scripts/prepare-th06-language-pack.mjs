import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { basename, extname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { createThcrapClient, downloadThcrapPack, crc32 } from "../integrations/thcrap.mjs";
import { parseThcrapJson, ThcrapRuntimeCompiler } from "../server/thcrap-compiler.mjs";
import { ThtkRunner } from "../server/thtk-runner.mjs";
import { createStaticThcrapPack } from "../server/thcrap-static-pack.mjs";
import { languagePackPreparation } from "../lib/language-pack-preparation.mjs";
import {chineseStoryInputs,chineseStaticResources} from '../server/th075-chinese-static.mjs';
import { sharedRuntimeFontPath } from '../lib/contracts/runtime-fonts.mjs';
import { createFileIdentityReader } from '../lib/file-identity.mjs';
import {Th075BaseResources, readTh075FontLicense} from '../server/th075-thcrap-compiler.mjs';

const args = new Map();
for (let index = 2; index < process.argv.length; index++) {
  const key = process.argv[index];
  if (!key.startsWith("--")) throw new Error(`unexpected argument: ${key}`);
  const value = process.argv[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`missing value for ${key}`);
  args.set(key.slice(2), value); index++;
}

const required = name => {
  const value = args.get(name);
  if (!value) throw new Error(`missing --${name}=PATH`);
  return resolve(value);
};
const project = resolve(fileURLToPath(new URL("..", import.meta.url)));
const workspace = resolve(project, "..");
const game = String(args.get("game") || "").toLowerCase();
if (!game) throw new Error("missing --game=GAME");
if (languagePackPreparation(game)?.kind !== "thcrap-runtime-compiler") {
  throw new Error(`unsupported thcrap Runtime language adapter: ${game}`);
}
const language = args.get("language") || "lang_zh-hans";
if (args.has("runtime-version") && String(args.get("runtime-version")).toLowerCase() !== "auto") {
  process.stderr.write("note: --runtime-version is retained for CLI compatibility but language packs are Runtime-independent\n");
}
const repository = args.get("repository");
const output = resolve(args.get("output") || "prepared/thcrap-static");
const archives = (args.get("archives") || required("archive")).split(";").filter(Boolean).map(value => resolve(value));
const fontFile = args.get("font-file")
  ? resolve(args.get("font-file"))
  : resolve(workspace, "dependencies", "unifont-15.1.05", "unifont-15.1.05.otf");
const fontName = args.get("font-name") || "Unifont";
const fontPython = args.get("font-python") || "python";
const fontLicense = args.get("font-license");
const refresh = ["1", "true", "yes"].includes(String(args.get("refresh") || "").toLowerCase());
const storyRoot=args.get('th075-story-resources');
if(storyRoot&&(game!=='th075'||language!=='lang_zh-hans'))throw Error('--th075-story-resources requires TH075 Simplified Chinese');
const storySources=storyRoot?await chineseStoryInputs(resolve(storyRoot)):[];

async function localInputFingerprint() {
  const identify = createFileIdentityReader();
  const input = async path => ({name: basename(path), ...await identify(await realpath(path))});
  const files = [];
  for (const path of archives) files.push(await input(path));
  const font = await input(fontFile);
  if (game === "th075") font.sharedPath = sharedRuntimeFontPath(font.sha256);
  const builderFiles = [
    resolve(project, "scripts/prepare-th06-language-pack.mjs"),
    resolve(project, "scripts/subset-font.py"),
    resolve(project, "integrations/thcrap.mjs"),
    resolve(project, "server/thcrap-compiler.mjs"),
    resolve(project, "server/th12-thcrap-compiler.mjs"),
    resolve(project, "scripts/th12-language-textures.py"),
    ...(game === "th075" ? [resolve(project, "src/launcher/th075-retail.mjs")] : []),
    resolve(project, "server/th075-thcrap-compiler.mjs"),
    resolve(project, "server/th075-menu-text.mjs"),
    resolve(project, "server/th075-chinese-static.mjs"),
    ...(storySources.length ? [resolve(project, "scripts/th075-simplify-story.py")] : []),
    resolve(project, "scripts/th075-language-assets.py"),
    resolve(project, "server/thcrap-ascii-contract.mjs"),
    resolve(project, "server/thcrap-string-contract.mjs"),
    resolve(project, "server/thcrap-static-pack.mjs"),
    resolve(project, "server/thtk-runner.mjs"),
    resolve(project, "lib/content-definition.mjs"),
  ];
  const builders = [];
  for (const path of builderFiles) builders.push(await input(path));
  const payload = JSON.stringify({
    schema: "eagler-touhou/language-pack-cache-input/2",
    game,
    language,
    storyScripts:storySources.map(({path,sha256})=>({path,sha256})),
    repository: repository || null,
    fontName,
    archives: files,
    font,
    fontLicense: game === "th075" ? {
      explicit: !!fontLicense,
      sha256: createHash("sha256").update(await readTh075FontLicense(fontLicense)).digest("hex"),
    } : undefined,
    builders,
  });
  return createHash("sha256").update(payload).digest("hex");
}

async function tryReuseCache(fingerprint) {
  if (refresh) return null;
  let metadata;
  let catalog;
  try {
    metadata = JSON.parse(await readFile(resolve(output, `${language}.cache.json`), "utf8"));
    catalog = JSON.parse(await readFile(resolve(output, "catalog.json"), "utf8"));
  } catch {
    return null;
  }
  if (metadata?.schema !== "eagler-touhou/language-pack-cache/1" || metadata.fingerprint !== fingerprint ||
      catalog?.schema !== "eagler-touhou/thcrap-static-catalog/1" || catalog.game !== game || !Array.isArray(catalog.languages)) return null;
  const entry = catalog.languages.find(item => String(item?.id || "").toLowerCase() === language.toLowerCase());
  if (!entry?.pack?.url || !Number.isSafeInteger(entry.pack.bytes) || !/^[a-f0-9]{64}$/i.test(entry.pack.sha256 || "")) return null;
  const archivePath = resolve(output, entry.pack.url);
  let archiveBytes;
  try { archiveBytes = await readFile(archivePath); } catch { return null; }
  const digest = createHash("sha256").update(archiveBytes).digest("hex");
  if (archiveBytes.length !== entry.pack.bytes || digest !== String(entry.pack.sha256).toLowerCase()) return null;
  return { entry, archiveBytes };
}

const inputFingerprint = await localInputFingerprint();
const cached = await tryReuseCache(inputFingerprint);
if (cached) {
  console.log(JSON.stringify({
    output,
    language,
    cached: true,
    files: cached.entry.pack.files ?? null,
    bytes: cached.archiveBytes.length,
    sha256: cached.entry.pack.sha256,
    pack: cached.entry.pack.url,
  }));
  process.exit(0);
}

const thdat = game === "th075" ? null : required("thdat");
const thmsg = game === "th075" ? null : required("thmsg");
const client = createThcrapClient({ repository });
const runner = game === "th075" ? null : new ThtkRunner({ thdat, thmsg, temporaryRoot: args.get("temporary-root") || undefined });
const compiler = new ThcrapRuntimeCompiler({ runner, archives: { [game]: archives }, fontFile, fontPython, fontLicense });

const pack = await client.resolveLanguage(language, game);
// Cache downloaded source assets by expected CRC and URL; every cache hit is verified.
if(game==='th075')pack.assets=pack.assets.filter(a=>!a.mountPath.includes('/fonts/'));
const sourceCache=resolve(project,'.cache/thcrap-source-assets');await mkdir(sourceCache,{recursive:true});
const assetsByUrl=new Map(pack.assets.map(a=>[a.url,a]));
const sourceFetch=async(url,options)=>{
  const asset=assetsByUrl.get(String(url));if(!asset)return fetch(url,options);
  const name=resolve(sourceCache,asset.crc32.toString(16)+'-'+createHash('sha256').update(String(url)).digest('hex')+'.bin');
  try{const b=await readFile(name);if(crc32(b)===asset.crc32)return new Response(b);}catch{}
  const response=await fetch(url,options);if(!response.ok)return response;
  const bytes=new Uint8Array(await response.arrayBuffer());if(crc32(bytes)===asset.crc32)await writeFile(name,bytes);
  return new Response(bytes,{status:response.status});
};
const downloaded = await downloadThcrapPack(pack, {fetchImpl:sourceFetch,
  onProgress: ({ completed, total, path }) => process.stderr.write(`\r${completed}/${total} ${path}                    `)
});
let story;
if(storySources.length){
  story=await chineseStaticResources(storySources,new Th075BaseResources(archives),async tables=>{
    const temporary=await mkdtemp(join(tmpdir(),'th075-simplify-'));
    try{
      const input=join(temporary,'source.json'),output=join(temporary,'converted.json');
      await writeFile(input,JSON.stringify(tables));
      await promisify(execFile)(fontPython,[resolve(project,'scripts/th075-simplify-story.py'),input,output],{windowsHide:true});
      return JSON.parse(await readFile(output,'utf8'));
    }finally{await rm(temporary,{recursive:true,force:true});}
  });
  downloaded.resources.push(...story.resources);
}
const resources = await compiler.processPack(downloaded.resources,{language});
if(story){
  const options=resources.find(r=>r.targetPath==='/thcrap/th075/localization/options.json');
  const metadata=JSON.parse(options.bytes);metadata.storyDialogue=story.provenance;options.bytes=Buffer.from(JSON.stringify(metadata)+'\n');
  pack.assets.push(...storySources.map(({path,script,sha256})=>({path:'Chinese-Story/'+path+'/'+sha256,crc32:crc32(script)})));
}

function collectStrings(value, output) {
  if (typeof value === "string") {
    for (const character of value.normalize("NFC")) {
      const codepoint = character.codePointAt(0);
      if (codepoint >= 0x20 && !(codepoint >= 0x7f && codepoint <= 0x9f)) output.add(character);
    }
  } else if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, output);
  } else if (value && typeof value === "object") {
    for (const item of Object.values(value)) collectStrings(item, output);
  }
}

async function applyFontOverride(input) {
  if (!fontFile) return input;
  const characters = new Set(Array.from({ length: 95 }, (_, index) => String.fromCodePoint(0x20 + index)));
  const lateFont = game === "th16" || game === "th17";
  if (lateFont) characters.add("♪");
  for (const resource of downloaded.resources) {
    if (resource.kind !== "jdiff" && resource.kind !== "table") continue;
    if (lateFont) {
      const parsed = parseThcrapJson(resource);
      if (resource.path === "themes.js") {
        collectStrings(Object.entries(parsed).filter(([key]) => key.startsWith(game + "_")).map(([, value]) => value), characters);
      } else if (resource.sourceRole === "stringdefs") {
        collectStrings(Object.entries(parsed).filter(([key]) => key.startsWith("th10 Music Room spoiler ")).map(([, value]) => value), characters);
      } else {
        collectStrings(parsed, characters);
      }
    } else {
      try { collectStrings(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(resource.bytes)), characters); } catch {}
    }
  }
  const extension = extname(fontFile).toLowerCase();
  if (!new Set([".otf", ".ttf"]).has(extension)) throw new Error(`unsupported font format: ${fontFile}`);
  const outputName = `${basename(fontFile, extension).replace(/[^a-zA-Z0-9._-]+/g, "-")}-subset${extension}`;
  const targetPath = `/thcrap/${game}/fonts/${outputName}`;
  const temporary = await mkdtemp(join(tmpdir(), "eagler-thcrap-font-"));
  try {
    const characterFile = join(temporary, "characters.txt");
    const outputFile = join(temporary, outputName);
    await writeFile(characterFile, [...characters].sort().join(""), "utf8");
    const subset = await promisify(execFile)(fontPython, [
      resolve(project, "scripts/subset-font.py"), fontFile,
      `--text-file=${characterFile}`,
      `--output-file=${outputFile}`
    ], { maxBuffer: 8 * 1024 * 1024 });
    const filtered = input.filter(resource => !/^\/thcrap\/[^/]+\/fonts\//i.test(resource.targetPath || ""));
    let optionsFound = false;
    for (const resource of filtered) {
      if (resource.targetPath !== `/thcrap/${game}/localization/options.json`) continue;
      const options = JSON.parse(Buffer.from(resource.bytes).toString("utf8"));
      options.font = fontName;
      options.fontFile = outputName;
      resource.bytes = Buffer.from(`${JSON.stringify(options)}\n`);
      optionsFound = true;
    }
    if (!optionsFound) throw new Error(`${game}: localization options were not generated`);
    filtered.push({
      path: outputName,
      mountPath: targetPath,
      targetPath,
      bytes: await readFile(outputFile),
      extension,
      format: extension === ".otf" ? "font/otf" : "font/ttf"
    });
    const audit = JSON.parse(subset.stdout);
    process.stderr.write(`\nfont subset: ${audit.included}/${audit.requested} characters -> ${outputName}; fallback: ${audit.fallback.join(",") || "none"}\n`);
    return filtered;
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

const preparedResources = ['th075','th12'].includes(game) ? resources : await applyFontOverride(resources);
const result = createStaticThcrapPack({ pack, resources: preparedResources });
const preparedRuntimeVersion = result.manifest.runtimeVersion;
const packDirectory = resolve(output, "language");
await mkdir(packDirectory, { recursive: true });
await writeFile(resolve(packDirectory, result.fileName), result.archive);
await writeFile(resolve(packDirectory, `${language}.manifest.json`), `${JSON.stringify(result.manifest, null, 2)}\n`);
let catalog = { schema: "eagler-touhou/thcrap-static-catalog/1", game, runtimeVersion: preparedRuntimeVersion, languages: [] };
try { catalog = JSON.parse(await readFile(resolve(output, "catalog.json"), "utf8")); } catch {}
if (catalog.schema !== "eagler-touhou/thcrap-static-catalog/1" || catalog.game !== game ||
    (catalog.runtimeVersion && !["auto", "pending", "independent"].includes(String(catalog.runtimeVersion).toLowerCase()) &&
      !/^[a-f0-9]{16,64}$/i.test(catalog.runtimeVersion)) ||
    !Array.isArray(catalog.languages)) {
  throw new Error(`invalid existing ${game.toUpperCase()} language catalog: ${output}`);
}
catalog.runtimeVersion = preparedRuntimeVersion;
catalog.languages = catalog.languages.filter(item => item?.id !== result.catalog.id);
catalog.languages.push({ ...result.catalog, pack: { ...result.catalog.pack } });
catalog.languages.sort((a, b) => a.id.localeCompare(b.id));
await writeFile(resolve(output, "catalog.json"), `${JSON.stringify({
  schema: "eagler-touhou/thcrap-static-catalog/1",
  game,
  runtimeVersion: preparedRuntimeVersion,
  languages: catalog.languages
}, null, 2)}\n`);
await writeFile(resolve(output, `${language}.cache.json`), `${JSON.stringify({
  schema: "eagler-touhou/language-pack-cache/1",
  fingerprint: inputFingerprint,
  pack: result.catalog.pack.url,
  sha256: result.sha256,
  bytes: result.archive.length,
}, null, 2)}\n`);
process.stderr.write("\n");
console.log(JSON.stringify({ output, language, cached: false, files: result.manifest.files.length, bytes: result.archive.length, sha256: result.sha256, pack: result.catalog.pack.url }));
