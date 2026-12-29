# Web 控件与页面手册

运行[开发服务器](web.md#本地联调)，打开 `/ui-review.html`。先在[交互手册](../../launcher/app/routes/ui-review.tsx)操作同类控件，再去真实页面查看它的上下文。手册里的房间和触控演示使用本地样本，登录、云档和实际下载仍须在对应页面验证。

## 先找已有组合

以添加一项设置为例。值来自偏好模型，设置行显示标签、控件和失败原因。切换全局和本作设置时，业务组件选择数据来源。桌面面板和手机抽屉共用内容。这样切换载体不用复制草稿，也不会在关闭抽屉时覆盖已保存的值。

| 要做什么 | 从哪里开始 | 保留什么行为 |
| --- | --- | --- |
| 提交、勾选、开关 | [业务控件](../../launcher/app/ui/controls.tsx)、[基础按钮](../../launcher/app/ui/button.tsx) | 当前状态、键盘焦点、禁用原因和有含义的无障碍名称 |
| 增加设置项 | [设置组](../../launcher/app/components/settings/SettingsGroup.tsx)、[字段](../../launcher/app/ui/field.tsx)、[选择组](../../launcher/app/ui/choice-group.tsx) | 一项设置只写入选中的作用域。未启用的本作配置仍保留 |
| 查找、筛选、切换视图 | [工具栏](../../launcher/app/ui/toolbar.tsx)、[组合输入](../../launcher/app/ui/input-group.tsx)、[页签](../../launcher/app/ui/tabs.tsx) | 窄屏把次要动作收入菜单，桌面和手机共用同一选择 |
| 选操作或确认 | [菜单](../../launcher/app/ui/action-menu.tsx)、[对话框](../../launcher/app/ui/dialog.tsx)、[确认窗口](../../launcher/app/components/ConfirmationDialog.tsx) | 取消和提交路径独立，关闭后焦点返回触发处，重复点击只提交一次 |
| 下载与加载 | [进度](../../launcher/app/ui/progress.tsx)、[骨架](../../launcher/app/ui/skeleton.tsx) | 进度来自真实任务，未知总量时保持不定进度。保留取消、重试和失败说明 |

在同类页面找不到现成组合时，先看已有控件能否增加一个变体。多个位置需要同一布局、键盘操作和反馈时，把这些共同部分收进组合。账号、房间座位、下载任务与录像定位仍由业务层持有。控件只接收显示值、状态和回调。

## 页面与焦点

[页面目录](../../launcher/app/ui/page-inventory.tsx)可以直接比较书库、大厅、游戏详情、资料和设置。改界面时沿实际入口检查相邻状态。

- **书库到详情**。桌面替换内容区，手机进入子页。使用页面返回和浏览器返回时，检查原筛选、选中项、滚动位置与键盘焦点。
- **房间到全屏**。画面尺寸和触控坐标服从游戏显示区域，周边工具栏和设置采用应用主题。检查旋转、软键盘和安全区。回到嵌入画面时，同一局游戏或录像应继续。
- **嵌套菜单**。[浮层宿主](../../launcher/app/ui/portal.ts)处理已打开的原生对话框、临时浮层和全屏播放器。把菜单直接挂到页面根节点可能使它被原生顶层遮住。分别在普通、全屏和已开对话框时试 Escape、方向键、Tab 和外部点击。

颜色和文字对比先查[主题变量](../../launcher/app/ui/tokens.css)。使用原生状态、ARIA 和控件自己的 `data-state` 表达选中、禁用与展开。触控常用操作以 44 px 命中区为基准，缩短标签前先检查换行和溢出。使用[减少动效设置](../../launcher/app/ui/use-site-reduced-motion.ts)时直接呈现终态，完成操作不应依赖某一次动画事件。

## 三语界面

1. 在[词库](../../launcher/messages/)的 `keys.json` 定义语义键、编译标识和参数。补齐 `zh-CN`、`en`、`ja` 的正文、空状态、错误提示和无障碍名称。三种语言使用相同的参数。
2. React 组件使用 [`useLocale().t`](../../launcher/app/i18n.tsx)，服务使用 `translateUi(locale, key, params)`。诊断日志保留原始错误，界面把已识别的错误翻译给用户。
3. 帮助正文先改[发布原文](../play/)，在 `launcher/` 运行 `bun run build:content`，核对中文生成内容和翻译。再运行 `bun run i18n:compile`、`bun run i18n:check`、`bun run typecheck` 和 `bun run build:launcher`。编译产物由工具管理。

中文主页是 `/`，英文是 `/en.html`，日语是 `/ja.html`。共用页面用 `lang` 传递语言。切换时保留当前作品、房间、其他查询参数和片段，刷新后检查偏好。显式链接只影响当前页面。游戏内的翻译另走[语言资源包](web.md#语言包和字体)。

## 图片与来源

[封面登记](../../launcher/docs/assets/game-covers/sources.json)记录来源、摘要、使用依据和审核状态。书架可指定独立裁切。新增封面时准备原图和[进度表](../TOUHOU_PROGRESS.md)用的[缩略图](../../launcher/docs/assets/game-covers/thumbnails/)。著作权人、许可依据、审核状态与实际发布路径分别记录。权限未核实的素材保留 `pending`。

从仓库根目录运行以下命令。核对书架、大厅和资料页使用同一作品的图片，以及进度图中嵌入的封面。生成的图片及登记文件不要分开手改。

```sh
python -m pip install -r launcher/requirements-ci.txt
npm --prefix launcher run artwork:covers
npm --prefix launcher run artwork:covers:check
```

字标、图标、字体与源文件归属见随包的[资源说明](../../launcher/ASSETS.md)和[第三方许可](../../launcher/THIRD_PARTY.md)。

## 验证一次实际交互

用 `/__ui-audit/?page=lobby` 记录布局变化。比较亮暗主题、横竖屏、长文本、键盘和触控。在 `launcher/` 可按场景选下列检查。

| 命令 | 看什么 |
| --- | --- |
| `bun run test:ui-handbook:browser` | 已构建的手册里操作实际房间控件，覆盖多席位和窄屏 |
| `npm run test:ui-motion:browser -- <开发地址>` | 逐帧检查普通动效、站内减少动效和系统减少动效，关闭后不残留遮罩 |
| `npm run test:return-paths:browser -- <启用账号并提供 th07 的地址>` | 子页返回、抽屉关闭、列表滚动与焦点恢复 |

[早期设计研究](https://github.com/Ritosa2333/eagler-touhou/blob/25341aa6d8862736b70a4a50e9b06ea09e33b597/launcher/docs/ui-controls.md)保留参考实现及当时的设想。当前可复用的控件以上面的交互手册和实际页面为准。
