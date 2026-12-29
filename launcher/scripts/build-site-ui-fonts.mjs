import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { APP_SHELL_FILES, resolveFrontendPackageSource } from "../lib/frontend-manifest.mjs";
import { helpSources } from "../lib/help-sources.mjs";
import { PUBLIC_SOURCE_ROOT } from "../lib/public-source.mjs";

const project = resolve(fileURLToPath(new URL("..", import.meta.url)));
const outputDirectory = resolve(PUBLIC_SOURCE_ROOT, "assets", "fonts");
const sources = [
  ...APP_SHELL_FILES.filter(path => !path.startsWith("vendor/") && /\.(?:html|css|js|mjs)$/.test(path)),
  helpSources["zh-CN"].firstUse,
  helpSources["zh-CN"].multiplayer,
  "product-catalog.mjs",
  "lib/development-content.mjs",
  "integrations/thcrap.mjs",
  "integrations/thprac.mjs"
].filter((path, index, all) => all.indexOf(path) === index);
const upstream = {
  yatra: "https://raw.githubusercontent.com/google/fonts/ec626514f79f831f1ab848a82114a0ce7e2d6372/ofl/yatraone/YatraOne-Regular.ttf",
  chillMedium: "https://cdn.jsdelivr.net/gh/Warren2060/ChillRoundGothic@53505f0818983d2fcdda00dc66e051ad13e81ffb/ttf/ChillRoundGothic_Medium.ttf",
  chillBold: "https://cdn.jsdelivr.net/gh/Warren2060/ChillRoundGothic@53505f0818983d2fcdda00dc66e051ad13e81ffb/ttf/ChillRoundGothic_Bold.ttf",
  chillHeavy: "https://cdn.jsdelivr.net/gh/Warren2060/ChillRoundGothic@53505f0818983d2fcdda00dc66e051ad13e81ffb/ttf/ChillRoundGothic_Heavy.ttf"
};
const licenses = {
  "OFL-YatraOne.txt": "https://raw.githubusercontent.com/google/fonts/ec626514f79f831f1ab848a82114a0ce7e2d6372/ofl/yatraone/OFL.txt",
  "OFL-ChillRoundGothic.txt": "https://raw.githubusercontent.com/Warren2060/ChillRoundGothic/53505f0818983d2fcdda00dc66e051ad13e81ffb/License.txt"
};
const obsoleteOutputs = [
  "chill-round-gothic-site-regular.woff2",
  "zen-maru-gothic-cjk-regular.woff2",
  "zen-maru-gothic-cjk-bold.woff2",
  "chill-round-gothic-sc-regular.woff2",
  "chill-round-gothic-sc-bold.woff2",
  "OFL-ZenMaruGothic.txt"
];

// Keep this list aligned with the content visible before the user opens a
// drawer or dialog. The remaining cmap stays available from deferred subsets.
const criticalUiText = `
EAGLER TOUHOU English 简体中文
网页上的东方原作 启动器 联机平台 更少动画
全部 原版 联机 红魔乡 妖妖梦 永夜抄 风神录 東方紅魔郷 妖々夢 風神録 Multiplayer
请选择游戏 正在加载 更新公告 关闭
The Embodiment of Scarlet Devil Perfect Cherry Blossom Imperishable Night Mountain of Faith
`;

const requested = new Set();
for (const source of sources) {
  const sourcePath = APP_SHELL_FILES.includes(source) ? resolveFrontendPackageSource(source) : resolve(project, source);
  for (const character of (await readFile(sourcePath, "utf8")).normalize("NFC")) {
    if (character.codePointAt(0) >= 0x20) requested.add(character);
  }
}
const ui = new Set([...Array.from({ length: 95 }, (_, index) => String.fromCodePoint(index + 0x20)), ...requested]);
const gameTitle = new Set("東方紅魔郷妖々夢");
const latin = new Set(Array.from({ length: 0x250 - 0x20 }, (_, index) => String.fromCodePoint(index + 0x20))
  .filter(character => character.codePointAt(0) < 0x7f || character.codePointAt(0) > 0x9f));

