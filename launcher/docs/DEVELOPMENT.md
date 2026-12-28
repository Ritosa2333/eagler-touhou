# 前端与一个游戏的本地联调

前端使用 Git 和 Bun 1.4.4，工作区工具使用 Node.js 24。编译游戏还需要 Emscripten SDK；其他依赖和本地资源由该作[开发指南](../../ports/README.md)列出。

## 1. 检出启动器和 th10

```sh
git clone --filter=blob:none --sparse https://github.com/Ritosa2333/eagler-touhou.git
cd eagler-touhou
git sparse-checkout set tools
node tools/workspace.mjs select th10
bun install --cwd launcher --frozen-lockfile --ignore-scripts
```

只改页面时，把 `select th10` 换成 `select frontend`。启动器要读取部分作品的成绩和录像，工具会一起取出这些模块。后续命令从仓库根目录运行。

## 2. 运行前端

已有完整打包 Runtime 的本地预览可指定 `EAGLER_DEVELOPMENT_SITE_MANIFEST`，由正常 Site Manifest 校验器读取运营者提供的 JSON。相对地址从预览站点解析；`EAGLER_TOUHOU_NETPLAY_RELAY` 可覆盖其联机地址。该选项只供源码开发服务器使用，不修改 Host 发布输入。

```sh
bun run dev
```

打开终端显示的地址，修改页面并查看刷新结果。接下来运行游戏时，停止这个命令，使用第 4 步的集成服务器。

界面开发先查 [UI 设计与扩展](ui-controls.md) 中对应的完整模块、官方源码和组件组合，再沿通用 UI 与业务模块的边界修改。视觉与交互按同状态的亮暗、横竖屏对照验收。

界面消息与语言地址按[三语指南](paraglide-i18n.md)维护。开发、类型检查和构建共用翻译生成入口；修改词库后先运行 `bun --bun run --cwd launcher i18n:check`。

本地开发服务器的 `/__ui-audit/` 提供实时布局检测，`?page=lobby` 从大厅开始。操作页面时记录位移与尺寸变化，点击记录可查看前后位置，也可暂停、标记预期变化和导出记录。“检查当前页”同时检查输入设置对齐、弹层遮挡与浮层重复的 CSS 动效。检测页不进入发布构建。

`tests/visual/layout.html` 的“记录下一次动效”从真实操作开始逐帧检查透明度、状态和动画清理。浏览器回归使用 `npm run test:ui-motion:browser -- <开发地址>`，分别验证正常动效、站内减弱动效和系统减弱动效，覆盖亮暗与横竖屏。结果保存实际资源地址和逐帧记录；静态截图的减弱动效设置不代替正常动效验收。

返回路径使用 `npm run test:return-paths:browser -- <启用账号且提供 th07 的启动器地址>` 验证。测试拦截账号请求，覆盖手机与桌面的页面返回、抽屉和设置子页。两种减少动画设置各跑一次。测试逐帧检查个人主页进入单作时的滚动和侧栏位置，验证单作和手机机体分对照的页面返回与浏览器返回。桌面用滚轮检查书架、单机详情、游戏设置和联机大厅的侧栏位置。

