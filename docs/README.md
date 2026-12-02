# 开发与验收

## 接入新作品

```mermaid
flowchart LR
    original[原版游戏] --> port[重建与底层移植]
    port -->|逻辑与画面对照通过| launcher[接入启动器]
    launcher -->|单机适配验收通过| multiplayer[多人 Mod]
```

1. **手上有原版游戏。** 重建单机版，用原版 Replay 对照逻辑和画面。[重建与底层移植](adaptation/reconstruction.md)
2. **单机版已通过原版对照。** 从启动器安装并启动，验收本作的输入、存档、Replay 等适用功能。[接入启动器](adaptation/README.md)
3. **单机版已通过启动器验收。** 接入合作或对战，验证开局同步、重开、Replay 和旁观。[制作多人 Mod](adaptation/multiplayer.md)

## 维护已有作品

- **修 Bug。** 用最短输入复现，修复后重跑原场景和受影响的适配项。[修复已知问题](adaptation/maintenance.md#修复已知问题)
- **补功能。** 例如让游戏支持启动器改键，先查这一能力的接入和验收要求。[增加或补齐能力](adaptation/maintenance.md#增加或补齐能力)
- **原生多平台。** 各作使用同一套宿主约定和验收标准。[原生适配入口](architecture/native-platforms.md)

## 部署站点

- **自己搭站。** 准备原作资源，从源码组装站点，按需启用联机服务。[自行托管](../launcher/docs/SELF_HOSTING.md)
- **更新官方站。** 在测试站验收候选、确认回退路径，再切换线上版本。[正式站点部署](../launcher/docs/RELEASE.md)

[全部文档](INDEX.md)
