# 文档

| 你要做什么 | 从这里开始 |
| --- | --- |
| 在自己的域名开站 | [自行托管](../launcher/docs/SELF_HOSTING.md) |
| 更新官方站点 | [正式站点部署](../launcher/docs/RELEASE.md) |
| 对照原版重建并移植 | [重建与底层移植](adaptation/reconstruction.md) |
| 给游戏接入启动器 | [启动器适配](adaptation/README.md) |
| 给游戏做多人版 | [多人 Mod 接入](adaptation/multiplayer.md) |
| 修已有作品的问题 | [修复已知问题](adaptation/maintenance.md#修复已知问题) |
| 给作品增加功能 | [增加或补齐能力](adaptation/maintenance.md#增加或补齐能力) |

```mermaid
flowchart LR
    original[原作行为样本] --> port[可运行的底层移植]
    port --> launcher[接入启动器]
    launcher --> multiplayer[多人 Mod]
    launcher --> playable{按本次构建验收}
    multiplayer --> playable
    playable --> self[组装并发布自托管站]
    playable --> official[在测试站验候选，再更新官方站]
    changes[修问题或新增能力] --> playable
```

第一次检出和提交，从[贡献指南](../CONTRIBUTING.md)开始。找组件和源码目录用[工作区指南](../WORKSPACE.md)。[全部可读文档](INDEX.md)