页面内切换前后保持外层布局稳定，动画只作用于变化的内容区。真正进入子页时，以浏览器历史为准，并检查返回能否恢复原列表及焦点。参考 [Chrome 的页面栈](https://developer.chrome.com/docs/modern-web-guidance/guides/ui-components/stack-drill-down)和[局部切换](https://developer.chrome.com/docs/modern-web-guidance/guides/ui-behaviors/scoped-component-transitions)。

## 3. 构建并打包 TH10

先按 [TH10 开发指南](../../ports/th10/docs/DEVELOPMENT.md)准备 SDK 和字体目录，再编译普通版：

```sh
bun run build:runtime -- --game=th10 --variant=normal --emsdk=/absolute/path/to/emsdk
EAGLER_FONT_ROOT=/absolute/path/to/th10-fonts node ports/th10/portable/package-eagler.mjs
```

字体目录需要 `blend.bin` 和 `codepages.bin`。编译输出在 `ports/th10/web/artifacts/sdl3/`，打包输出在 `ports/th10/build-eagler/`。游戏数据在页面中从本地 DATA 包导入。

查看配方时，在构建命令末尾加 `--dry-run`；构建记录位于 `artifacts/validation/source-builds/`。

作品共用的 `common/formats/` 模块须在构建配方的 `sourceBuild.commonInputs` 登记。发布计划只重编声明使用该格式的作品；安装方式与音乐起播门槛属于启动器策略，不改变既有资源包。Host 与浏览器共同引用的格式通过 `src/contracts/` 纯导出和既有契约编译入口打包，不将越出前端目录的源码路径带入分发包。

## 4. 启动集成服务器

```sh
bun run build
EAGLER_DEVELOPMENT_GAMES=th10 npm start
```

打开 <http://127.0.0.1:8130/>，导入 TH10 游戏数据后启动。修改前端后重新运行 `bun run build`；修改游戏后重新编译、打包。

开发服务器按内容目录中实际完整存在的音乐文件集提供音乐选项。DATA 已准备、OGG 尚未准备时，可先使用无背景音乐模式运行游戏。

DATA、音乐和共用字体可位于工作树之外。服务器为清单明确声明的文件分配同源下载地址，独立工作树复用本机资源时无需复制素材。

PowerShell 中先用 `$env:EAGLER_FONT_ROOT='C:\path\to\fonts'` 或 `$env:EAGLER_DEVELOPMENT_GAMES='th10'` 设置相应变量，再运行该行的 `node` 或 `npm` 命令。

### 资源准备的公共入口

安装窗口和游戏内导入最终交给 [`package-acquisition.ts`](../app/services/package-acquisition.ts)，共用已安装代际、共享字体和后台音乐任务。原版格式转换由 `src/launcher/retail-package.mjs` 分派，作品差异放在转换器与产品声明中。

[`game-preparation.ts`](../app/services/game-preparation.ts) 负责启动编排和语言回退。音乐启动门槛统一由 `services/game-music-selection.ts` 的 `oggStartup` 判定，安装提示、启动下载及运行时挂载使用同一组曲目。默认等待排序后的前两首（只有一首则等待该首），产品可声明优先曲目与完整 OGG 要求；支持多人渐进音乐的声明仅豁免其多人入口。th09、th14 多人预载沿用完整曲目要求，在角色绑定前依据产品身份判定。DATA-only 可无 BGM 启动。房间标题呈现后，既有后台任务继续转换、下载并挂载余下曲目，开局复用该任务；后台进度只更新下载浮窗，房间保持就绪。主 `signal` 取消整次启动，`optionalDownloadSignal` 只跳过本次音乐与语言下载，随后按无 BGM、日文继续。必需资源仍须就绪；本次回退不改用户保存的偏好。慢速提示共用 `models/transfer.ts` 的 `isSlowDownload`，阈值为 500 KiB/s。

房间缺少游戏时，`room-preparation.ts` 请求同一个安装窗口，等待安装结果后重新读取已提交代际，再准备多人程序。关闭安装窗口后留在房间，离房使本次等待失效。房间准备不另建资源库，也不自行启动游戏。对应检查与待覆盖项见[资源导入与启动验收](../tests/README.md#资源导入与启动验收)。

单机、联机和录像共用安装窗口，直接选择所需资源，不再区分联机安装方式。th075 的各入口共用[逐文件资源](../package/README.md#th075-逐文件资源)，先安装索引和字体，再沿原生读取请求补齐资源。Runtime 通过 Host 读取 Package Store，旧 `th075MultiplayerAssets` 不再作为独立下载入口。有效的本地导入包优先使用本地资源，导入站点限制远程原版资源。

## 5. 增加作品或模式

```sh
node tools/workspace.mjs list
node tools/workspace.mjs select th10 --variant=both
```

把 `th10` 换成要联调的作品编号。在[作品目录](../../ports/README.md)找到普通版或多人版的开发指南，按该指南准备依赖、构建和打包。

th11 与 th11mp 均提供高刷新呈现设置，首次开放时默认关闭，用户主动开启后保存选择。两种入口共用 Product Catalog 的显示能力声明，高刷开关直接控制 Runtime 的显示限频，游戏逻辑保持 60 Hz。

## 6. 检查改动

```sh
npm run docs:check
bun run typecheck
bun run build
bun run test
```

游戏行为按[验收指南](../../docs/adaptation/README.md)从共享入口验证。需要核心模块、服务或真实浏览器测试时，按[测试入口](../tests/README.md)准备其输入并运行对应命令。

## th09mp 评分原型

准备一份本地 JSON 快照。`as_of` 是快照时间，`games` 的每项是 `[玩家编号, 对手编号, 对局时间, 胜方座位]`，末尾可再加双方机体编号，缺失的机体用 `null`。时间用毫秒时间戳，胜方用 `0` 或 `1`，每条已确认的双账号对局录入一次。

`profiles` 按玩家编号提供 `username`、`nickname` 和可选的公开头像缩略图 `avatar`。只导出允许公开战绩的资料。提供 `profiles` 时，榜单只列其中的玩家。

```sh
python -m pip install numpy
python launcher/tools/th09-ratings.py snapshot.json
```

启动前端开发服务器，打开 `/ui-review.html?preview=th09-ratings`。最少局数默认 10，和交手组、定级状态一起决定榜单范围。搜索可在当前榜单中定位玩家，保留其名次。常用机体按有记录的对局次数列出前三个。窄屏默认显示名次、玩家和评分，展开一行查看完整战绩。原型入口只在开发服务器启用。

播放器进入全屏即请求浏览器键盘锁，包含资源准备及 Runtime 初始化阶段。
支持 Keyboard Lock 的浏览器将短按 Esc 交给游戏，长按 Esc 保留浏览器退出全屏行为；
退出全屏释放锁。
