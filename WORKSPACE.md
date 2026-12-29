# 工作区

[架构与开发入口](docs/README.md) | [检出和运行](CONTRIBUTING.md) | [构建与交付](docs/design/delivery.md)

| 源码目录 | 负责的部分 |
| --- | --- |
| `ports/` | 各作核心和接入代码。用 `node tools/workspace.mjs paths th10 --variant=both` 查普通与多人版实际路径 |
| `common/` | [共享运行库、平台接线与协议](docs/dev/common.md) |
| `tests/` | [游戏行为与跨作品样本](docs/dev/testing.md) |
| `native/`、`launcher/` | [原生启动器](docs/dev/native.md)与 [Web 启动器](docs/dev/web.md) |
| `services/` | [大厅、信令、中继和站点服务](docs/dev/services.md) |
| `archive/` | 带版本的历史证据。现行规则见 [docs](docs/README.md) |

`launcher/runtime-release/` 和 `launcher/games/` 提供本地程序与资源。站点输出在 `launcher/dist/site/`，构建缓存和源码构建记录在 `launcher/.cache/` 与 `artifacts/validation/source-builds/`。
