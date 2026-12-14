# 触控字体

`touch-sc-*` 与 `touch-jp-*` 来自 Web 锁定的 `@fontsource-variable/noto-sans-sc`、`noto-sans-jp` 5.3.1，分别提供 400、600、700 字重。完整授权见同目录 OFL 文件。

在仓库根目录安装 Web 依赖及 `fonttools[woff]`，执行 `python native/tools/build-touch-fonts.py --temp <源码目录外的临时目录>`。脚本按 Web 触控、原生面板与启动器的现有三语文案选字，缺字时失败。文案增加字符后重新生成。

Flutter 与游戏触控使用这组字体，thprac 字体独立。
