import {TH143_DATA_LAYOUT, TH143_MUSIC_FILES} from "./th143-content-layout.mjs";
import {TH05_DATA_LAYOUT,TH05_MUSIC_FILES} from "./th05-content-layout.mjs";
import {TH17_MUSIC_FILES} from "./th17-content-layout.mjs";
import { TH12_DATA_LAYOUT, TH12_MUSIC_FILES } from "./th12-content-layout.mjs";
import { TH13_DATA_LAYOUT, TH13_MUSIC_FILES } from "./th13-content-layout.mjs";
import { TH14_DATA_LAYOUT, TH14_MUSIC_FILES } from "./th14-content-layout.mjs";
import { PRODUCT_GAMES } from "./contracts/product-catalog.mjs";
import {RESOURCE_LAYOUT} from './contracts/th075-content.mjs';
import { TH15_MUSIC_FILES } from "./th15-content-layout.mjs";
import { TH11_MUSIC_FILES } from "./th11-content-layout.mjs";
import { TH20_MUSIC_FILES } from "./th20-content-layout.mjs";
import { TH16_DATA_LAYOUT, TH16_MUSIC_FILES } from "./th16-content-layout.mjs";

const numbered = (prefix, values, extension) => Object.freeze(values.map(value => `${prefix}_${value}.${extension}`));
const TH06_ARCHIVES = Object.freeze([
  "紅魔郷CM.DAT", "紅魔郷ED.DAT", "紅魔郷IN.DAT",
  "紅魔郷MD.DAT", "紅魔郷ST.DAT", "紅魔郷TL.DAT",
]);
const TH05_PREPARED_CONTENT = Object.freeze({directory: "assets-eagler", markerFiles: Object.freeze([
  "th05.data", ...TH05_MUSIC_FILES.map(file => `music/${file}`), "artwork/th05-card.webp",
])});
export const PC98_DATA_LAYOUT = "sha256-967f66a7de83b3e5580afa2bc0db41aac8b8c41ec90eb4b6767286570d76a579";
function pc98PreparedContent(game, tracks, script, layout = PC98_DATA_LAYOUT) {
  const files = Object.freeze([`${game}.data`]);
  const preparedContent = Object.freeze({directory: "content", markerFiles: files, ...(script ? {script} : {})});
  return Object.freeze({
    original: Object.freeze({files, preparedAlternative: preparedContent}),
    dataLayout: layout,
    music: Object.freeze({ogg: Object.freeze({
      mount: PRODUCT_GAMES[game].package.musicMounts.ogg,
      files: Object.freeze(Array.from({length: tracks}, (_, index) => `${String(index + 1).padStart(2, "0")}.ogg`)),
    })}),
    hostPreparation: Object.freeze({
      preparedContent,
      artwork: Object.freeze({kind: "prepared-artwork"}),
      ogg: Object.freeze({kind: "prepared-content"}),
      dataAssets: Object.freeze({kind: "prepared-content"}),
    }),
  });
}

// Product content shape only. This file declares names and Runtime mounts, but
// never points at a workstation build, asset directory, or generated identity.
const THSSS_MUSIC_FILES = Object.freeze([
  "Boss01.ogg", "Boss02.ogg", "Boss03.ogg", "Boss04.ogg", "Boss05.ogg", "Boss06.ogg", "Boss06FSC.ogg", "BossEx.ogg",
  "ED.ogg", "OP.ogg", "Staff.ogg",
  "Stage01.ogg", "Stage02.ogg", "Stage03.ogg", "Stage04.ogg", "Stage05.ogg", "Stage06.ogg", "StageEx.ogg",
]);

