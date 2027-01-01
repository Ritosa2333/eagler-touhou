<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="launcher/public/assets/launcher-wordmark-dark.png">
    <img src="launcher/public/assets/launcher-wordmark-light.png" alt="Touhou Online" width="312">
  </picture>
</p>

<div>
  <p>
    <a href="launcher/README.en.md"><img src="https://img.shields.io/badge/Play-Online-E5322D?style=flat-square" alt="Play online"></a>
    <a href="https://discord.gg/D9HnWx4t86"><img src="https://img.shields.io/badge/Discord-5865F2?style=flat-square&amp;logo=discord&amp;logoColor=white" alt="Discord"></a>
    <a href="https://qm.qq.com/q/eeUrxIltug?from=tim"><img src="launcher/docs/assets/qq-badge.svg" alt="QQ Group 1124121427"></a>
    <img src="https://img.shields.io/badge/Chromium-%E2%89%A5108-4285F4?style=flat-square&amp;logo=googlechrome&amp;logoColor=white" alt="Chromium >=108">
  </p>
  <p><a href="README.md">简体中文</a> | English</p>
</div>

## Overview

Eagler Touhou **reconstructs**, **ports**, and **enhances** Touhou games and **builds multiplayer mods** for them. Reconstruction focuses on reproducing the original game behavior.

This monorepo contains the [game ports](ports/), the [launcher](launcher/README.en.md), multiplayer services, and testing tools.

> [!WARNING]
> The games currently run on the Web. We plan to support Windows, Linux, macOS, Android, iOS, and HarmonyOS natively, with ChromeOS also under consideration.

## Adaptation Progress

[![Progress on reconstruction, porting, enhancements, and multiplayer](docs/touhou-progress.svg)](docs/TOUHOU_PROGRESS.md)

The chart is generated from the [game reconstruction and adaptation progress table](docs/TOUHOU_PROGRESS.md).

If you've started working on a title, open an issue or pull request to update the table. Regenerate the chart when you change the table.

If you're interested in reverse engineering or adapting official Touhou games and fangames, join us on [Discord](https://discord.gg/D9HnWx4t86) or [QQ](https://qm.qq.com/q/eeUrxIltug?from=tim).

## Contributing

**[Contribution guide](CONTRIBUTING.md)**

When adding a title, fixing a bug, or adding a feature, see the [development and verification guides](docs/README.md). These guides are in Chinese.

## Self-hosting

> [!WARNING]
> The account server and its `/api/` implementation are closed source.\
> Self-hosted sites can run multiplayer with accounts disabled.

[Build your own site from source](launcher/docs/SELF_HOSTING.md) | [Update the official site](launcher/docs/RELEASE.md)

## Licenses

| Component | License or notice |
| --- | --- |
| Launcher | [GPL-3.0-or-later](launcher/LICENSE) |
| Game ports | See [licenses by game and mode](ports/README.md). No project license is specified for th03 or th143. |
| Shared C++ library | [MIT](common/LICENSE) |
| Shared protocols and contracts | [GPL-3.0-or-later](common/contracts/LICENSE) |
| Backend services | [Relay](services/relay/LICENSE), [resource router](services/resource-router/package.json), [telemetry](services/telemetry/LICENSE), [TURN configuration tool](services/turn/LICENSE) |
| Third-party dependencies and assets | [Third-party licenses](launcher/THIRD_PARTY.md) ｜ [Asset credits](launcher/ASSETS.md) ｜ [Unifont license](launcher/public/assets/fonts/OFL-Unifont.txt) |

## Star History

[![Star History Chart](https://api.star-history.com/chart?repos=Ritosa2333/eagler-touhou&type=date&legend=top-left)](https://www.star-history.com/?repos=Ritosa2333%2Feagler-touhou&type=date&legend=top-left)