const temporary = await mkdtemp(join(tmpdir(), "eagler-ui-fonts-"));
async function download(url, output) {
  const args = ["--http1.1", "--connect-timeout", "10", "--max-time", "120", "--location", "--fail", "--silent", "--show-error", "--output", output, url];
  try {
    await promisify(execFile)("curl.exe", args);
  } catch {
    await promisify(execFile)("curl.exe", ["--noproxy", "*", ...args]);
  }
}
try {
  for (const outputName of obsoleteOutputs) await rm(resolve(outputDirectory, outputName), { force: true });
  const jobs = [
    ["yatra", "yatra-one-latin.woff2", latin],
    ["chillMedium", "chill-round-gothic-site-medium.woff2", ui],
    ["chillBold", "chill-round-gothic-site-bold.woff2", ui],
    ["chillHeavy", "chill-round-gothic-site-heavy.woff2", gameTitle]
  ];
  const audit = [];
  for (const [sourceName, outputName, characters] of jobs) {
    const font = join(temporary, `${sourceName}.ttf`);
    const text = join(temporary, `${sourceName}.txt`);
    const output = resolve(outputDirectory, outputName);
    await download(upstream[sourceName], font);
    await writeFile(text, [...characters].sort().join(""), "utf8");
    const result = await promisify(execFile)("python", [
      resolve(project, "scripts", "subset-font.py"), font,
      `--text-file=${text}`,
      `--output-file=${output}`,
      "--flavor=woff2"
    ], { maxBuffer: 8 * 1024 * 1024 });
    audit.push({ sourceName, outputName, bytes: (await stat(output)).size, ...JSON.parse(result.stdout) });
  }
  const criticalCharacters = new Set(Array.from(criticalUiText.normalize("NFC")));
  const criticalText = join(temporary, "critical-characters.txt");
  await writeFile(criticalText, [...criticalCharacters].sort().join(""), "utf8");
  const splitCss = resolve(PUBLIC_SOURCE_ROOT, "ui-fonts.css");
  const deferredSplitCss = resolve(PUBLIC_SOURCE_ROOT, "ui-fonts-deferred.css");
  const splitJobs = [
    ["chill-round-gothic-site-medium.woff2", 400, "chill-round-gothic-site-medium-critical.woff2", "chill-round-gothic-site-medium-deferred.woff2"],
    ["chill-round-gothic-site-bold.woff2", 700, "chill-round-gothic-site-bold-critical.woff2", "chill-round-gothic-site-bold-deferred.woff2"],
  ];
  const splitAudit = [];
  for (const [fullName, weight, criticalName, deferredName] of splitJobs) {
    const result = await promisify(execFile)("python", [
      resolve(project, "scripts", "split-site-ui-fonts.py"),
      `--font=${resolve(outputDirectory, fullName)}`,
      `--critical-text-file=${criticalText}`,
      `--critical-output=${resolve(outputDirectory, criticalName)}`,
      `--deferred-output=${resolve(outputDirectory, deferredName)}`,
      `--weight=${weight}`,
      `--css-output=${splitCss}`,
      `--deferred-css-output=${deferredSplitCss}`,
      ...(splitAudit.length ? ["--append-css"] : []),
    ], { maxBuffer: 8 * 1024 * 1024 });
    splitAudit.push(JSON.parse(result.stdout));
  }
  for (const [outputName, url] of Object.entries(licenses)) {
    const output = resolve(outputDirectory, outputName);
    const downloaded = join(temporary, outputName);
    try {
      await download(url, downloaded);
      await writeFile(output, await readFile(downloaded));
    } catch (error) {
      if ((await stat(output)).size <= 0) throw error;
    }
  }
  console.log(JSON.stringify({ upstream, licenses, audit, splitAudit }, null, 2));
} finally {
  await rm(temporary, { recursive: true, force: true });
}
