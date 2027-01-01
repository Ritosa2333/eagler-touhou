# 选择游戏

按模式选择源码目录和开发指南。表中许可证适用于各作的移植代码。原作程序、素材、字体和第三方组件各自适用原有条款。

修改普通版时，适用改动进入 MP 同步范围。日常代码在开发分支正常提交；同步维护者从对应 MP 目录历史合并普通版，再保留祖先写回总仓库。包含历史同步的 PR 使用合并提交。提交方式见[贡献指南](../CONTRIBUTING.md#普通版与-mp-怎么提交)，同步步骤见[下一次提交与同步](../docs/adaptation/port-sync.md#下一次提交与同步)。

| 游戏 | 普通版 | MP | 适配检查 | 移植代码许可 |
| --- | --- | --- | --- | --- |
| th01 | [开发](th01/README.md) | 同一源码目录 | [普通版／MP](th01/ADAPTATION.md) | [GPL-3.0-or-later](th01/LICENSE) |
| th02 | [开发](th02/README.md) | 同一源码目录 | [普通版／MP](th02/ADAPTATION.md) | [GPL-3.0-only](th02/LICENSE) |
| th03 | [开发](th03/README.md) | 同一源码目录 | [普通版／MP](th03/ADAPTATION.md) | 未指定 |
| th04 | [开发](th04/README.md) | 同一源码目录 | [普通版／MP](th04/ADAPTATION.md) | [GPLv3](th04/LICENSE) |
| th05 | [开发](th05/README.md) | [开发](th05-mp/docs/MULTIPLAYER.md) | [普通版](th05/ADAPTATION.md) / [MP](th05-mp/ADAPTATION.md) | [GPLv3](th05/LICENSE) / [MP](th05-mp/LICENSE) |
| th06 | [源码与开发](th06/README.md) | 同一源码目录，单独构建 | [普通版／MP](th06/ADAPTATION.md) | [GPLv3](th06/LICENSE) |
| th07 | [源码与开发](th07/README.md) | 同一源码目录，单独构建 | [普通版／MP](th07/ADAPTATION.md) | [CC0-1.0](th07/LICENSE) |
| th075 | [开发](th075/README.md) | [开发](th075-mp/README.md) | [普通版](th075/ADAPTATION.md) / [MP](th075-mp/ADAPTATION.md) | [MIT](th075/LICENSE) / [MP](th075-mp/LICENSE) |
| th08 | [开发](th08/README.md) | [开发](th08-mp/README.md) | [普通版](th08/ADAPTATION.md) / [MP](th08-mp/ADAPTATION.md) | [GPL-3.0-or-later](th08/LICENSE) / [MP](th08-mp/LICENSE) |
| th09 | [开发](th09/README.md) | 共用生产程序，分产品身份 | [普通版／MP](th09/ADAPTATION.md) | [GPL-3.0-or-later](th09/LICENSE) |
| th10 | [开发](th10/README.md) | [开发](th10-mp/README.md) | [普通版](th10/ADAPTATION.md) / [MP](th10-mp/ADAPTATION.md) | [GPL-3.0-or-later](th10/LICENSE) / [MP](th10-mp/LICENSE) |
| th11 | [开发](th11/README.md) | [开发](th11-mp/README.md) | [普通版](th11/ADAPTATION.md) / [MP](th11-mp/ADAPTATION.md) | [GPL-3.0-or-later](th11/LICENSE) / [MP](th11-mp/LICENSE) |
| th12 | [开发](th12/README.md) | [开发](th12-mp/README.md) | [普通版](th12/ADAPTATION.md)／[多人版](th12-mp/ADAPTATION.md) | [MIT](th12/LICENSE) / [MP](th12-mp/LICENSE) |
| th128 | [开发](th128/README.md) | [合作模式](th128-mp/README.md#房间与游戏规则) | [单机 Web](th128/ADAPTATION.md) / [MP](th128-mp/ADAPTATION.md) | [GPL-3.0-or-later](th128/LICENSE) / [MP](th128-mp/LICENSE) |
| th13 | [开发](th13/README.md) | [开发](th13-mp/README.md) | [普通版](th13/ADAPTATION.md)／[多人版](th13-mp/ADAPTATION.md) | [MIT](th13/LICENSE) / [MP](th13-mp/LICENSE) |
| th14 | [开发](../docs/adaptation/th14.md) | [开发](th14-mp/README.md) | [回滚验证](../archive/th14-rollback-20261114/README.md) | [GPL-3.0-or-later](th14/LICENSE) / [MP](th14-mp/LICENSE) |
| th143 | [开发](th143/README.md) | — | [普通版](th143/ADAPTATION.md) | 未指定 |
| th15 | [开发](th15/README.md) | [开发](th15-mp/README.md) | [普通版](th15/ADAPTATION.md) / [MP](th15-mp/ADAPTATION.md) | [MIT](th15/LICENSE) / [MP](th15-mp/LICENSE) |
| th16 | [开发](th16/README.md) | [开发](th16-mp/README.md) | [普通版](th16/ADAPTATION.md) / [MP](th16-mp/ADAPTATION.md) | [GPL-3.0-or-later](th16/LICENSE) / [MP](th16-mp/LICENSE) |
| th17 | [开发](th17/README.md) | [开发](th17-mp/README.md) | [普通版](th17/ADAPTATION.md) / [MP](th17-mp/ADAPTATION.md) | [GPL-3.0-or-later](th17/LICENSE) / [MP](th17-mp/LICENSE) |
| th19 | [开发](th19/README.md) | 同一源码目录，双人对战 | [普通版／MP](th19/ADAPTATION.md) | [GPL-3.0-or-later](th19/LICENSE) |
| th20 | [开发](th20/README.md) | — | [普通版实验适配](th20/ADAPTATION.md) | [GPL-3.0-or-later](th20/LICENSE) |
| thsss | [开发](thsss/README.md) | — | [普通版](thsss/ADAPTATION.md) | [MIT](thsss/LICENSE) |

从仓库根目录增加需要的源码：

```sh
node tools/workspace.mjs select th10 --variant=both
```

[贡献指南](../CONTRIBUTING.md) · [适配流程](../docs/adaptation/README.md) · [全系列作品进度](../docs/TOUHOU_PROGRESS.md)
