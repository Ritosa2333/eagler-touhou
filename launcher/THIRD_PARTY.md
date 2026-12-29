# 第三方软件与资源致谢

本文列出 Launcher 和 Host 使用的第三方代码、字体、图标与格式。资源附带的许可证保留在资源旁；根目录 [`LICENSE`](https://github.com/Ritosa2333/eagler-touhou/blob/25341aa6d8862736b70a4a50e9b06ea09e33b597/launcher/LICENSE) 按原样保留。

## 浏览器与构建依赖

| 组件 | 来源 | 许可证 | 用途 |
| --- | --- | --- | --- |
| `webaudio-tinysynth@1.1.3` | [g200kg/webaudio-tinysynth](https://github.com/g200kg/webaudio-tinysynth) | Apache-2.0 | MIDI Web 构建中的免采样 General MIDI 合成；随包文件为 `public/vendor/webaudio-tinysynth.min.js`。 |
| `fflate@0.8.3` | [101arrowz/fflate](https://github.com/101arrowz/fflate) | MIT | 导入、导出保持 `.rpy` 字节不变的原格式 Replay；随包文件为 `public/vendor/fflate.min.js`。 |
| `wasm-media-encoders@0.7.0` | [arseneyr/wasm-media-encoders](https://github.com/arseneyr/wasm-media-encoders)、[Xiph libvorbis](https://xiph.org/vorbis/) | MIT、Xiph BSD | 浏览器导入时按需加载的 Ogg Vorbis 编码器，用于本地转换原版游戏音乐。 |
| `7z-wasm@1.2.0` | [7z-wasm 对应源码](https://github.com/use-strict/7z-wasm/tree/521d2cf93f5964f4e77b01049e19f1b29305c454) | LGPL-2.1-or-later，附 unRAR 限制；[上游许可](https://github.com/use-strict/7z-wasm/blob/521d2cf93f5964f4e77b01049e19f1b29305c454/License.txt) | 浏览器按需加载的解压 Worker，读取 7z 和加密 ZIP。unRAR 代码不得用于开发与 RAR（WinRAR）兼容的压缩工具。 |
| `browser-image-compression@2.0.2`、UZIP.js | [Donaldcwl/browser-image-compression](https://github.com/Donaldcwl/browser-image-compression)、[photopea/UZIP.js](https://github.com/photopea/UZIP.js) | MIT | 头像与封面在浏览器中缩放、压缩，选图时加载同站脚本，Worker 与主线程共用该文件。 |
| `react-easy-crop@6.2.4`、`normalize-wheel@1.0.1` | [ValentinH/react-easy-crop](https://github.com/ValentinH/react-easy-crop)、[basilfx/normalize-wheel](https://github.com/basilfx/normalize-wheel) | MIT、BSD-3-Clause | 头像和封面的固定比例裁切、拖动与缩放，裁切器按需加载。许可证位于 `public/vendor/`。 |
| `marked@18.0.12` | [marked.js.org](https://marked.js.org/) | MIT | 将 FAQ、首次使用说明和多人指南 Markdown 构建为静态 HTML；属于构建依赖，不在 Launcher 运行时加载。 |
| `fs-native-extensions@1.5.3` | [holepunchto/fs-native-extensions](https://github.com/holepunchto/fs-native-extensions) | Apache-2.0 | 构建任务的操作系统文件锁，不在浏览器加载。 |
| Tailwind CSS、CVA、clsx、tailwind-merge | [Tailwind](https://github.com/tailwindlabs/tailwindcss)、[CVA](https://github.com/joe-bell/cva)、[clsx](https://github.com/lukeed/clsx)、[tailwind-merge](https://github.com/dcastil/tailwind-merge) | MIT | 通用 UI 的样式生成、组件变体与类名组合，版本由锁文件固定。 |
| shadcn/ui | [官方 Radix 源码](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix)、[Skeleton](https://github.com/shadcn-ui/ui/blob/main/apps/v4/registry/new-york-v4/ui/skeleton.tsx) | MIT | 本地 UI 组件的组合、变体与部件设计参考，以及图片加载的 Skeleton 占位。 |
| Fumadocs Core / UI | [fuma-nama/fumadocs](https://github.com/fuma-nama/fumadocs) | MIT | 文档布局、目录与正文排版。文档和应用内说明共享阅读样式，版本由锁文件固定。 |

重新生成随包 JavaScript：

```sh
bun install --frozen-lockfile
bun run vendor
```

## 字体

| 字体 | 来源与作者 | 许可证 | 用途与随包文件 |
| --- | --- | --- | --- |
| Touhou 98 | [`thwiki/font-touhou98`](https://github.com/thwiki/font-touhou98)，`font-touhou98@1.0.0` | MIT | `public/assets/fonts/touhou98.woff2`，用于作品展示中的装饰文字。 |
| Yatra One | [Google Fonts, Yatra One](https://github.com/google/fonts/tree/main/ofl/yatraone)；Copyright 2014 The Yatra Project Authors | SIL Open Font License 1.1 | 拉丁字母和数字；`public/assets/fonts/yatra-one-latin.woff2`，许可证 `OFL-YatraOne.txt`。 |
| ChillRoundGothic | [Warren2060/ChillRoundGothic](https://github.com/Warren2060/ChillRoundGothic)；Copyright 2023 The ChillRoundGothic Project Authors | SIL Open Font License 1.1 | 界面文字；`public/assets/fonts/` 中的 Medium、Bold、Heavy WOFF2 子集，许可证 `OFL-ChillRoundGothic.txt`。Medium 用于正文、Bold 用于标题、Heavy 用于两张主卡片标题。 |
| Noto Sans SC、Noto Sans JP | [Noto CJK](https://github.com/notofonts/noto-cjk)，由 [Fontsource](https://github.com/fontsource/fontsource) 提供网页子集 | SIL Open Font License 1.1 | 启动器共用界面文字使用 SC 可变字重，日文符卡名使用 JP 字形。许可证位于 `public/assets/fonts/` 下的 `OFL-NotoSansSC.txt` 和 `OFL-NotoSansJP.txt`。 |
| IBM Plex Mono | [IBM Plex](https://github.com/IBM/plex)，由 [Fontsource](https://github.com/fontsource/fontsource) 提供网页子集 | SIL Open Font License 1.1 | 符卡编号的等宽字体。许可证为 `public/assets/fonts/OFL-IBMPlexMono.txt`。 |
| GNU Unifont 15.1.05 | [Unifoundry](https://unifoundry.com/unifont/)；Copyright 1998–2024 Roman Czyborra, Paul Hardy, Qianqian Fang, Andrew Miller, Johnnie Weaver, David Corbett, Nils Moskopp, Rebecca Bettencourt, Ho-Seok Ee et al. | 本分发采用 SIL Open Font License 1.1；Unifont 也以 GPLv2+ 和 GNU Font Embedding Exception 提供。 | 缺字回退；`public/assets/fonts/unifont-site.woff2`，许可证 `OFL-Unifont.txt`。 |

## Host 适配器与 Runtime 工具链

- 翻译适配器参考 [thcrap](https://github.com/thpatch/thcrap)，采用 Unlicense；用于发现、校验并准备选定语言包资源。
- Practice 适配器参考 [thprac](https://github.com/touhouworldcup/thprac)，采用 GNU GPL v3；接入受支持的 Practice 选项和 Replay 元数据，并映射为 Web Runtime 行为。Windows DLL 不属于此 Web 接入路径。
- Host 使用 [thtk](https://github.com/thpatch/thtk) 12 中的 `thdat`、`thmsg` 进行归档和消息转换，采用 BSD 风格两条款许可证。自托管包不分发 thtk 二进制文件。Windows Host 下载固定的官方 Release ZIP，校验 SHA-256 `f6acc00f377b6537e8d504794aec8445cb1e0d6490d2c89d56b3315677765154` 后存入本地 `.cache/` 工具缓存；其他平台将 `thdat`、`thmsg` 安装到 `PATH`。
- 游戏 Runtime 使用 SDL 系列库和 Emscripten；组件版本与许可证说明位于对应 Runtime 源仓库或工具链中。上游项目：[SDL](https://github.com/libsdl-org/SDL)、[SDL_image](https://github.com/libsdl-org/SDL_image)、[SDL_ttf](https://github.com/libsdl-org/SDL_ttf) 和 [Emscripten](https://github.com/emscripten-core/emscripten)。

## 图标与服务标志

站点角色头像由 plasticparakeet 绘制，来自 [RebeccaRGB/emojifont-touhou](https://github.com/RebeccaRGB/emojifont-touhou)，按 [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/) 使用。站点增加字标、配色选择与响应式排版。头像署名和许可随资源提供。启动器顶栏的横排「東方 Online」字标为本站品牌资源，分别提供亮暗版本。

- 主页通用操作使用 [Lucide](https://github.com/lucide-icons/lucide)，包为 lucide-react@1.65.0，采用 ISC。作品封面独立于通用图标系统。

- 站点页眉使用 `@iconify-json/material-symbols@1.2.86`，来源为 [Google Material Design Icons](https://github.com/google/material-design-icons)，采用 Apache License 2.0。内嵌图形为 `language`、`history`、`person`、`warning`；触控帮助还内嵌 `fullscreen`、`fullscreen_exit`、`help`、`screen_rotation`。
- 房间和输入控件使用 [Phosphor](https://github.com/phosphor-icons/core) 中未修改的 regular 图标，包为 `@phosphor-icons/core@2.1.1`，采用 MIT。随包图标包括 caret、copy、gear、sliders、chart、user 和 users；许可证为 `public/assets/LICENSE-Phosphor.txt`。

资源放置、Host 生成封面和发布规则见 [`ASSETS.md`](ASSETS.md)。
