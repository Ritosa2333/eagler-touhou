# 安装与离线使用

支持安装的浏览器可通过浏览器菜单将启动器添加为应用。用浏览器标签页也能离线游玩。两种方式都需要站点启用 App Shell，并使用 HTTPS 或浏览器信任的本机地址。

## 离线准备

1. 联网打开启动器，等待 Service Worker 安装完成。第一次访问后刷新页面，确认能打开书库。
2. 安装或导入要玩的游戏包，准备需要的语言、音乐和字体资源。
3. 联网启动一次这款游戏，确认能进入游戏。退出后断网刷新，再试一次。

启动器只按需准备选中的程序。打开书库或更新网站不会下载所有游戏。浏览器可能回收本地存储，重要的存档和录像请先导出。换浏览器、用户配置、站点地址或挂载目录后，请重新确认离线可用性。

## 更新

网站与游戏程序分别更新。网站更新下载完成后，启动器会等待当前页面的游戏退出、对话框关闭或其他操作完成，再刷新页面。其他标签页里尚未完成的操作可以继续。

单人启动先使用本机已校验的完整程序。新版本在游戏开始后后台检查，全部文件校验通过才会提示更新。正在运行的游戏继续使用原版本。本机最新一套程序缺件时，可回退到之前的完整版本。没有完整的本机程序时，需要联网下载。游戏包和存档独立保存。

联机准备需要联网核实当前程序。若房间确认的版本与站点当前版不同，或当前版本无法完整校验，请回房重新准备。下载失败或断网时，本机旧版仍可供单人使用。

## 浏览器验证

使用 Node.js 24、Bun 1.4.4 和独立 Python 环境。从 `launcher/` 运行以下命令。

```sh
bun install --frozen-lockfile --ignore-scripts
python -m pip install -r tests/requirements-browser.txt
python -m playwright install --with-deps chromium webkit firefox
bun run build
bun --bun run vitest run tests/test-runtime-launch.mjs
node tests/runtime-cache-cases.mjs
node tests/shell-handoff-cases.mjs
for browser in chromium firefox webkit; do
  python tests/browser/test-pwa-boot.py --browser="$browser" || exit 1
  python tests/browser/runtime-recovery-cases.py --browser="$browser" || exit 1
done
```

默认读取根目录的 React 构建。可用 `EAGLER_REACT_BUILD_DIRECTORY` 指定含 `client/` 的构建目录，或设 `EAGLER_PWA_TEST_TARGET=react` 在测试时为临时站点重新编译。子目录 `/nested/` 始终独立构建。

两个脚本用临时浏览器配置和本机站点，验证真实启动器、Service Worker 和合成的 JavaScript、Wasm 程序。日志会区分浏览器离线模拟与仅断开源站连接。真实游戏、设备安装、飞行模式和系统回收存储需另行实测。
