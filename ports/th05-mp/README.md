# 東方怪綺談 · 原生多人版

`ports/th05-mp` 独立开发 uth05win 原生两人／三人合作，直接编译为 WebAssembly／WebGL 并接入 Eagler 房间、资源、触控、语言和存档协议。

- 公共回滚核心，8 帧纠正窗口、确认音频与原生触控重演。
- 四角色自由混选，各席独立生命、Bomb、Power，团队计分与借命救援。
- PR #143 的像素侧栏布局，血条与显示辅助由多人启动器配置。
- 原版 SE 音效，PR 原版 BGM 与“幺乐团专辑版”，日文／简体中文。
- 单人修复经目录历史合并接收，合作玩法与输入同步在本目录维护。

[多人规则与接口](docs/MULTIPLAYER.md) · [构建与开发](docs/DEVELOPMENT.md) · [适配表](ADAPTATION.md) · [单人源码](../th05/README.md) · [上游说明](README-UPSTREAM.md)

源码继承 [Goan114/uth05win-vibe](https://github.com/Goan114/uth05win-vibe)，多人规则参考 [PR #143](https://github.com/Ritosa2333/eagler-touhou/pull/143)。移植代码 © 2026-2027 Eagler Touhou 贡献者，采用 [GPLv3](LICENSE)。原版资源由使用者提供，构建与验证产物写入 `artifacts/`。
