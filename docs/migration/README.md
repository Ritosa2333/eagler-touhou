# Monorepo 迁移记录

| 文件 | 内容 |
| --- | --- |
| [import-sources.json](import-sources.json) | 原仓库、分支与导入提交 |
| [move-sources-20261018.json](move-sources-20261018.json) | 搬迁时采用的来源 |
| [refresh-20261018.json](refresh-20261018.json) | 搬迁前刷新记录 |
| [th08-mp-refresh-20261018.json](th08-mp-refresh-20261018.json) | th08 MP 刷新来源 |
| [publication-review-20261018.json](publication-review-20261018.json) | 发布审阅记录 |
| [reviewed-source-assets.json](reviewed-source-assets.json) | 已记录的源码素材身份 |
| [stb-vorbis-provenance.json](stb-vorbis-provenance.json) | stb_vorbis 来源 |
| [th05-eagler-20261101.json](th05-eagler-20261101.json) | uth05win 源码父链与 PR #143 音频身份 |
| [th12-eagler-20261020.json](th12-eagler-20261020.json) | th12 导入身份与子树基点 |
| [th12-subtree-20261024.md](th12-subtree-20261024.md) | th12 子树继承与独立导出 |
| [th143.md](th143.md) | TH143 单机移植、共享启动器与开发交付来源 |
| [th19-eagler-20261104.json](th19-eagler-20261104.json) | TH19 本地源码来源、普通版与双人对战接入 |
| [th17-eagler-20261030.json](th17-eagler-20261030.json) | TH17 开发交付选择性迁移与逐文件来源 |
| [thsss-eagler-20261122.json](thsss-eagler-20261122.json) | thsss 导入身份与子树基点 |
| [thsss-subtree-20261122.md](thsss-subtree-20261122.md) | thsss 子树继承与独立导出 |
| [thkkd-file-import-20261126.md](thkkd-file-import-20261126.md) | thkkd 单机文件导入与来源基线 |
| [thkkd-multiplayer-local.md](thkkd-multiplayer-local.md) | thkkd 多人派生与同步基线 |
| [thkkd-eagler-20261206.json](thkkd-eagler-20261206.json) | thkkd 开发交付快照与逐文件来源清单 |
| [thkkdmp-eagler-20261206.json](thkkdmp-eagler-20261206.json) | thkkdmp 联机开发交付快照与逐文件来源清单 |

搬迁当时的验收原文见[旧文档去向表](../history/INDEX.md)。继续开发使用[工作区说明](../../WORKSPACE.md)与各组件开发指南。

`Source history` 核对原仓库提交、子树连接点和新作品的来源登记，新增或更新连接时导出对应目录。运行 `python tools/ports/check-history.py --base <目标分支>` 可完整复核所有登记子树。单作校验和回推命令见[各作源码检查](../../tools/ports/README.md)。

没有 Git 元数据的开发交付使用 `source-snapshot/1` 登记，原交付 `FILE-SHA256.json` 与自身 SHA-256 固定来源。来源检查核对每个导入项的原始校验值、当前源码／归档归属及登记保留；后续适配沿 monorepo 的本作目录历史维护。