export const PRODUCT_CONTENT = Object.freeze({
  th01: pc98PreparedContent("th01", 14, "scripts/prepare-th01-content.mjs", "sha256-3b51bdd9400868145f321cd9e62eedf2846d5a164e023f61c987a4cfa4ea169e"),
  th02: pc98PreparedContent("th02", 15, "scripts/prepare-th02-content.mjs", PRODUCT_GAMES.th02.dataLayout),
  th03: pc98PreparedContent("th03", 21, "scripts/prepare-th03-content.mjs", PRODUCT_GAMES.th03.dataLayout),
  th04: pc98PreparedContent("th04", 22, "scripts/prepare-th04-content.mjs", PRODUCT_GAMES.th04.dataLayout),
  th05: Object.freeze({
    original: Object.freeze({files: Object.freeze(["kaiki1.dat", "kaiki2.dat", "zun.com"]), preparedAlternative: TH05_PREPARED_CONTENT}),
    dataLayout: TH05_DATA_LAYOUT,
    music: Object.freeze({ogg: Object.freeze({mount: "/music", files: TH05_MUSIC_FILES})}),
    hostPreparation: Object.freeze({
      preparedContent: TH05_PREPARED_CONTENT,
      artwork: Object.freeze({kind: "prepared-content", directory: "artwork"}),
      ogg: Object.freeze({kind: "prepared-content"}), dataAssets: Object.freeze({kind: "prepared-content"}),
      languagePack: Object.freeze({kind: "retail-overlay-compiler", script: "scripts/prepare-th05-language-pack.mjs", optional: true, languages: Object.freeze(["lang_zh-hans"])}),
    }),
  }),
  hsob: Object.freeze({
    dataLayout: "sha256-7d7565829e7dc106754f8ca835a8d66b1fcc0ca73aa5c450489cb85a5a0e411b",
    importIdentity: Object.freeze({
      bytes: 183141684,
      sha256: "ff1dd9585f2e1baf68abac46484e2c182517ef39cd33416f58edb0eb5c5661e5",
    }),
  }),
  thsss: Object.freeze({
    original: Object.freeze({
      files: Object.freeze(["thsss.dat"]),
      preparedAlternative: Object.freeze({
        directory: "assets",
        markerFiles: Object.freeze([
          "thsss.dat",
          ...THSSS_MUSIC_FILES.map(file => `BGM/${file}`),
          "artwork/thsss-card.webp",
        ]),
      }),
    }),
    // sha256(JSON.stringify({files:[{filename:"/thsss.dat"}]}))
    dataLayout: "sha256-0052fd14e9ebd7db72759bedf361d27120807ee5bb28a2774dfb613d52ab997f",
    music: Object.freeze({
      ogg: Object.freeze({
        mount: PRODUCT_GAMES.thsss.package.musicMounts.ogg,
        files: THSSS_MUSIC_FILES,
      }),
    }),
    hostPreparation: Object.freeze({
      artwork: Object.freeze({ kind: "prepared-content", directory: "artwork", bundledSource: "app/components/launcher/book-covers/thsss.webp" }),
      preparedContent: Object.freeze({
        directory: "assets",
        markerFiles: Object.freeze([
          "thsss.dat",
          ...THSSS_MUSIC_FILES.map(file => `BGM/${file}`),
          "artwork/thsss-card.webp",
        ]),
      }),
      ogg: Object.freeze({ kind: "prepared-content" }),
      dataAssets: Object.freeze({ kind: "original-file", source: "thsss.dat" }),
    }),
  }),
  th06: Object.freeze({
    dataLayout: "sha256-a41ff2a6d754c35a7c4e84dcbf6e7817965d1c27909633ff60d5acf9b731422c",
    original: Object.freeze({
      files: TH06_ARCHIVES,
      aliases: Object.freeze({
        'th06_cm.dat':'紅魔郷CM.DAT','th06_ed.dat':'紅魔郷ED.DAT','th06_in.dat':'紅魔郷IN.DAT',
        'th06_md.dat':'紅魔郷MD.DAT','th06_st.dat':'紅魔郷ST.DAT','th06_tl.dat':'紅魔郷TL.DAT',
      }),
      optionalFiles: Object.freeze(['hitbox.png']),
      oggSourceFiles: Object.freeze(Array.from({ length: 17 }, (_, index) => `bgm/th06_${String(index + 1).padStart(2, "0")}.wav`)),
    }),
    music: Object.freeze({
      wav: Object.freeze({ mount: PRODUCT_GAMES.th06.package.musicMounts.wav, files: numbered("th06", Array.from({ length: 17 }, (_, index) => String(index + 1).padStart(2, "0")), "wav") }),
      ogg: Object.freeze({ mount: PRODUCT_GAMES.th06.package.musicMounts.ogg, files: numbered("th06", Array.from({ length: 17 }, (_, index) => String(index + 1).padStart(2, "0")), "ogg") }),
    }),
    hostPreparation: Object.freeze({
      artwork: Object.freeze({
        kind: "pbg3-title-plus-pe-icon",
        card: Object.freeze({ archive: "紅魔郷TL.DAT", entry: "title00.jpg" }),
        icon: Object.freeze({ executableCandidates: Object.freeze(["th06.exe", "東方紅魔郷.exe", "紅魔郷.exe"]) }),
      }),
      languagePack: Object.freeze({
        kind: "thcrap-runtime-compiler",
        inputMode: "archives",
        developmentEnv: "EAGLER_TH06_ARCHIVES",
        developmentFiles: Object.freeze(["紅魔郷ST.DAT", "紅魔郷ED.DAT"]),
      }),
      ogg: Object.freeze({ kind: "verified-converter", outputDirectory: "bgm" }),
      dataAssets: Object.freeze({
        kind: "original-files-with-focus-hitbox",
        focusHitbox: Object.freeze({
          sourceGame: "th07",
          extractor: "extract-th07-texture",
          archive: "th07.dat",
          anm: "etama.anm",
          texture: "data/etama/etama2.png",
          output: "hitbox.png",
        }),
      }),
    }),
  }),
  th07: Object.freeze({
    dataLayout: "sha256-b992dd44533afdc12838dd889f865caa68808ed355d086b78363555275257dd8",
    original: Object.freeze({
      files: Object.freeze(["th07.dat"]),
      oggSourceFiles: Object.freeze(["thbgm.dat"]),
    }),
    music: Object.freeze({
      wav: Object.freeze({ mount: PRODUCT_GAMES.th07.package.musicMounts.wav, files: Object.freeze(["thbgm.dat"]) }),
      ogg: Object.freeze({ mount: PRODUCT_GAMES.th07.package.musicMounts.ogg, files: numbered("th07", ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13", "13b", "14", "15", "16", "17", "18", "19"], "ogg") }),
    }),
    hostPreparation: Object.freeze({
      dataAssets: Object.freeze({kind: "original-file", source: "th07.dat"}),
      artwork: Object.freeze({
        kind: "pbg4-title",
        card: Object.freeze({ archive: "th07.dat", entry: "title00.jpg" }),
      }),
      languagePack: Object.freeze({
        kind: "thcrap-runtime-compiler",
        inputMode: "archive",
        archive: "th07.dat",
        developmentEnv: "EAGLER_TH07_ARCHIVES",
        developmentFiles: Object.freeze(["th07.dat"]),
      }),
      ogg: Object.freeze({ kind: "verified-converter", outputDirectory: "bgm-ogg" }),
    }),
  }),
  th075: Object.freeze({
    original: Object.freeze({files:Object.freeze(["th075.dat","th075b.dat"]),oggSourceFiles:Object.freeze(["th075bgm.dat"]),
      preparedAlternative:Object.freeze({directory:"assets-ogg",markerFiles:Object.freeze(["th075.resources.json","music/00a.ogg"]),legacyMarkerFiles:Object.freeze([Object.freeze(["th075.data","music/00a.ogg"])])})}),
    dataLayout:RESOURCE_LAYOUT,
    music:Object.freeze({ogg:Object.freeze({mount:PRODUCT_GAMES.th075.package.musicMounts.ogg,files:Object.freeze(["00a.ogg", "00b.ogg", "00c.ogg", "01a.ogg", "01b.ogg", "02a.ogg", "02b.ogg", "03a.ogg", "03b.ogg", "04a.ogg", "04b.ogg", "05a.ogg", "05b.ogg", "06a.ogg", "07a.ogg", "08a.ogg", "09a.ogg", "51.ogg", "52.ogg", "53.ogg", "54.ogg", "56.ogg", "57.ogg", "58.ogg", "59.ogg", "60.ogg", "61.ogg", "62.ogg", "63.ogg", "65.ogg", "67.ogg", "68.ogg", "sys00_op.ogg", "sys99_ed.ogg"])})}),
    hostPreparation:Object.freeze({artwork:Object.freeze({kind:"prepared-artwork"}),
      languagePack:Object.freeze({kind:"thcrap-runtime-compiler",inputMode:"archives",developmentEnv:"EAGLER_TH075_ARCHIVES",developmentFiles:Object.freeze(["th075.dat","th075b.dat"])}),
      preparedContent:Object.freeze({directory:"assets-ogg",markerFiles:Object.freeze(["th075.resources.json","music/00a.ogg"]),script:"scripts/prepare-th075-content.mjs"}),
      ogg:Object.freeze({kind:"prepared-content"}),dataAssets:Object.freeze({kind:"prepared-content"})}),
  }),
  th08: Object.freeze({
    original: Object.freeze({
      files: Object.freeze(["th08.dat"]),
      oggSourceFiles: Object.freeze(["thbgm.dat"]),
    }),
    dataLayout: "sha256-8df4f18fe2e70e5b505906276dfb7b0f8aee5854eb931fbca5c1b9dbf065d566",
    music: Object.freeze({
      ogg: Object.freeze({ mount: PRODUCT_GAMES.th08.package.musicMounts.ogg, files: numbered("th08", ["01", "00", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13", "14", "13b", "15", "16", "17", "18", "19", "20"], "ogg") }),
    }),
    hostPreparation: Object.freeze({
      artwork: Object.freeze({
        kind: "pbgz-title",
        card: Object.freeze({ archive: "th08.dat", entry: "title/title00.png" }),
      }),
      languagePack: Object.freeze({
        kind: "thcrap-runtime-compiler",
        inputMode: "archive",
        archive: "th08.dat",
        developmentEnv: "EAGLER_TH08_ARCHIVES",
        developmentFiles: Object.freeze(["th08.dat"]),
      }),
      ogg: Object.freeze({ kind: "verified-converter", outputDirectory: "bgm-ogg" }),
      dataAssets: Object.freeze({ kind: "original-file", source: "th08.dat" }),
    }),
  }),
  th09: Object.freeze({
    original: Object.freeze({
      files: Object.freeze(["th09.dat"]),
      oggSourceFiles: Object.freeze(["thbgm.dat"]),
      preparedAlternative: Object.freeze({
        directory: "assets-ogg",
        markerFiles: Object.freeze(["th09.data", "music/th09_00.ogg"]),
      }),
    }),
    // Identity of the Runtime mount contract, not of a particular retail copy.
    dataLayout: "sha256-cfa37d5389bd27973dcbc55f86a90c55185f3428bcde6b9fd9501d758cb334fe",
    music: Object.freeze({
      ogg: Object.freeze({ mount: PRODUCT_GAMES.th09.package.musicMounts.ogg, files: Object.freeze([
        "th09_00.ogg", "th09_00b.ogg", "th09_00c.ogg", "th09_01.ogg", "th09_02.ogg",
        "th09_05.ogg", "th09_07.ogg", "th07_09.ogg", "th07_10_b.ogg", "th09_08_2.ogg",
        "th09_09.ogg", "th08_12.ogg", "th09_10.ogg", "th09_11.ogg", "th09_12.ogg",
        "th09_13.ogg", "th09_14.ogg", "th09_15.ogg", "th09_17.ogg",
      ]) }),
    }),
    hostPreparation: Object.freeze({
      artwork: Object.freeze({
        kind: "pbgz-title",
        card: Object.freeze({ archive: "th09.dat", entry: "title00.png" }),
      }),
      languagePack: Object.freeze({
        kind: "thcrap-runtime-compiler",
        inputMode: "archive",
        archive: "th09.dat",
        developmentEnv: "EAGLER_TH09_ARCHIVES",
        developmentFiles: Object.freeze(["th09.dat"]),
      }),
      ogg: Object.freeze({ kind: "prepared-content" }),
      preparedContent: Object.freeze({
        directory: "assets-ogg",
        markerFiles: Object.freeze(["th09.data", "music/th09_00.ogg"]),
        script: "scripts/prepare-th09-content.mjs",
      }),
      dataAssets: Object.freeze({ kind: "prepared-content" }),
    }),
  }),
  th10: Object.freeze({
    original: Object.freeze({
      files: Object.freeze(["th10.dat"]),
      oggSourceFiles: Object.freeze(["thbgm.dat"]),
      preparedAlternative: Object.freeze({
        directory: "assets-ogg",
        markerFiles: Object.freeze(["th10.data", "bgm-ogg/th10_00.ogg"]),
      }),
    }),
    dataLayout: "sha256-6b25b2ce0bf32d56880d32b4a0d26541eae670ee31e4de7126fcfd4d95f446a7",
    music: Object.freeze({
      ogg: Object.freeze({
        mount: PRODUCT_GAMES.th10.package.musicMounts.ogg,
        // thbgm.dat's retail order starts with title (02), then stage 1 (00).
        // Keep that order in the package so the Runtime's first available
        // tracks are audible while retaining the original th10_XX names.
        files: numbered("th10", ["02", "00", "01", ...Array.from({ length: 10 }, (_, index) => String(index + 3).padStart(2, "0")), "15", "16", "13", "14", "17"], "ogg"),
      }),
    }),
    hostPreparation: Object.freeze({
      artwork: Object.freeze({
        kind: "thtk-anm-title",
        card: Object.freeze({ archive: "th10.dat", anm: "title.anm", textures: Object.freeze(["title/title00a.png", "title/title00b.png"]) }),
      }),
      preparedContent: Object.freeze({
        directory: "assets-ogg",
        markerFiles: Object.freeze(["th10.data", "bgm-ogg/th10_00.ogg"]),
        script: "scripts/prepare-th10-content.mjs",
      }),
      ogg: Object.freeze({ kind: "prepared-content" }),
      dataAssets: Object.freeze({ kind: "prepared-content" }),
      languagePack: Object.freeze({
        kind: "thcrap-runtime-compiler",
        inputMode: "archive",
        archive: "th10.dat",
        developmentEnv: "EAGLER_TH10_ARCHIVES",
        developmentFiles: Object.freeze(["th10.dat"]),
      }),
    }),
  }),
  th11: Object.freeze({
    original: Object.freeze({
      files: Object.freeze(["th11.dat"]),
      oggSourceFiles: Object.freeze(["thbgm.dat"]),
      preparedAlternative: Object.freeze({
        directory: "assets-ogg",
        markerFiles: Object.freeze(["th11.data", "music/th11_00.ogg"]),
      }),
    }),
    // Runtime mount-contract identity. TH11's managed mount is just the retail
    // archive; the encoding map is runtime-owned and font files are shared.
    //   sha256(JSON.stringify({files:[{filename:"/th11.dat"}]}))
    dataLayout: "sha256-32e5ff68ae9150506c268f5fd2210bfa42ef2e14a581ddf44dc1ae92e8da5c7a",
    music: Object.freeze({
      ogg: Object.freeze({
        mount: PRODUCT_GAMES.th11.package.musicMounts.ogg,
        files: TH11_MUSIC_FILES,
      }),
    }),
    hostPreparation: Object.freeze({
      artwork: Object.freeze({ kind: "retail-memory-title-no-reader" }),
      preparedContent: Object.freeze({
        directory: "assets-ogg",
        markerFiles: Object.freeze(["th11.data", "music/th11_00.ogg"]),
        script: "scripts/prepare-th11-content.mjs",
      }),
      ogg: Object.freeze({ kind: "prepared-content" }),
      dataAssets: Object.freeze({ kind: "prepared-content" }),
      languagePack: Object.freeze({
        kind: "thcrap-runtime-compiler",
        inputMode: "archive",
        archive: "th11.dat",
        developmentEnv: "EAGLER_TH11_ARCHIVES",
        developmentFiles: Object.freeze(["th11.dat"]),
      }),
    }),
  }),
  th12: Object.freeze({
    original: Object.freeze({files: Object.freeze(["th12.exe", "th12.dat"]), oggSourceFiles: Object.freeze(["thbgm.dat"]),
      preparedAlternative: Object.freeze({directory: "assets-eagler", markerFiles: Object.freeze(["th12.data", "music/th12_01.ogg", "artwork/th12-card.webp"])})}),
    dataLayout: TH12_DATA_LAYOUT,
    music: Object.freeze({ogg: Object.freeze({mount: PRODUCT_GAMES.th12.package.musicMounts.ogg, files: TH12_MUSIC_FILES})}),
    hostPreparation: Object.freeze({
      artwork: Object.freeze({kind: "prepared-content", directory: "artwork"}),
      preparedContent: Object.freeze({
        directory: "assets-eagler",
        markerFiles: Object.freeze(["th12.data", "music/th12_01.ogg", "artwork/th12-card.webp"]),
        script: "scripts/prepare-th12-content.mjs",
        // Keep the preparer's repository-relative layout: the Python menu
        // builder invokes Node's replay parser, including its metadata imports.
        // These are source/format declarations only, never retail resources.
        buildSources: Object.freeze([
          ["retail-preparer", "scripts/prepare-retail.mjs"],
          ["dependency", "scripts/retail-versions.json"],
          ["dependency", "scripts/retail_version.py"],
          ["managed-content-preparer", "scripts/prepare-managed-content.mjs"],
          ["dependency", "scripts/prepare-assets.py"],
          ["dependency", "scripts/prepare-presentation.py"],
          ["dependency", "scripts/prepare-sounds.py"],
          ["dependency", "scripts/prepare-music.py"],
          ["dependency", "scripts/prepare-menu-assets.py"],
          ["dependency", "scripts/prepare-host-artwork.py"],
          ["dependency", "src/managed-data.mjs"],
          ["dependency", "src/replay.mjs"],
          ["dependency", "src/replay-motion.mjs"],
          ["dependency", "src/practice/bridge.mjs"],
          ["dependency", "src/practice/damage-sources.mjs"],
          ["dependency", "src/practice/sections.mjs"],
        ].map(([role, source]) => Object.freeze({
          role, repository: "th12", source, target: `host/content-preparers/th12/${source}`,
        }))),
      }),
      languagePack: Object.freeze({
        kind: "thcrap-runtime-compiler",
        inputMode: "archive",
        archive: "th12.dat",
        developmentEnv: "EAGLER_TH12_ARCHIVES",
        developmentFiles: Object.freeze(["th12.dat"]),
      }),
      ogg: Object.freeze({kind: "prepared-content"}), dataAssets: Object.freeze({kind: "prepared-content"}),
    }),
  }),
  th128: Object.freeze({
    original: Object.freeze({files: Object.freeze(['th128.dat'])}),
    hostPreparation: Object.freeze({artwork: Object.freeze({kind: "retail-memory-title-no-reader", bundledSource: "docs/assets/game-covers/thumbnails/th128.jpg"})}),
    // Original DAT identity recorded in ports/th128/docs/WEB_DELIVERY.md.
    importIdentity: Object.freeze({bytes: 32336111, sha256: '38be25a5f1b0bf5e88dd7f66e34e295338d6bb968794a1ff587337f46b3db045'}),
    dataLayout: "sha256-58cd45fe7cac9af281d9de993a527ccfbbe6f27b89bcd0ca98a7031333fce200",
    music: Object.freeze({ogg: Object.freeze({mount: PRODUCT_GAMES.th128.package.musicMounts.ogg,
      files: numbered("th128", ["00", "01", "02", "05", "06", "07", "08", "09", "10", "11"], "ogg")})}),
  }),
  th13: Object.freeze({
    original: Object.freeze({
      files: Object.freeze(["th13.dat"]),
      oggSourceFiles: Object.freeze(["bgm-ogg/thbgm.ogg"]),
      preparedAlternative: Object.freeze({
        directory: "assets-ogg",
        markerFiles: Object.freeze(["th13.data", "bgm-ogg/thbgm.ogg"]),
      }),
    }),
    dataLayout: TH13_DATA_LAYOUT,
    music: Object.freeze({
      ogg: Object.freeze({
        mount: PRODUCT_GAMES.th13.package.musicMounts.ogg,
        files: TH13_MUSIC_FILES,
      }),
    }),
    hostPreparation: Object.freeze({
      artwork: Object.freeze({
        kind: "retail-memory-title-no-reader",
      }),
      preparedContent: Object.freeze({
        directory: "assets-ogg",
        markerFiles: Object.freeze(["th13.data", "bgm-ogg/thbgm.ogg"]),
        script: "scripts/prepare-th13-content.mjs",
      }),
      ogg: Object.freeze({ kind: "prepared-content" }),
      dataAssets: Object.freeze({ kind: "prepared-content" }),
      languagePack: Object.freeze({
        kind: "thcrap-runtime-compiler",
        inputMode: "archive",
        archive: "th13.dat",
        developmentEnv: "EAGLER_TH13_ARCHIVES",
        developmentFiles: Object.freeze(["th13.dat"]),
        languages: Object.freeze(["lang_zh-hans"]),
      }),
    }),
  }),
  th14: Object.freeze({
    original: Object.freeze({
      files: Object.freeze(["th14.dat"]),
      oggSourceFiles: Object.freeze(["thbgm.dat"]),
      preparedAlternative: Object.freeze({
        directory: "assets-eagler",
        markerFiles: Object.freeze(["th14.data", "music/th14_01.ogg"]),
      }),
    }),
    dataLayout: TH14_DATA_LAYOUT,
    music: Object.freeze({
      ogg: Object.freeze({mount: PRODUCT_GAMES.th14.package.musicMounts.ogg, files: TH14_MUSIC_FILES}),
    }),
    hostPreparation: Object.freeze({
      artwork: Object.freeze({kind: "retail-memory-title-no-reader"}),
      preparedContent: Object.freeze({
        directory: "assets-eagler",
        markerFiles: Object.freeze(["th14.data", "music/th14_01.ogg"]),
        script: "scripts/prepare-th14-content.mjs",
      }),
      ogg: Object.freeze({kind: "prepared-content"}),
      dataAssets: Object.freeze({kind: "prepared-content"}),
      languagePack: Object.freeze({
        kind: "thcrap-runtime-compiler",
        inputMode: "archive",
        archive: "th14.dat",
        developmentEnv: "EAGLER_TH14_ARCHIVES",
        developmentFiles: Object.freeze(["th14.dat", "assets-eagler/th14.data"]),
        preparedArchive: "assets-eagler/th14.data",
      }),
    }),
  }),
  th143: Object.freeze({
    importIdentity: Object.freeze({bytes: 65492098, sha256: '71b4b7025d8e0a949423fec16970433bbb1deea4ef0641808bde153822d69918'}),
    original: Object.freeze({files: Object.freeze(["th143.dat"]), oggSourceFiles: Object.freeze(["thbgm.dat"])}),
    dataLayout: TH143_DATA_LAYOUT,
    music: Object.freeze({ogg: Object.freeze({mount: "/music", files: TH143_MUSIC_FILES})}),
    hostPreparation: Object.freeze({
      dataAssets: Object.freeze({kind: "original-file", source: "th143.dat"}),
      ogg: Object.freeze({kind: "prepared-content"}),
      artwork: Object.freeze({kind: "retail-memory-title-no-reader", bundledSource: "app/components/launcher/book-covers/th143.webp"}),
      preparedContent: Object.freeze({directory: "content", markerFiles: Object.freeze(["th143.dat", ...TH143_MUSIC_FILES.map(file => `music/${file}`)]), script: "scripts/prepare-th143-content.mjs"}),
    }),
  }),
  th15: Object.freeze({
    original: Object.freeze({
      files: Object.freeze(["th15.dat"]),
      oggSourceFiles: Object.freeze(["thbgm.dat"]),
      preparedAlternative: Object.freeze({
        directory: "assets-ogg",
        markerFiles: Object.freeze(["th15.data", "music/th15_01.ogg"]),
      }),
    }),
    // Runtime mount-contract identity. TH15's managed mount is just the retail
    // archive; the encoding map is runtime-owned and font files are shared.
    //   sha256(JSON.stringify({files:[{filename:"/th15.dat"}]}))
    dataLayout: "sha256-a09d77ec0b3f9a3477f003011c8625924438bd5a05b71c911711186f01b19af3",
    music: Object.freeze({
      ogg: Object.freeze({
        mount: PRODUCT_GAMES.th15.package.musicMounts.ogg,
        files: TH15_MUSIC_FILES,
      }),
    }),
    hostPreparation: Object.freeze({
      artwork: Object.freeze({
        kind: "thtk-anm-title",
        card: Object.freeze({ archive: "th15.dat", anm: "title.anm",
          textures: Object.freeze(["title/title_bk00.png", "title/title_ch00.png", "title/title_logob.png", "title/title_logo.png"]),
        }),
      }),
      preparedContent: Object.freeze({
        directory: "assets-ogg",
        markerFiles: Object.freeze(["th15.data", "music/th15_01.ogg"]),
        script: "scripts/prepare-th15-content.mjs",
        baseline: "host/ogg-baselines/th15.json",
      }),
      ogg: Object.freeze({ kind: "prepared-content" }),
      dataAssets: Object.freeze({ kind: "prepared-content" }),
      languagePack: Object.freeze({
        kind: "thcrap-runtime-compiler",
        inputMode: "archive",
        archive: "th15.dat",
        developmentEnv: "EAGLER_TH15_ARCHIVES",
        developmentFiles: Object.freeze(["th15.dat"]),
      }),
    }),
  }),
  th155: Object.freeze({
    original: Object.freeze({files:Object.freeze(['th155.zip']),oggSourceFiles:Object.freeze([])}),
    dataLayout: 'sha256-b2a68273b232e6ca45606dcf5f643ec3c91a64819faa09bd68861352963ec691',
    music: Object.freeze({}),
    hostPreparation: Object.freeze({
      dataAssets: Object.freeze({kind:'original-file',source:'th155.zip'}),
      artwork: Object.freeze({kind:'retail-memory-title-no-reader',bundledSource:'app/components/launcher/book-covers/th155.svg'}),
    }),
  }),
  th16: Object.freeze({
    original: Object.freeze({
      files: Object.freeze(["th16.dat"]),
      oggSourceFiles: Object.freeze(["thbgm.dat"]),
      preparedAlternative: Object.freeze({
        directory: "assets-ogg",
        markerFiles: Object.freeze(["th16.data", "bgm-ogg/th16_01.ogg"]),
      }),
    }),
    // sha256(JSON.stringify({files:[{filename:"/game/th16.dat"}]})): the managed
    // data mount is just the primary archive; BGM is the /bgm-ogg OGG set.
    dataLayout: TH16_DATA_LAYOUT,
    music: Object.freeze({
      ogg: Object.freeze({
        mount: PRODUCT_GAMES.th16.package.musicMounts.ogg,
        files: TH16_MUSIC_FILES,
      }),
    }),
    hostPreparation: Object.freeze({
      artwork: Object.freeze({ kind: "retail-memory-title-no-reader" }),
      preparedContent: Object.freeze({
        directory: "assets-ogg",
        markerFiles: Object.freeze(["th16.data", "bgm-ogg/th16_01.ogg"]),
        script: "scripts/prepare-th16-content.mjs",
      }),
      ogg: Object.freeze({ kind: "prepared-content" }),
      dataAssets: Object.freeze({ kind: "prepared-content" }),
    }),
  }),
  th17: Object.freeze({
    original: Object.freeze({files: Object.freeze(["th17.dat"]), oggSourceFiles: Object.freeze(["thbgm.dat"]),
      preparedAlternative: Object.freeze({directory: "assets-ogg", markerFiles: Object.freeze(["th17.data", "music/th17_01.ogg"])})}),
    dataLayout: "sha256-2f0e4367726e33911fd7efb7c49ae0e258d20be39dcff7c4b7edd41ce8104275",
    music: Object.freeze({ogg: Object.freeze({mount: PRODUCT_GAMES.th17.package.musicMounts.ogg, files: TH17_MUSIC_FILES})}),
    hostPreparation: Object.freeze({
      artwork: Object.freeze({kind: "thtk-anm-title", card: Object.freeze({archive: "th17.dat", anm: "title.anm",
        textures: Object.freeze(["title/title_bk00.png", "title/title_ch00.png", "title/title_logo.png"])})}),
      preparedContent: Object.freeze({directory: "assets-ogg", markerFiles: Object.freeze(["th17.data", "music/th17_01.ogg"]), script: "scripts/prepare-th17-content.mjs", baseline: "host/ogg-baselines/th17.json"}),
      ogg: Object.freeze({kind: "prepared-content"}), dataAssets: Object.freeze({kind: "prepared-content"}),
      languagePack: Object.freeze({
        kind: "thcrap-runtime-compiler",
        inputMode: "archive",
        archive: "th17.dat",
        developmentEnv: "EAGLER_TH17_ARCHIVES",
        developmentFiles: Object.freeze(["th17.dat", "assets-ogg/th17.data"]),
        preparedArchive: "assets-ogg/th17.data",
      }),
    }),
  }),
    th19: Object.freeze({
        original: Object.freeze({files:Object.freeze(["th19.dat"])}),
        dataLayout: "sha256-9f5de5e45de240535cbf33ef75749509ecc93e21f2b24b8e23b3201b7b430d95",
        music: Object.freeze({ogg:Object.freeze({mount:"/music",files:Object.freeze(["th19_01.ogg", "th19_02.ogg", "th19_03.ogg", "th19_04.ogg", "th19_05.ogg", "th19_06.ogg", "th19_07.ogg", "th19_08.ogg", "th19_09.ogg", "th19_10.ogg", "th19_11.ogg", "th19_12.ogg", "th19_13.ogg", "th19_14.ogg", "th19_15.ogg", "th19_16.ogg", "th19_17.ogg", "th19_18.ogg", "th19_19.ogg", "th19_20.ogg", "th19_21.ogg", "th19_22.ogg", "th19_90.ogg", "th19_91.ogg"])})}),
        hostPreparation: Object.freeze({artwork:Object.freeze({kind:"retail-memory-title-no-reader"}),dataAssets:Object.freeze({kind:"prepared-content"}),preparedContent:Object.freeze({directory:"assets-eagler",markerFiles:Object.freeze(["th19.data","music/th19_01.ogg"]),script:"scripts/prepare-th19-content.mjs"}),ogg:Object.freeze({kind:"prepared-content"})}),
    }),
  th20: Object.freeze({
    original: Object.freeze({
      files: Object.freeze(["th20.dat"]),
      oggSourceFiles: Object.freeze(["thbgm.dat"]),
      preparedAlternative: Object.freeze({
        directory: "assets-ogg",
        markerFiles: Object.freeze(["th20.data", "bgm-ogg/th20_01.ogg"]),
      }),
    }),
    // Stable identity for the managed TH20 data mounts. Compute it as
    // sha256(JSON.stringify({ files: [{ filename }, ...] })) over the exact
    // virtual file paths. TH20's BGM is now the /bgm-ogg OGG set, so the
    // retained managed data mount is just the primary archive.
    //   sha256(JSON.stringify({files:[{filename:"/game/th20.dat"}]}))
    dataLayout: "sha256-60a03469dc592e88413c1d9a4d8fd90b109a486b8edac3c837002238e9a73800",
    music: Object.freeze({
      ogg: Object.freeze({
        mount: PRODUCT_GAMES.th20.package.musicMounts.ogg,
        // thbgm.fmt archive order; the final track is a TH128 borrow that keeps
        // its original th128_08 filename, and th20_13 precedes th20_12.
        files: TH20_MUSIC_FILES,
      }),
    }),
    hostPreparation: Object.freeze({
      artwork: Object.freeze({
        kind: "retail-memory-title-no-reader",
      }),
      preparedContent: Object.freeze({
        directory: "assets-ogg",
        markerFiles: Object.freeze(["th20.data", "bgm-ogg/th20_01.ogg"]),
        script: "scripts/prepare-th20-content.mjs",
      }),
      ogg: Object.freeze({ kind: "prepared-content" }),
      dataAssets: Object.freeze({ kind: "prepared-content" }),
    }),
  }),
});

/** Public object names are separate from the paths expected by the game. */
export function originalResourcePath(game, name, sha256) {
  const original = PRODUCT_CONTENT[game]?.original;
  if (!original || ![...original.files, ...(original.optionalFiles ?? [])].includes(name) || !/^[a-f0-9]{64}$/.test(sha256)) {
    throw Error('Invalid original resource identity: ' + game + '/' + name);
  }
  const alias = Object.entries(original.aliases ?? {}).find(([, target]) => target === name)?.[0] ?? name;
  return `games/${game}/original/${sha256}/${alias}`;
}
