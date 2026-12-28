# TH155 本地测试入口

只在测试版中显示。玩家在共享启动器选择《東方憑依華》，点击安装游戏，导入自己持有的 1.21b 原版 ZIP。安装完成后可从游戏库再次启动。ZIP 必须在同一目录中包含 th155.exe、th155.pak、th155b.pak。原 EXE 只核对版本。压缩包中的设置、录像、存档和日志不会导入。音乐来自两份 PAK。启动器无此作品的下载入口。

## 开发预览

TH155 在独立仓库构建。主站产品目录设为 `buildOptIn: true`，默认构建不包含 TH155。下方预览服务显式加载已构建的 `managed` 目录，无需在主站工作区配置 TH155 源码路径。

按 [TH155 运行时 `67f29e4` 的构建说明](https://github.com/Fairy-Oracle-Sanctuary/th155/blob/67f29e4919acfa416ca1fa21855bb5e3a37061f8/th155_native/web/README.md) 编译 WebGL 版并生成 `layout.gz`。用本工作树的 `common/fonts` 打包，旁边的 `launcher/package/stored-zip.mjs` 是共享 ZIP 读取器。升级时整体替换 `managed` 目录，已导入的 1.21b 数据和简体中文包可以继续使用。下面的命令在已有两份工作树和已安装主站依赖时执行。开发预览只绑定本机。

~~~powershell
# 终端一，在主站 launcher 目录
$site = (Resolve-Path ..).Path
$native = 'F:\CODE\th155\th155_native'
python "$native\web\package.py" --fonts "$site\common\fonts" --managed --out "$native\build\web\managed"
node scripts/preview-th155.mjs "$native\build\web\managed"

# 终端二，同样在 launcher 目录
$env:EAGLER_UI_SERVER_ORIGIN = 'http://127.0.0.1:5186'
$env:EAGLER_REACT_APP_SHELL = 'disabled'
node scripts/compile-i18n.mjs
node node_modules/@react-router/dev/bin.cjs dev --host 127.0.0.1 --port 5185 --strictPort
~~~

在普通 Edge 窗口打开 [本机测试页](http://127.0.0.1:5185/?test&game=th155)。首次安装时需要临时解压空间和约 1.15 GB 站点存储。隐私窗口可能报 QuotaExceededError。更换端口或浏览器配置会使用另一份存储。勿在正式站部署本地预览服务器。

## 发布边界和验收

- 将 managed 目录中的程序文件与主站目录声明同步。测试适配器通过主站同源 runtime/th155/ 下的模块读取版本表，layout.gz 应保留原始压缩字节。在采用不可变发布目录的环境中要同步调整入口解析并再次验证。禁止上传原版压缩包、EXE、PAK、原生资源库或个人配置。
- 共享安装服务写入单个本地数据对象。顺序为 th155.pak 然后 th155b.pak，合计 1,146,031,631 字节。运行时按固定版本的边界拆成两个 Blob 视图。大 Blob 使用分块 SHA-256。取消、错误包或重试应保留已安装的版本。
- 从共享入口验收单 ZIP 导入、取消再试、重复导入、开始游戏、键盘菜单和对战、设置中退出游戏、文件管理下的 score.dat 与 system.dat、再次启动。
- 浏览器需支持 WebAssembly SIMD、OffscreenCanvas、WebGL 2、IndexedDB 和 Web Audio。S3TC 为可选扩展。支持时直接上传压缩纹理，缺少扩展时由 WASM 将 BC1、BC2 和 BC3 解码为 RGBA8 后上传，显存占用会增加。
- 当前只验证本地测试入口。正式发布、联机和真实设备兼容性不在本次验收范围。

## 独立简中包

在 TH155 工程按 th155_native/web/README.md 生成 build/web/th155-zh-hans.zip，放在 managed 旁边，再启动 preview-th155.mjs。没有 ZIP 时仍可按原版启动。预览服务只在启动时读取包和计算 SHA-256，更新包后需要重启该服务并刷新主站。

1. 通过共享安装界面导入玩家自己的 th155.zip。默认保留原版。
2. 在「文件管理 → 游戏资源管理」勾选「中文（简体）」并点「下载」。勾选的是可选包。「导入」仍只接受游戏本体。
3. 下载成功后由共享队列更新偏好。「游戏设置 → 游戏语言」可切换简体中文或日本語(原版)，下次启动生效。缓存按 SHA-256 区分，复用时无需重新下载语言包。
4. 中断下载应保留原有选择与游戏数据。重试后核对 configure 的 language 和 runtimePack，以及选人图和剧情。可屏蔽 /thcrap/ 后重启，检查缓存命中。单独验证语言包缓存并不代表整个站点可离线访问。

测试站需同步 runtimeAssets、/thcrap/th155/lang_zh-hans.zip 和 site-manifest 的 languageOptions 与 languages。版本为 th155-1.21b-zh-1，文件大小和 SHA-256 按实际 ZIP 生成，参考 scripts/preview-th155.mjs。游戏仍为 gameDataImportOnly。保留包内译者署名、许可和字体授权，公开部署前核对汉化图的使用范围。不要上传游戏、上游缓存或字体构建目录。
