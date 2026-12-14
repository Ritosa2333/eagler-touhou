# 游戏封面

[作品进度表](../../../../docs/TOUHOU_PROGRESS.md)使用 THBWiki 与作品自带卡面的游戏封面。

| 目录或文件 | 内容 |
| --- | --- |
| 当前目录中的图片 | 封面来源文件 |
| `variants/` | 已有书架选图的保留版本 |
| [`thumbnails/`](thumbnails/) | 最高 80px 的 JPEG 缩略图，表格中按 40px 显示 |
| [`sources.json`](sources.json) | 来源、文件身份、使用依据与审核状态 |

Windows 正作用 `th06`–`th20`，PC-98 用 `th01`–`th05`；小数点作省略点，如 `th075.jpg`。添加封面时同时补齐来源记录和缩略图。

## 网页封面

本目录的 `sources.json` 是来源登记入口。`book_cover` 可声明已有的书架选图或裁切框，未声明时使用该作的来源文件。已收录作品直接复用库存。

在仓库根目录运行：

```sh
python -m pip install -r launcher/requirements-ci.txt
npm --prefix launcher run artwork:covers
npm --prefix launcher run artwork:covers:check
```

现有 `prepare-host-artwork.py` 按产品目录生成最长边 640px、质量 82 的 WebP，并生成 `app/components/launcher/book-artwork.ts` 和 `book-covers/sources.json` 校验记录。这些输出由工具维护；书架、大厅和资料页共用同一登记表，单机与多人共用图片。

新增产品后运行生成命令即可接入已有素材。CI 检查来源摘要、生成结果和登记完整性，缺图或过期输出会中止发布。

封面著作权属于对应游戏权利人。来源网址与文件哈希用于追溯素材；公开使用依据按作品逐项核实，在 `sources.json` 对应条目中登记 `rights_holder`、`usage_basis`、`review_status` 和 `published_paths`。已核实的依据填写许可或授权出处，尚未核实的字段留空并将状态记为 `pending`。

当前清单的公开使用依据记为 `pending`，待核实字段为空，尚未登记的发布路径使用空数组。补齐时同时核对原图、缩略图及进度 SVG 内嵌的封面。机体立绘和语言包转载内容在各自素材记录中采用同样的核对口径。
