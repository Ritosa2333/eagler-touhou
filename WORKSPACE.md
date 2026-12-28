# 工作区

| 源码目录 | 内容与开发入口 |
| --- | --- |
| `native/` | [Flutter 原生启动器](native/README.md)与[桌面、移动宿主](native/docs/platforms.md) |
| `launcher/` | [Web 启动器与单作联调](launcher/docs/DEVELOPMENT.md) |
| `tests/` | [跨作品行为与单作样本](docs/architecture/source-layout.md#测试归属) |
| `ports/` | [各作普通版、多人版与构建入口](ports/README.md) |
| `common/` | [共享运行库、浏览器桥和协议](common/README.md) |
| `services/relay/` | [联机大厅与房间信令](services/relay/README.md) |
| `services/turn/` | [TURN 中继配置](services/turn/README.md) |
| `services/resource-router/` | [资源下载路由](services/resource-router/README.md) |
| `services/edge-home/` | [正式站点边缘分发](services/edge-home/README.md) |
| `services/telemetry/` | [服务状态与联机遥测](services/telemetry/README.md) |

## 找到正确的游戏源码

以下命令从仓库根目录运行。普通版和多人版可能共用源码，也可能分目录。先看实际路径和各自的构建配方。

```sh
node tools/workspace.mjs list
node tools/workspace.mjs paths th10 --variant=both
node tools/workspace.mjs select th10 --variant=both
```

`list` 和 `paths` 读取[目录映射](tools/ports/workspace.json)和[构建配方](tools/ports/runtime-builds.json)。`select` 将对应目录加入已有的稀疏检出，完整检出可直接查看路径。首次检出见[贡献指南](CONTRIBUTING.md)。向独立作品仓库同步时，查[来源历史](docs/history/README.md)和[普通版／多人版同步流程](docs/adaptation/port-sync.md)。

## 区分源码、输入和构建结果

| 路径 | 内容 |
| --- | --- |
| `common/core/`、`common/platform/`、`common/transport/` | [共享代码归属](docs/architecture/source-layout.md#共享代码归属)与[组件现状](common/README.md#组件位置) |
| `common/contracts/`、`common/include/eagler/` | 作品能力、跨端契约和 C++ 公开接口 |
| `common/android/` | [Android 运行库登记、构建与合包](common/android/README.md) |
| `launcher/runtime-release/`、`launcher/games/` | 从源码运行 Host 时的程序包和本地原作输入 |
| `launcher/dist/site/` | 从源码运行 Host 生成的 Hosted 站点 |
| `launcher/.cache/`、`artifacts/validation/source-builds/` | 构建缓存和源码构建记录 |
| `archive/` | 历史实验、验证和发布记录 |

SDK、子模块、字体等输入按各作开发指南准备。

## 验证改动

从[贡献指南](CONTRIBUTING.md#4-按改动范围跑检查)选择入口。游戏源码契约可运行 `npm run ports:check -- --all`。需要核对当前登记时见[适配指南](docs/adaptation/README.md)。所有组件的说明见[文档索引](docs/INDEX.md)。
