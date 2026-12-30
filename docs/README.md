# 从选择作品到结束一局

玩家在启动器里选作品、模式和设置。启动器找到对应的程序和资源，把它们交给游戏。打开游戏后，SDL 宿主从设备取输入，把画面和声音交给设备。游戏核心只需知道这一步收到了什么操作、角色和道具怎样变化。

一次启动可以连打几局。每局都有自己的进度和结果。比如两人打完第一局，第二局已经开始，上一局的录像才上传成功。这时可以完成第一份录像，不能把它记到第二局。管理这一段进度和归属的部分叫作**本局会话**。

## 游玩

[常见问题](play/faq.md) | [联机玩法](play/multiplayer.md) | [作品进度与署名](TOUHOU_PROGRESS.md)

## 理解架构

以下是三端迁移的设计与验证方法。玩家帮助讲当前版本怎样操作，设计页会指出目标与现状的差距。

| 我想知道 | 从哪里读起 |
| --- | --- |
| 参加 #343 要先读哪些图，怎样验收和汇报 | [六组必读](migration.md#各组必读)和[验收方法](design/acceptance.md) |
| 怎样从一张图追到调用关系、研究和反例 | [宿主](design/atlas-host.md)、[作品](design/atlas-game.md)、[联机](design/atlas-session.md)、[发行](design/atlas-release.md)和[复核记录](../archive/architecture-20261230/README.md) |
| 普通卡顿、快进、回滚为什么走不同的步数 | [一局游戏怎样运行](design/runtime.md) |
| 大厅断开后还能不能打，什么结果能提交 | [联机的一局怎样运行](design/netplay.md) |
| 新增一作、增加平台和替换核心各要做什么 | [把一作交付给玩家](design/delivery.md) |
| 某一作确实有哪些差异 | [作品附录](games.md) |

## 参与开发

[贡献指南](../CONTRIBUTING.md) | [六组分工与交付顺序](migration.md) | [公共组件](dev/common.md) | [测试](dev/testing.md)

| 工作 | 开发和运行 |
| --- | --- |
| 网页 | [本地联调](dev/web.md) |
| Windows 与 Android | [原生启动器](dev/native.md) |
| 服务 | [房间、中继与站点服务](dev/services.md) |
| 发行 | [自行托管](dev/self-host/SELF-HOSTING.md)与[站点发布](dev/web-release.md) |

查找某个文件、上游资料、许可和历史记录，见[文档索引](INDEX.md)。
