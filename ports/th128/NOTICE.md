# 来源、许可与分发范围

原作《妖精大戦争 ～ 東方三月精》的程序、角色、美术、文字、音乐及其他资源的权利归各原权利人。本源码仓库不随附原版程序、资源或个人数据，不授予这些内容的再分发权。

本工程没有取得 TH128 官方源码，也没有复制 TH12 的完整游戏流程。它包含独立的行为还原实现、适配的通用组件、格式研究和验证工具。行为验收范围见 README 和 docs/STATUS.md。

## 适配组件

- Eagler Touhou / Tweet-META：参考 `Ritosa2333/eagler-touhou` 固定提交 `654717ac6d7b0f9e28239e230d5c965025493434` 的 `ports/th12`。通用 ANM VM/Scene、ECL 格式/栈/调度与部分渲染方式有适配或参考。原 MIT 许可保留在 `src/animation/UPSTREAM_LICENSE.txt`、`src/ecl/UPSTREAM_LICENSE.txt` 及 `licenses/Tweet-META-MIT.txt`。本归属也覆盖参考上游 renderer 的相应部分。TH12 的注释或已知行为不自动成为 TH128 行为证明。
- TH128 replay fixer：参考 `kikones34/th128-replay-fixer` 固定提交 `595d1451edbf4a55e121d45174b877f6eb0446d5`。录像编解码研究说明位于 `docs/research/replay.md` 和 `docs/research/replay-browser.md`，MIT 许可保留在 `docs/research/replay-license.txt` 与 `licenses/kikones34-MIT.txt`。
- THPRAC 练习参数与练习 Replay 封装参考上游实现，保留 [MIT 与归属](licenses/THPRAC-MIT.txt)。借用的 Eagler Touhou 触控设置与布局保留 [改编说明](licenses/EAGLER-TOUCH-NOTICE.md)、[GPL-3.0 许可](licenses/eagler-touhou-launcher-GPL-3.0.txt)及对应源码。

- 日语文字光栅化模块基于 FreeType 团队的 FreeType 2.13.3。发布包附带 [FreeType 许可](licenses/FreeType-FTL.txt)。字体由浏览器按需读取用户授权的本机文件。

## 外部研究工具

- Touhou Toolkit：参考 `thpatch/thtk`；原研究环境使用 Windows release 12。工具二进制没有随本仓库分发。格式研究参考提交 `917a3d3858850f01276b7fb5b9327e2c24d27d5b`，不将它与 release 12 声称为同一版本。
- THPrac：早期研究参考 `touhouworldcup/thprac` 提交 `33c78d989cca8891af07b513b468d88323c4fc1e`。文档中的“THPrac 式练习辅助”用于描述测试模式；本轮六线及 EX 验收通过 WASM 核心原生接口提供持续免伤等辅助能力，未运行 Windows THPrac 或实施进程注入。

原作资源转换工具仅用于用户自己的本地资源。源码中用于解释行为的常量、地址和结构记录，不代表原版素材已获再分发许可。

## 项目许可状态

上述第三方部分继续适用各自保留的许可。当前尚未为项目自有代码选择整体许可证；不要将第三方 MIT 文本解释为对原作资源或整个仓库自动授予 MIT 许可。

## TH128 DAT归档读取

site/runtime/th128-dat.mjs依据thtk的thdat95.c、thcrypt.c、dattypes.h中THA1归档和TH128参数表实现；对应源码的BSD式条件和免责声明随文件保留。DAT与原作资源归原权利人，未包含在源码提交中。FFmpeg仅作为本机音乐转码和验证工具使用，其可执行文件未随网页Runtime或源码Git分发。
