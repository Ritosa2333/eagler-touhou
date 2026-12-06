import { PRODUCT_CONTENT } from "./content-definition.mjs";
import { projectRelativeWorkspaceDirectory, projectRelativeWorkspacePath } from "./workspace-layout.mjs";
import { isAbsolute, relative, resolve } from "node:path";
import { existsSync } from "node:fs";

const ws = projectRelativeWorkspacePath;
const wsDir = projectRelativeWorkspaceDirectory;
const project = resolve(import.meta.dirname, "..");
const projectRelativePath = path => {
  const value = relative(project, resolve(path)).replaceAll("\\", "/");
  if (isAbsolute(value)) return resolve(path);
  return value.startsWith(".") ? value : `./${value}`;
};
const th05ContentRoot = process.env.EAGLER_TH05_CONTENT_DIR?.trim() ? resolve(process.env.EAGLER_TH05_CONTENT_DIR.trim()) : resolve(project, "../ports/th05/artifacts/content");
const th08ContentRoot = process.env.EAGLER_TH08_CONTENT_DIR?.trim()
  ? resolve(process.env.EAGLER_TH08_CONTENT_DIR.trim())
  : null;
const th08DataFile = process.env.EAGLER_TH08_DATA_FILE?.trim()
  ? resolve(process.env.EAGLER_TH08_DATA_FILE.trim())
  : null;
const th10ContentRoot = process.env.EAGLER_TH10_CONTENT_DIR?.trim()
  ? resolve(process.env.EAGLER_TH10_CONTENT_DIR.trim())
  : null;
const th11ContentRoot = process.env.EAGLER_TH11_CONTENT_DIR?.trim()
  ? resolve(process.env.EAGLER_TH11_CONTENT_DIR.trim())
  : null;
const th12ContentRoot = process.env.EAGLER_TH12_CONTENT_DIR?.trim()
  ? resolve(process.env.EAGLER_TH12_CONTENT_DIR.trim())
  : null;
const th13ContentRoot = process.env.EAGLER_TH13_CONTENT_DIR?.trim()
  ? resolve(process.env.EAGLER_TH13_CONTENT_DIR.trim())
  : null;
const th09ContentRoot = process.env.EAGLER_TH09_CONTENT_DIR?.trim()
  ? resolve(process.env.EAGLER_TH09_CONTENT_DIR.trim())
  : null;
const th15ContentRoot = process.env.EAGLER_TH15_CONTENT_DIR?.trim()
  ? resolve(process.env.EAGLER_TH15_CONTENT_DIR.trim())
  : null;
const th16ContentRoot = process.env.EAGLER_TH16_CONTENT_DIR?.trim() ? resolve(process.env.EAGLER_TH16_CONTENT_DIR.trim()) : null;
const th17ContentRoot = process.env.EAGLER_TH17_CONTENT_DIR?.trim() || null;
const th19ContentRoot = process.env.EAGLER_TH19_CONTENT_DIR?.trim() ? resolve(process.env.EAGLER_TH19_CONTENT_DIR.trim()) : null;
const th20ContentRoot = process.env.EAGLER_TH20_CONTENT_DIR?.trim()
  ? resolve(process.env.EAGLER_TH20_CONTENT_DIR.trim())
  : null;
const th06ContentRoot = process.env.EAGLER_TH06_CONTENT_DIR?.trim()
  ? resolve(process.env.EAGLER_TH06_CONTENT_DIR.trim())
  : null;
const th07ContentRoot = process.env.EAGLER_TH07_CONTENT_DIR?.trim()
  ? resolve(process.env.EAGLER_TH07_CONTENT_DIR.trim())
  : null;
const thsssContentRoot = process.env.EAGLER_THSSS_CONTENT_DIR?.trim()
  ? resolve(process.env.EAGLER_THSSS_CONTENT_DIR.trim())
  : null;
function availableMusic(declarations) {
  return Object.freeze(Object.fromEntries(Object.entries(declarations).filter(([, entry]) =>
    entry.files.every(name => existsSync(resolve(project, entry.base, name))))));
}

