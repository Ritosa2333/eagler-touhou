# 开发与验收

首次参与请看[贡献指南](../CONTRIBUTING.md)。要查某作的构建步骤和验证结果，从[作品目录](../ports/README.md)进入。

| 开发任务 | 入口 |
| --- | --- |
| 启动原生游戏 | [各平台支持情况](../native/docs/platforms.md)、[原生构建](adaptation/build.md#原生构建)、[启动器](../native/README.md) |
| 调试浏览器版 | [Web 启动器联调](../launcher/docs/DEVELOPMENT.md) |
| 修改公共能力 | [源码归属](architecture/source-layout.md#共享代码归属)、[共享运行库](../common/README.md) |
| 调整设置或触控 | [设置归属](architecture/native-platforms.md#设置归属)、[局内界面](architecture/native-platforms.md#局内界面与上下文) |
| 排查联机 | [原生与浏览器互通](architecture/native-platforms.md#原生联机与浏览器互通)、[房间与连接](architecture/netplay.md) |

## 接入新作品

先用原版录像[核对单机行为](adaptation/reconstruction.md)，从启动器[安装并启动游戏](adaptation/README.md)。单机验收通过后，再[接入合作或对战](adaptation/multiplayer.md)。

## 维护已有作品

[修复已知问题](adaptation/maintenance.md#修复已知问题) | [增加或补齐能力](adaptation/maintenance.md#增加或补齐能力)

## 部署站点

[自行托管](../launcher/docs/SELF_HOSTING.md) | [正式站点部署](../launcher/docs/RELEASE.md)

[全部文档](INDEX.md)
