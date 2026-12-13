# TH155 本地测试入口

只在测试版中显示。玩家在共享启动器选择《東方憑依華》，点击安装游戏，导入自己持有的 1.21b 原版 ZIP。安装完成后可从游戏库再次启动。ZIP 必须在同一目录中包含 th155.exe、th155.pak、th155b.pak。原 EXE 只核对版本。压缩包中的设置、录像、存档和日志不会导入。音乐来自两份 PAK。启动器无此作品的下载入口。

## 开发预览

先按 TH155 工程的 th155_native/web/README.md 编译 WebGL 版并生成 layout.gz。用本工作树的 common/fonts 打包，旁边的 launcher/package/stored-zip.mjs 是共享 ZIP 读取器。下面的命令在已有两份工作树和已安装主站依赖时执行。开发预览只绑定本机。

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
- 从共享入口验收单 ZIP 导入、取消再试、重复导入、开始游戏、键盘菜单和对战、设置中退出游戏、文件管理下的 score.dat 与 system.dat、再次启动。浏览器必须支持 WebAssembly SIMD、WebGL 2 与 S3TC。
- 当前只验证本地测试入口。正式发布、联机和真实设备兼容性不在本次验收范围。
