# 选择游戏

按模式选择源码目录和开发指南。执行本作命令后，按[验收指南](../docs/adaptation/README.md)核对共享入口和作品行为。

[普通版与 MP 怎么提交](../CONTRIBUTING.md#普通版与-mp-怎么提交) | [接收普通版修复](../docs/adaptation/port-sync.md#下一次提交与同步)

| 游戏 | 普通版 | MP |
| --- | --- | --- |
| th01 | [开发](th01/README.md) | 同一源码目录 |
| th02 | [开发](th02/README.md) | 同一源码目录 |
| th03 | [开发](th03/README.md) | 同一源码目录 |
| th04 | [开发](th04/README.md) | 同一源码目录 |
| th05 | [开发](th05/README.md) | [开发](th05-mp/docs/MULTIPLAYER.md) |
| th06 | [源码与开发](th06/README.md) | 同一源码目录，单独构建 |
| th07 | [源码与开发](th07/README.md) | 同一源码目录，单独构建 |
| th075 | [开发](th075/README.md) | [开发](th075-mp/README.md) |
| th08 | [开发](th08/README.md) | [开发](th08-mp/README.md) |
| th09 | [开发](th09/README.md) | 共用生产程序，分产品身份 |
| th10 | [开发](th10/README.md) | [开发](th10-mp/README.md) |
| th11 | [开发](th11/README.md) | [开发](th11-mp/README.md) |
| th12 | [开发](th12/README.md) | [开发](th12-mp/README.md) |
| th128 | [开发](th128/README.md) | [合作模式](th128-mp/README.md#房间与游戏规则) |
| th13 | [开发](th13/README.md) | [开发](th13-mp/README.md) |
| th14 | [开发](../docs/adaptation/th14.md) | [开发](th14-mp/README.md) · [回滚验证](../archive/th14-rollback-20261114/README.md) |
| th15 | [开发](th15/README.md) | [开发](th15-mp/README.md) |
| th17 | [开发](th17/README.md) | [开发](th17-mp/README.md) |
| th16 | [开发](th16/README.md) | — |
| th19 | [开发](th19/README.md) | 同一源码目录，双人对战 |
| th20 | [开发](th20/README.md) | — |
| thsss | [开发](thsss/README.md) | — |

以 th10 为例，在仓库根目录检出两版源码。

```sh
node tools/workspace.mjs select th10 --variant=both
```

[适配流程](../docs/adaptation/README.md) | [全系列作品进度](../docs/TOUHOU_PROGRESS.md)
