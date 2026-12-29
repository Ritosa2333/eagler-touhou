# 资源来源与生成

本文记录 Launcher 图像、字体的来源、Host 生成方式和发布位置。许可证见 [`THIRD_PARTY.md`](THIRD_PARTY.md)；保留随资源提供的上游许可证文件。

## 站名字标

字标源文件为提供的[定稿 SVG](https://github.com/Ritosa2333/eagler-touhou/blob/25341aa6d8862736b70a4a50e9b06ea09e33b597/launcher/public/assets/launcher-wordmark.svg)，包含字形路径、阴阳玉和镂空遮罩。顶栏沿用导出的深浅两张透明 PNG，由站内主题选择。

加载字标 `launcher-loading.svg` 复用定稿轮廓，英文为 Script MT Bold 的固定字形路径。SVG 内置旋转和两条错拍呼吸曲线，不加载额外字体；静态片段 `#still` 供减弱动效使用。

## 游戏封面

书库卡片复用已登记的原作封面。界面使用的 WebP 位于 `app/components/launcher/book-covers/`；TH01–TH04 使用原包装扫描的 960px 方形裁剪，其余封面最长边为 640px，质量为 82。同目录 `sources.json` 记录素材来源与文件的 SHA-256。Vite 将这些封面纳入前端资源图与离线缓存。封面素材不决定作品是否展示，卡片成员始终由主项目的发布目录决定。

Host 从运营者本地游戏安装目录的标题图生成 `assets/th06-card.webp`、`th07-card.webp`、`th08-card.webp`、`th09-card.webp`、`th10-card.webp` 和 `th15-card.webp`。TH11、TH20 使用 Host 封面覆盖目录中的 `th11-card.webp`、`th20-card.webp`。运营者可覆盖任意作品的封面。原作封面保存在本地游戏目录，不进入公开仓库或 Runtime Release。

Host 使用 Pillow 将提取的图片及 PNG/JPEG 覆盖图转为 WebP，质量为 55、method 为 6；WebP 覆盖图保持原格式。封面仅用于页面展示，不属于游戏资源。

PWA 图标 `pwa/icon-192.png`、`icon-512.png`、`icon-maskable-512.png` 和 `apple-touch-icon.png` 在 Host 组装时由统一站点头像生成，属于 Host 输出。

## 字体与站点标识

站点采用角色头像与 EAGLER / TOUHOU 双行矢量字标。头像由 plasticparakeet 绘制，来自 [RebeccaRGB/emojifont-touhou](https://github.com/RebeccaRGB/emojifont-touhou)，按 CC BY-NC-SA 3.0 使用。页面共用 87 个角色，莉莉白与天子各占 10%，其余角色均分 80%。同一标签页会话沿用同一角色，切换文档也不重新抽选；存储不可用时使用默认角色；脸部底线、字色与排版在资源中预先计算，页面不执行采色或尺寸测量。

站点界面使用自行托管的 Yatra One 拉丁子集和 ChillRoundGothic 界面子集：Medium 用于正文，Bold 用于标题，Heavy 用于两张主卡片标题。子集构建脚本为 `scripts/build-site-ui-fonts.mjs`；上游版本与 OFL 声明记在该脚本及生成字体旁。GNU Unifont 作为缺字时的最后回退字体。完整日文字体与 Runtime 游戏字体由本地 Host 输入或 Runtime 包提供。

浏览器标签页图标来自项目提供的[莉莉白 SVG](https://github.com/Ritosa2333/eagler-touhou/blob/25341aa6d8862736b70a4a50e9b06ea09e33b597/launcher/scripts/assets/lily-white-favicon.svg)。`scripts/build-site-icon.py` 使用 Chromium 渲染 SVG，生成多尺寸 ICO 和 PNG；Host 将 ICO 发布为 `assets/favicon.ico`，运营者可提供自定义 favicon。README 标识和安装图标沿用站点徽标资源。

游戏来源说明使用本地 Bilibili 和 GitHub SVG，来自 `@iconify-json/fa7-brands@1.2.4`（Font Awesome Brands 7.3.1）。

作品集合菜单内嵌 Material Symbols `language`、`history`、`person`、`warning`；触控帮助内嵌 `fullscreen`、`fullscreen_exit`、`help`、`screen_rotation`。资源来自 `@iconify-json/material-symbols@1.2.86`，随站点内联，不请求图标服务。

多人房间复用 `assets/launcher-background.webp`。房间控件和输入设置使用 Phosphor regular 图标，许可文件为 [`public/assets/LICENSE-Phosphor.txt`](https://github.com/Ritosa2333/eagler-touhou/blob/25341aa6d8862736b70a4a50e9b06ea09e33b597/launcher/public/assets/LICENSE-Phosphor.txt)。仓库中玩家和旁观者头像均为占位图。

## 发布范围

[`scripts/audit-publication.mjs`](https://github.com/Ritosa2333/eagler-touhou/blob/25341aa6d8862736b70a4a50e9b06ea09e33b597/launcher/scripts/audit-publication.mjs) 维护明确的源码资源允许清单。新增 `public/assets/` 文件不会自动进入公开源码包。Host 生成的原作封面保留在本地构建输出中，不进入源码发布包或不含原作资源的 Runtime Release。
