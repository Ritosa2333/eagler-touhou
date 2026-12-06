# 选择游戏

每个源码目录都有开发指南和适配表。先按模式选择目录，再执行本作命令。

修改普通版时，适用改动进入 MP 同步范围。日常代码在开发分支正常提交；同步维护者从对应 MP 目录历史合并普通版，再保留祖先写回总仓库。包含历史同步的 PR 使用合并提交。提交方式见[贡献指南](../CONTRIBUTING.md#普通版与-mp-怎么提交)，同步步骤见[下一次提交与同步](../docs/adaptation/port-sync.md#下一次提交与同步)。

| 游戏 | 普通版 | MP | 适配检查 |
| --- | --- | --- | --- |
| th01 | [开发](th01/README.md) | 同一源码目录 | [普通版／MP](th01/ADAPTATION.md) |
| th02 | [开发](th02/README.md) | 同一源码目录 | [普通版／MP](th02/ADAPTATION.md) |
| th03 | [开发](th03/README.md) | 同一源码目录 | [普通版／MP](th03/ADAPTATION.md) |
| th04 | [开发](th04/README.md) | 同一源码目录 | [普通版／MP](th04/ADAPTATION.md) |
| th05 | [开发](th05/README.md) | [开发](th05-mp/docs/MULTIPLAYER.md) | [普通版](th05/ADAPTATION.md) · [MP](th05-mp/ADAPTATION.md) |
| th06 | [源码与开发](th06/README.md) | 同一源码目录，单独构建 | [普通版／MP](th06/ADAPTATION.md) |
| th07 | [源码与开发](th07/README.md) | 同一源码目录，单独构建 | [普通版／MP](th07/ADAPTATION.md) |
| th075 | [开发](th075/README.md) | [开发](th075-mp/README.md) | [普通版](th075/ADAPTATION.md) · [MP](th075-mp/ADAPTATION.md) |
| th08 | [开发](th08/README.md) | [开发](th08-mp/README.md) | [普通版](th08/ADAPTATION.md) · [MP](th08-mp/ADAPTATION.md) |
| th09 | [开发](th09/README.md) | 共用生产程序，分产品身份 | [普通版／MP](th09/ADAPTATION.md) |
| th10 | [开发](th10/README.md) | [开发](th10-mp/README.md) | [普通版](th10/ADAPTATION.md) · [MP](th10-mp/ADAPTATION.md) |
| th11 | [开发](th11/README.md) | [开发](th11-mp/README.md) | [普通版](th11/ADAPTATION.md) · [MP](th11-mp/ADAPTATION.md) |
| th12 | [开发](th12/README.md) | [开发](th12-mp/README.md) | [普通版](th12/ADAPTATION.md)／[多人版](th12-mp/ADAPTATION.md) |
| th128 | [开发](th128/README.md) | [合作模式](th128-mp/README.md#房间与游戏规则) | [单机 Web](th128/ADAPTATION.md) · [MP](th128-mp/ADAPTATION.md) |
| th13 | [开发](th13/README.md) | [开发](th13-mp/README.md) | [普通版](th13/ADAPTATION.md)／[多人版](th13-mp/ADAPTATION.md) |
| th14 | [开发](../docs/adaptation/th14.md) | [开发](th14-mp/README.md) | [回滚验证](../archive/th14-rollback-20261114/README.md) |
| th15 | [开发](th15/README.md) | [开发](th15-mp/README.md) | [普通版](th15/ADAPTATION.md) · [MP](th15-mp/ADAPTATION.md) |
| th17 | [开发](th17/README.md) | [开发](th17-mp/README.md) | [普通版](th17/ADAPTATION.md) · [MP](th17-mp/ADAPTATION.md) |
| th16 | [开发](th16/README.md) | — | [普通版](th16/ADAPTATION.md) |
| th19 | [开发](th19/README.md) | 同一源码目录，双人对战 | [普通版／MP](th19/ADAPTATION.md) |
| th20 | [开发](th20/README.md) | — | [普通版实验适配](th20/ADAPTATION.md) |
| thsss | [开发](thsss/README.md) | — | [普通版](thsss/ADAPTATION.md) |
| thkkd · 東方海恵堂 | [开发](thkkd/docs/DEVELOPMENT.md) | [开发](thkkd-mp/docs/DEVELOPMENT.md) | [单机](thkkd/ADAPTATION.md) · [MP](thkkd-mp/ADAPTATION.md) |

从仓库根目录增加需要的源码：

```sh
node tools/workspace.mjs select th10 --variant=both
```

[贡献指南](../CONTRIBUTING.md) · [适配流程](../docs/adaptation/README.md) · [全系列作品进度](../docs/TOUHOU_PROGRESS.md)
