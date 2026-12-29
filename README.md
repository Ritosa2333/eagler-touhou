<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="launcher/public/assets/launcher-wordmark-dark.png">
    <img src="launcher/public/assets/launcher-wordmark-light.png" alt="東方 Online" width="312">
  </picture>
</p>

<div>
  <p>
    <a href="https://touhouonline.com/"><img src="https://img.shields.io/badge/%E5%9C%A8%E7%BA%BF%E6%B8%B8%E7%8E%A9-%E5%85%A5%E5%8F%A3-E5322D?style=flat-square" alt="在线游玩入口"></a>
    <a href="https://discord.gg/HwVz9ZTSF"><img src="https://img.shields.io/badge/Discord-5865F2?style=flat-square&amp;logo=discord&amp;logoColor=white" alt="Discord"></a>
    <a href="https://qm.qq.com/q/eeUrxIltug?from=tim"><img src="launcher/docs/assets/qq-badge.svg" alt="QQ Group 1124121427"></a>
    <img src="https://img.shields.io/badge/Chromium-%E2%89%A5108-4285F4?style=flat-square&amp;logo=googlechrome&amp;logoColor=white" alt="Chromium >=108">
  </p>
  <p>简体中文 | <a href="README.en.md">English</a></p>
</div>

## 导言

Eagler Touhou 是一个**重建**（主要是行为还原）、**移植**、**增强**東方游戏，并在此基础上**制作多人 Mod** 的项目。

本仓库是一个 monorepo，主要由[移植的游戏](ports/)和[启动器](launcher/)，以及一些联机服务和测试模块组成。

[在线游玩](https://touhouonline.com/) | [常见问题](docs/play/faq.md) | [联机玩法](docs/play/multiplayer.md)

本分支正在把游戏迁到 Web、Windows 和 Android。原生端按作品和模式接入，见[运行条件](docs/dev/native.md)与[兼容性复验](docs/dev/native.md#兼容性复验)。

## 适配情况

[![各作品的还原、移植、Web 适配和多人联机进度](docs/touhou-progress.svg)](docs/TOUHOU_PROGRESS.md)

生成自[游戏还原和适配总进度表](docs/TOUHOU_PROGRESS.md)。

如果您已经着手做某作了，直接提交修改表格的 Issue 或 PR。记得重新生成这张图。

如果您对原作逆向或原作/东二适配感兴趣，欢迎加入我们的 [Discord](https://discord.gg/HwVz9ZTSF) 或 [QQ 群](https://qm.qq.com/q/eeUrxIltug?from=tim)！

## 参与开发

**[贡献指南](CONTRIBUTING.md)**

接入新作品、修复问题或补齐功能时，查[开发与验收](docs/README.md)。

## 自行托管

> [!WARNING]
> 账号服务端及其 `/api/` 的实现是闭源的。\
> 不过，即使关闭账号功能，您自行搭建的站点也完全可以支持多人游戏。

[从源码组装自己的站点](docs/dev/self-host/SELF-HOSTING.md) | [更新官方站点](docs/dev/web-release.md)

## 许可证

| 组件 | 许可证或声明 |
| --- | --- |
| 启动器 | [GPL-3.0-or-later](launcher/LICENSE) |
| 各作移植源码 | 以[对应作品目录](ports/)的许可声明为准。 |
| 共享 C++ 运行库 | [MIT](common/LICENSE) |
| 共享协议与契约 | [GPL-3.0-or-later](common/contracts/LICENSE) |
| 后端服务 | [Relay](services/relay/LICENSE)、[资源路由](services/resource-router/package.json)、[遥测](services/telemetry/LICENSE)、[TURN 配置工具](services/turn/LICENSE) |
| 第三方依赖与素材 | [第三方许可](launcher/THIRD_PARTY.md) ｜ [素材归属](launcher/ASSETS.md) ｜ [Unifont](launcher/public/assets/fonts/OFL-Unifont.txt) |

## 星标历史

[![Star History Chart](https://api.star-history.com/chart?repos=Ritosa2333/eagler-touhou&type=date&legend=top-left)](https://www.star-history.com/?repos=Ritosa2333%2Feagler-touhou&type=date&legend=top-left)