export const DEVELOPMENT_CONTENT = Object.freeze({
  shared: Object.freeze({
    vanillaFont: process.env.EAGLER_DEVELOPMENT_VANILLA_FONT
      ? projectRelativePath(process.env.EAGLER_DEVELOPMENT_VANILLA_FONT)
      : projectRelativePath(resolve(project, "../common/fonts/msgothic.ttc")),
    unicodeFont: process.env.EAGLER_DEVELOPMENT_UNICODE_FONT
      ? projectRelativePath(process.env.EAGLER_DEVELOPMENT_UNICODE_FONT)
      : ws("dependencies", "unifont-15.1.05", "unifont-15.1.05.otf"),
  }),
  games: Object.freeze({
    thkkd: Object.freeze({
      runtime: `${ws('thkkd','runtime','thkkd.html')}?hosted=1`,
      data: Object.freeze({source:ws('thkkd','build','web-content','thkkd.data'),layout:PRODUCT_CONTENT.thkkd.dataLayout}),
      music:Object.freeze({}),
    }),
    th143: Object.freeze({
      runtime: `${ws("th143", "web", "th143.html")}?hosted=1`,
      data: Object.freeze({source: ws("th143", "content", "th143.dat"), layout: PRODUCT_CONTENT.th143.dataLayout}),
      music: availableMusic({ogg: Object.freeze({base: wsDir("th143", "content", "music"), ...PRODUCT_CONTENT.th143.music.ogg})}),
    }),
    th01: Object.freeze({
      runtime: `${ws('th01','build-eagler','th01.html')}?hosted=1`,
      multiplayerRuntime: `${ws('th01','build-eagler','th01.html')}?hosted=1&runtimeVariant=multiplayer`,
      data:Object.freeze({source:ws('th01','content','th01.data'),layout:PRODUCT_CONTENT.th01.dataLayout}),
      music:availableMusic({ogg:Object.freeze({base:wsDir('th01','content','music'),...PRODUCT_CONTENT.th01.music.ogg})}),
    }),
    th02: Object.freeze({
      runtime: `${ws('th02','build-eagler','th02.html')}?hosted=1`,
      multiplayerRuntime: `${ws('th02','build-eagler','th02.html')}?hosted=1&runtimeVariant=multiplayer`,
      data:Object.freeze({source:ws('th02','content','th02.data'),layout:PRODUCT_CONTENT.th02.dataLayout}),
      music:availableMusic({ogg:Object.freeze({base:wsDir('th02','content','music'),...PRODUCT_CONTENT.th02.music.ogg})}),
    }),
    th03: Object.freeze({
      runtime: `${ws('th03','build-eagler','th03.html')}?hosted=1`,
      multiplayerRuntime: `${ws('th03','build-eagler','th03.html')}?hosted=1&runtimeVariant=multiplayer`,
      data:Object.freeze({source:ws('th03','content','th03.data'),layout:PRODUCT_CONTENT.th03.dataLayout}),
      music:availableMusic({ogg:Object.freeze({base:wsDir('th03','content','music'),...PRODUCT_CONTENT.th03.music.ogg})}),
    }),
    th04: Object.freeze({
      runtime: `${ws('th04','build-eagler','th04.html')}?hosted=1`,
      multiplayerRuntime: `${ws('th04','build-eagler','th04.html')}?hosted=1&runtimeVariant=multiplayer`,
      data:Object.freeze({source:ws('th04','content','th04.data'),layout:PRODUCT_CONTENT.th04.dataLayout}),
      music:availableMusic({ogg:Object.freeze({base:wsDir('th04','content','music'),...PRODUCT_CONTENT.th04.music.ogg})}),
    }),
    th05: Object.freeze({
      runtime: `${ws("th05", "artifacts", "runtime", "th05.html")}?hosted=1`,
      multiplayerRuntime: `${ws("th05mp", "artifacts", "runtime", "th05.html")}?hosted=1`,
      ...(process.env.EAGLER_TH05_LANGUAGE_PACK_DIR?.trim() ? {languagePackDirectory: projectRelativePath(process.env.EAGLER_TH05_LANGUAGE_PACK_DIR.trim())} : {}),
      data: Object.freeze({source: th05ContentRoot ? projectRelativePath(resolve(th05ContentRoot,"th05.data")) : ws("th05","artifacts","content","th05.data"), layout: PRODUCT_CONTENT.th05.dataLayout}),
      music: availableMusic(th05ContentRoot ? {ogg: Object.freeze({base: `${projectRelativePath(resolve(th05ContentRoot,"music"))}/`, ...PRODUCT_CONTENT.th05.music.ogg})} : {}),
    }),
    thsss: Object.freeze({
      runtime: `${ws("thsss", "build-eagler", "thsss.html")}?hosted=1`,
      data: Object.freeze({
        source: thsssContentRoot
          ? projectRelativePath(resolve(thsssContentRoot, "thsss.dat"))
          : ws("thsss", "content", "thsss.dat"),
        layout: PRODUCT_CONTENT.thsss.dataLayout,
      }),
      music: availableMusic(thsssContentRoot ? {
        ogg: Object.freeze({
          base: `${projectRelativePath(resolve(thsssContentRoot, "BGM"))}/`,
          ...PRODUCT_CONTENT.thsss.music.ogg,
        }),
      } : {}),
    }),
    th06: Object.freeze({
      runtime: `${ws("th06", "build", "web", "normal", "th06.html")}?hosted=1&v=audio-music-modes-1`,
      multiplayerRuntime: `${ws("th06", "build", "web", "multiplayer", "th06.html")}?hosted=1&v=th06-netplay-local-2`,
      data: Object.freeze({
        source: th06ContentRoot ? projectRelativePath(resolve(th06ContentRoot, "th06.data")) : ws("th06", "build", "web", "normal", "th06.data"),
        runtimeScript: th06ContentRoot ? projectRelativePath(resolve(th06ContentRoot, "th06.js")) : ws("th06", "build", "web", "normal", "th06.js"),
      }),
      music: availableMusic({
        wav: Object.freeze({
          base: th06ContentRoot ? `${projectRelativePath(resolve(th06ContentRoot, "bgm"))}/` : wsDir("th06", "assets", "bgm"),
          ...PRODUCT_CONTENT.th06.music.wav,
        }),
        ogg: Object.freeze({
          base: th06ContentRoot ? `${projectRelativePath(resolve(th06ContentRoot, "bgm-ogg"))}/` : wsDir("th06", "assets-ogg", "bgm"),
          ...PRODUCT_CONTENT.th06.music.ogg,
        }),
      }),
    }),
    th07: Object.freeze({
      runtime: `${ws("th07", "build", "web", "normal", "th07.html")}?hosted=1&v=audio-music-modes-1`,
      multiplayerRuntime: `${ws("th07", "build", "web", "multiplayer", "th07.html")}?hosted=1&v=th07-netplay-local-2`,
      data: Object.freeze({
        source: th07ContentRoot ? projectRelativePath(resolve(th07ContentRoot, "th07.data")) : ws("th07", "build", "web", "normal", "th07.data"),
        runtimeScript: th07ContentRoot ? projectRelativePath(resolve(th07ContentRoot, "th07.js")) : ws("th07", "build", "web", "normal", "th07.js"),
      }),
      music: availableMusic({
        wav: Object.freeze({ base: th07ContentRoot ? `${projectRelativePath(th07ContentRoot)}/` : wsDir("th07", "assets"), ...PRODUCT_CONTENT.th07.music.wav }),
        ogg: Object.freeze({
          base: th07ContentRoot ? `${projectRelativePath(resolve(th07ContentRoot, "bgm-ogg"))}/` : wsDir("th07", "assets-ogg", "bgm-ogg"),
          ...PRODUCT_CONTENT.th07.music.ogg,
        }),
      }),
    }),
    th075: Object.freeze({
      ...(process.env.EAGLER_TH075_LANGUAGE_PACKS ? {languagePackDirectory:projectRelativePath(process.env.EAGLER_TH075_LANGUAGE_PACKS)} : {}),
      runtime:`${ws("th075","build-eagler","th075.html")}?hosted=1`,
      multiplayerRuntime:`${ws("th075mp","build-eagler-multiplayer","th075.html")}?hosted=1`,
      data:Object.freeze({source:process.env.EAGLER_TH075_CONTENT_DIR ? projectRelativePath(resolve(process.env.EAGLER_TH075_CONTENT_DIR,"th075.data")) : ws("th075","assets-ogg","th075.data"),layout:PRODUCT_CONTENT.th075.dataLayout}),
      music:availableMusic({ogg:Object.freeze({base:process.env.EAGLER_TH075_CONTENT_DIR ? `${projectRelativePath(resolve(process.env.EAGLER_TH075_CONTENT_DIR,"music"))}/` : wsDir("th075","assets-ogg","music"),...PRODUCT_CONTENT.th075.music.ogg})},process.env.EAGLER_TH075_CONTENT_DIR),
    }),
    th08: Object.freeze({
      runtime: `${ws("th08", "build-eagler", "th08.html")}?hosted=1`,
      multiplayerRuntime: `${ws("th08mp", "build-eagler-multiplayer", "th08.html")}?hosted=1`,
      data: Object.freeze(th08DataFile ? {
        source: projectRelativePath(th08DataFile),
        layout: PRODUCT_CONTENT.th08.dataLayout,
      } : {
        identity: Object.freeze({
          bytes: 46838025,
          sha256: "9d7edf43b8ddd347cbb641836f6b5050745dd936f688daebbf9382ca557043bb",
          layout: PRODUCT_CONTENT.th08.dataLayout,
        }),
      }),
      music: availableMusic(th08ContentRoot ? {
        ogg: Object.freeze({
          base: `${projectRelativePath(resolve(th08ContentRoot, "bgm-ogg"))}/`,
          ...PRODUCT_CONTENT.th08.music.ogg,
        }),
      } : {}),
    }),
    th09: Object.freeze({
      runtime: `${ws("th09", "web", "build-eagler", "th09.html")}?hosted=1`,
      multiplayerRuntime: `${ws("th09", "web", "build-eagler", "th09.html")}?hosted=1`,
      data: Object.freeze({
        source: th09ContentRoot
          ? projectRelativePath(resolve(th09ContentRoot, "th09.data"))
          : ws("th09", "[th09] 东方花映塚 (日文版)", "th09.dat"),
        layout: PRODUCT_CONTENT.th09.dataLayout,
      }),
      music: availableMusic(th09ContentRoot ? {
        ogg: Object.freeze({
          base: `${projectRelativePath(resolve(th09ContentRoot, "music"))}/`,
          ...PRODUCT_CONTENT.th09.music.ogg,
        }),
      } : {}),
    }),
    th10: Object.freeze({
      runtime: `${ws("th10", "build-eagler", "th10.html")}?hosted=1`,
      multiplayerRuntime: `${ws("th10mp", "build-eagler-multiplayer", "th10.html")}?hosted=1`,
      data: Object.freeze(th10ContentRoot ? {
        source: projectRelativePath(resolve(th10ContentRoot, "th10.data")),
        layout: PRODUCT_CONTENT.th10.dataLayout,
      } : {
        identity: Object.freeze({
          bytes: 27696219,
          sha256: "1fb1d0ffe34115f563f5feb43755c0feee2315b0ac2b32e2f9e84c81e9433bea",
          layout: PRODUCT_CONTENT.th10.dataLayout,
        }),
      }),
      music: availableMusic(th10ContentRoot ? {
        ogg: Object.freeze({
          base: `${projectRelativePath(resolve(th10ContentRoot, "bgm-ogg"))}/`,
          ...PRODUCT_CONTENT.th10.music.ogg,
        }),
      } : {}),
    }),
    th11: Object.freeze({
      runtime: `${ws("th11", "build-eagler", "th11.html")}?hosted=1`,
      multiplayerRuntime: `${ws("th11mp", "build-eagler-multiplayer", "th11.html")}?hosted=1`,
      data: Object.freeze(th11ContentRoot ? {
        source: projectRelativePath(resolve(th11ContentRoot, "th11.data")),
        layout: PRODUCT_CONTENT.th11.dataLayout,
      } : {
        identity: Object.freeze({
          bytes: 26610794,
          sha256: "3cb521c5d420d8cbad6494d53bcdb048bcc396abf95c18fac68e38fd2d19f8e2",
          layout: PRODUCT_CONTENT.th11.dataLayout,
        }),
      }),
      // TH11's BGM is the prepared /music OGG set; without a content root the
      // Launcher has no host-owned music and relies on an imported Package.
      music: availableMusic(th11ContentRoot ? {
        ogg: Object.freeze({
          base: `${projectRelativePath(resolve(th11ContentRoot, "music"))}/`,
          ...PRODUCT_CONTENT.th11.music.ogg,
        }),
      } : {}),
    }),
    th12: Object.freeze({
      runtime: `${ws("th12", "build-eagler", "th12.html")}?hosted=1`,
      multiplayerRuntime: `${ws("th12mp", "build-eagler-multiplayer", "th12.html")}?hosted=1`,
      data: Object.freeze({
        source: th12ContentRoot
          ? projectRelativePath(resolve(th12ContentRoot, "th12.data"))
          : ws("th12", "artifacts", "eagler-content", "th12.data"),
        layout: PRODUCT_CONTENT.th12.dataLayout,
      }),
      music: Object.freeze(th12ContentRoot ? {
        ogg: Object.freeze({
          base: `${projectRelativePath(resolve(th12ContentRoot, "music"))}/`,
          ...PRODUCT_CONTENT.th12.music.ogg,
        }),
      } : {}),
    }),
    th128: Object.freeze({
      runtime: `${ws("th128", "build-eagler", "th128.html")}?hosted=1`,
      data: Object.freeze({identity: {...PRODUCT_CONTENT.th128.importIdentity, layout: PRODUCT_CONTENT.th128.dataLayout}}),
    }),
    th13: Object.freeze({
      runtime: `${ws("th13", "build-eagler", "th13.html")}?hosted=1`,
      multiplayerRuntime: `${ws("th13mp", "build-eagler-multiplayer", "th13.html")}?hosted=1`,
      data: Object.freeze({
        source: th13ContentRoot
          ? projectRelativePath(resolve(th13ContentRoot, "th13.data"))
          : ws("th13", "artifacts", "eagler-content", "th13.data"),
        layout: PRODUCT_CONTENT.th13.dataLayout,
      }),
      music: Object.freeze(th13ContentRoot ? {
        ogg: Object.freeze({
          base: `${projectRelativePath(resolve(th13ContentRoot, "bgm-ogg"))}/`,
          ...PRODUCT_CONTENT.th13.music.ogg,
        }),
      } : {}),
    }),
    th14: Object.freeze({
      runtime: `${ws("th14", "build-eagler", "th14.html")}?hosted=1`,
      multiplayerRuntime: `${ws("th14mp", "build-eagler-multiplayer", "th14.html")}?hosted=1`,
      data: Object.freeze({identity: {bytes: 90776747, sha256: "57d84a5cbe82460931cca26f090a0fde7aef180889ce5bfe8315851fc97b0233", layout: PRODUCT_CONTENT.th14.dataLayout}}),
    }),
    th15: Object.freeze({
      runtime: `${ws("th15", "build-eagler", "th15.html")}?hosted=1`,
      multiplayerRuntime: `${ws("th15mp", "build-eagler-multiplayer", "th15.html")}?hosted=1`,
      data: Object.freeze(th15ContentRoot ? {
        source: projectRelativePath(resolve(th15ContentRoot, "th15.data")),
        layout: PRODUCT_CONTENT.th15.dataLayout,
      } : {
        identity: Object.freeze({
          bytes: 77453661,
          sha256: "f3802e71db30f99b86d61b6e98b8325716c5cbae892547c563dded7837862ae7",
          layout: PRODUCT_CONTENT.th15.dataLayout,
        }),
      }),
      // TH15's BGM is the prepared /music OGG set; without a content root the
      // Launcher has no host-owned music and relies on an imported Package.
      music: availableMusic(th15ContentRoot ? {
        ogg: Object.freeze({
          base: `${projectRelativePath(resolve(th15ContentRoot, "music"))}/`,
          ...PRODUCT_CONTENT.th15.music.ogg,
        }),
      } : {}),
    }),
    th16: Object.freeze({
      runtime: `${ws("th16", "build-eagler", "th16.html")}?hosted=1`,
      data: Object.freeze(th16ContentRoot ? {
        source: projectRelativePath(resolve(th16ContentRoot, "th16.data")),
        layout: PRODUCT_CONTENT.th16.dataLayout,
      } : {identity: Object.freeze({bytes: 77693268, sha256: "c84e04181c1c08c80fb0eaba641cec9eb27244ac372749314bd886e3e5a4b64f", layout: PRODUCT_CONTENT.th16.dataLayout})}),
      music: availableMusic(th16ContentRoot ? {ogg: Object.freeze({
        base: `${projectRelativePath(resolve(th16ContentRoot, "bgm-ogg"))}/`, ...PRODUCT_CONTENT.th16.music.ogg,
      })} : {}),
    }),
    th17: Object.freeze({
      runtime: `${ws("th17", "build-eagler", "th17.html")}?hosted=1`,
      multiplayerRuntime: `${ws("th17mp", "build-eagler-multiplayer", "th17.html")}?hosted=1`,
      data: Object.freeze(th17ContentRoot ? {
        source: projectRelativePath(resolve(th17ContentRoot, "th17.data")),
        layout: PRODUCT_CONTENT.th17.dataLayout,
      } : {identity: Object.freeze({bytes: 79861613, sha256: "109c193c492f0ba322752b70b217f765fc9b2bc9a10615bd0cf3c28d9401381b", layout: PRODUCT_CONTENT.th17.dataLayout})}),
      music: availableMusic(th17ContentRoot ? {ogg: Object.freeze({
        base: `${projectRelativePath(resolve(th17ContentRoot, "music"))}/`, ...PRODUCT_CONTENT.th17.music.ogg,
      })} : {}),
    }),
    th19: Object.freeze({
      runtime: `${ws("th19","build-eagler","th19.html")}?hosted=1`,
      multiplayerRuntime: `${ws("th19","build-eagler-multiplayer","th19.html")}?hosted=1`,
      data: Object.freeze(th19ContentRoot ? {source:projectRelativePath(resolve(th19ContentRoot,"th19.dat")),layout:PRODUCT_CONTENT.th19.dataLayout} : {identity:Object.freeze({bytes:115306902,sha256:"effabd1d3ed5887bc462b595775b6382697e6ce766912c6ef451aca0d4c72213",layout:PRODUCT_CONTENT.th19.dataLayout})}),
      music:availableMusic(th19ContentRoot ? {ogg:Object.freeze({base:`${projectRelativePath(resolve(th19ContentRoot,"music"))}/`,...PRODUCT_CONTENT.th19.music.ogg})} : {}),
    }),
    th20: Object.freeze({
      runtime: `${ws("th20", "build-eagler", "th20.html")}?hosted=1`,
      data: Object.freeze(th20ContentRoot ? {
        source: projectRelativePath(resolve(th20ContentRoot, "th20.data")),
        layout: PRODUCT_CONTENT.th20.dataLayout,
      } : {
        identity: Object.freeze({
          bytes: 150943726,
          sha256: "9db8d7c43fbacec95614163d4c3e1d254e82169f8550177ee849831130590494",
          layout: PRODUCT_CONTENT.th20.dataLayout,
        }),
      }),
      // TH20's BGM is the prepared /bgm-ogg set; without a content root the
      // Launcher has no host-owned music and relies on an imported Package.
      music: availableMusic(th20ContentRoot ? {
        ogg: Object.freeze({
          base: `${projectRelativePath(resolve(th20ContentRoot, "bgm-ogg"))}/`,
          ...PRODUCT_CONTENT.th20.music.ogg,
        }),
      } : {}),
    }),
  }),
});
