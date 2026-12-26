# shadcn/ui 源码研究与控件索引

研究范围为 2026-10-30 的固定源码与当时的线上布局样例。当前组件与主题见[启动器设计系统](../../launcher/docs/ui-controls.md)。

## 1. 官方源码基线

研究基线：[shadcn/ui 固定提交](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/README.md)，提交 b8d7baa15b1dca5716f13153e63795fc3d741f6b，日期 2026-10-30。源码链接固定到该提交，线上页面用于观察实际呈现。

| 资源 | 完整源码入口 | 用途 |
| --- | --- | --- |
| 源码与生成流程 | [apps/v4/registry/README.md](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/README.md) | 区分手写源、风格定义和生成产物 |
| Radix 基础控件 | [apps/v4/registry/bases/radix/ui/](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui) | 63 个控件源文件，排除注册表 |
| Radix 功能块 | [apps/v4/registry/bases/radix/blocks/](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks) | 27 个功能块目录，另有 3 个预览目录 |
| 图表示例 | [apps/v4/registry/new-york-v4/charts/](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts) | 70 个示例源文件，排除注册表 |
| 完整示例页 | [apps/v4/app/(app)/examples/](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/app/(app)/examples) | Dashboard、Tasks、Authentication 等页面 |
| 基础交互选择 | [apps/v4/registry/bases.ts](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases.ts) | Radix、Base UI、React Aria 的登记 |
| 视觉风格 | [apps/v4/registry/styles.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/styles.tsx) | 风格与交互底座独立配置 |
| 主题 | [apps/v4/registry/themes.ts](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/themes.ts) | 成对的亮暗语义颜色 |

目录数量只描述这份基线。下文精读与启动器有关的实现，完整文件索引置于文末。

官方当前的 Radix 源模板使用 cn-* 类名和图标占位符，再与风格文件生成可安装组件。new-york-v4 是另一套直接维护的旧注册表。应用接入时应选择一套生成后的组件与风格，业务代码统一从本地 UI 层导入。源码研究不要求复制官网的构建系统。

## 2. 源码观察 | 精致来自哪些组合

| 设计方法 | 官方实现 | 对启动器的用途 |
| --- | --- | --- |
| 外观与尺寸独立 | [Button](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/button.tsx) 的 variant 与 size 分开，asChild 复用真实链接或触发器 | 主次操作、图标操作和紧凑工具栏可共享按钮行为 |
| 用部件组合容器 | [Card](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/card.tsx) 拆分 Header、Title、Action、Content、Footer | 房间、资料和导入面板按内容组合，不强制每块都带副标题 |
| 设置按容器重排 | [Field](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/field.tsx) 提供 FieldGroup、Content、Label、Error，并支持容器查询 | 同一个字段放进侧栏、弹窗或整页时自行重排 |
| 一个输入组合只有一个边框 | [InputGroup](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/input-group.tsx) 区分输入、附加图标和操作区域 | 搜索与路径输入共享焦点和错误外观，消除双边框 |
| 同组控件共同处理边界 | [ButtonGroup](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/button-group.tsx) 处理相邻圆角、边框和焦点层级 | 并列选项由组定义密度与边界，避免每项自行修饰 |
| 相同语义有明确的视觉变体 | [Tabs](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/tabs.tsx) 在同一组件内提供默认与线形样式 | 一级栏目与工具视图可有不同外观，但同一组内一致 |
| 弹层由交互部件构成 | [Dialog](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/dialog.tsx) 组合 Root、Trigger、Portal、Overlay、Content、Title、Close | 通用弹窗共享焦点、关闭、标题关联与层级 |
| 同一表单适配不同载体 | [DrawerDialogDemo](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/examples/radix/drawer-dialog.tsx) 复用 ProfileForm | 桌面弹窗与手机抽屉共享业务内容与保存入口 |
| 导航只共享必要状态 | [Sidebar](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/sidebar.tsx) 用局部 Provider 管理展开和手机开关，支持外部控制 | 统一应用导航，不把所有临时状态提升到全局 |
| 空状态也有组合结构 | [Empty](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/empty.tsx) 将标题、内容、媒体与操作拆开 | 无录像、无房间、无搜索结果按实际原因提供操作 |
| 图表的业务含义集中配置 | [Chart](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/chart.tsx) 的配置连接系列名、颜色、图标和提示 | 生涯统计共享图例含义，后续增加统计维度可扩展 |

### 页面组合

[apps/v4/registry/bases/radix/blocks/dashboard-01/page.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/dashboard-01/page.tsx) 只组织侧栏、页头、数据区和表格。导航分组、图表和表格分别维护自己的组合。

~~~mermaid
flowchart TD
  Page["页面 | 内容与入口"] --> Shell["布局 | 导航与主内容"]
  Shell --> Toolbar["工具栏 | 搜索、筛选、主操作"]
  Shell --> Feature["业务模块 | 列表、表单、播放器"]
  Feature --> Pattern["组合 | FieldGroup、Item、Dialog"]
  Pattern --> Control["控件 | Button、Input、Select"]
  Control --> Primitive["Radix | 键盘、焦点、交互状态"]
  Tokens["视觉变量 | 颜色、尺寸、排版、动效"] --> Control
  Tokens --> Pattern
~~~

Tasks 的 [DataTable](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/app/(app)/examples/tasks/components/data-table.tsx) 接收数据与列定义，排序、筛选和选择在表格附近维护。[Toolbar](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/app/(app)/examples/tasks/components/data-table-toolbar.tsx) 使用同一表格实例。这里值得复用的是边界与状态归属。启动器的简单列表可继续使用普通 React 列表。

### 响应式需要筛选参考

官方 [Dashboard 示例页](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/app/(app)/examples/dashboard/page.tsx) 和 [Tasks 示例页](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/app/(app)/examples/tasks/page.tsx) 在手机宽度显示静态图片。官网 [首页](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/app/(app)/(root)/page.tsx) 也为手机展示单独的静态预览。

可操作的 [Dashboard 功能块](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/dashboard-01/page.tsx) 更适合作为交互参考。它的 [数据表组合](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/dashboard-01/components/data-table.tsx) 按主内容容器切换栏目页签与选择器，详情随设备改变抽屉方向。Field 的 [响应式示例](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/examples/radix/field-responsive.tsx) 则按字段所在容器排列。

线上观察入口：[Dashboard 功能块](https://ui.shadcn.com/view/new-york-v4/dashboard-01)。已观察 1280×800 和 390×844 下的实际页面与手机导航展开。线上内容与固定源码基线分开记录。

官网也有不同风格的混用：本基线首页按钮使用 radix-luma，站点页头使用 radix-nova。启动器应统一选定一套视觉风格，再使用尺寸与布局变体。

## 7. 官方源码索引

以下索引按上述固定提交生成。基础控件、功能块和图表分开列出，完整路径可直接打开。实现时先查相关完整功能块，再查它使用的控件与状态示例。

<details>
<summary>基础控件 | 63 项</summary>

| 名称 | 完整源码路径 |
| --- | --- |
| accordion | [apps/v4/registry/bases/radix/ui/accordion.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/accordion.tsx) |
| alert-dialog | [apps/v4/registry/bases/radix/ui/alert-dialog.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/alert-dialog.tsx) |
| alert | [apps/v4/registry/bases/radix/ui/alert.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/alert.tsx) |
| aspect-ratio | [apps/v4/registry/bases/radix/ui/aspect-ratio.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/aspect-ratio.tsx) |
| attachment | [apps/v4/registry/bases/radix/ui/attachment.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/attachment.tsx) |
| avatar | [apps/v4/registry/bases/radix/ui/avatar.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/avatar.tsx) |
| badge | [apps/v4/registry/bases/radix/ui/badge.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/badge.tsx) |
| breadcrumb | [apps/v4/registry/bases/radix/ui/breadcrumb.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/breadcrumb.tsx) |
| bubble | [apps/v4/registry/bases/radix/ui/bubble.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/bubble.tsx) |
| button-group | [apps/v4/registry/bases/radix/ui/button-group.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/button-group.tsx) |
| button | [apps/v4/registry/bases/radix/ui/button.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/button.tsx) |
| calendar | [apps/v4/registry/bases/radix/ui/calendar.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/calendar.tsx) |
| card | [apps/v4/registry/bases/radix/ui/card.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/card.tsx) |
| carousel | [apps/v4/registry/bases/radix/ui/carousel.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/carousel.tsx) |
| chart | [apps/v4/registry/bases/radix/ui/chart.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/chart.tsx) |
| checkbox | [apps/v4/registry/bases/radix/ui/checkbox.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/checkbox.tsx) |
| code-block | [apps/v4/registry/bases/radix/ui/code-block.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/code-block.tsx) |
| collapsible | [apps/v4/registry/bases/radix/ui/collapsible.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/collapsible.tsx) |
| combobox | [apps/v4/registry/bases/radix/ui/combobox.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/combobox.tsx) |
| command | [apps/v4/registry/bases/radix/ui/command.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/command.tsx) |
| context-menu | [apps/v4/registry/bases/radix/ui/context-menu.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/context-menu.tsx) |
| dialog | [apps/v4/registry/bases/radix/ui/dialog.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/dialog.tsx) |
| direction | [apps/v4/registry/bases/radix/ui/direction.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/direction.tsx) |
| drawer | [apps/v4/registry/bases/radix/ui/drawer.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/drawer.tsx) |
| dropdown-menu | [apps/v4/registry/bases/radix/ui/dropdown-menu.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/dropdown-menu.tsx) |
| empty | [apps/v4/registry/bases/radix/ui/empty.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/empty.tsx) |
| field | [apps/v4/registry/bases/radix/ui/field.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/field.tsx) |
| hover-card | [apps/v4/registry/bases/radix/ui/hover-card.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/hover-card.tsx) |
| input-group | [apps/v4/registry/bases/radix/ui/input-group.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/input-group.tsx) |
| input-otp | [apps/v4/registry/bases/radix/ui/input-otp.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/input-otp.tsx) |
| input | [apps/v4/registry/bases/radix/ui/input.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/input.tsx) |
| item | [apps/v4/registry/bases/radix/ui/item.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/item.tsx) |
| kbd | [apps/v4/registry/bases/radix/ui/kbd.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/kbd.tsx) |
| label | [apps/v4/registry/bases/radix/ui/label.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/label.tsx) |
| marker | [apps/v4/registry/bases/radix/ui/marker.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/marker.tsx) |
| menubar | [apps/v4/registry/bases/radix/ui/menubar.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/menubar.tsx) |
| message-scroller | [apps/v4/registry/bases/radix/ui/message-scroller.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/message-scroller.tsx) |
| message | [apps/v4/registry/bases/radix/ui/message.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/message.tsx) |
| native-select | [apps/v4/registry/bases/radix/ui/native-select.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/native-select.tsx) |
| navigation-menu | [apps/v4/registry/bases/radix/ui/navigation-menu.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/navigation-menu.tsx) |
| pagination | [apps/v4/registry/bases/radix/ui/pagination.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/pagination.tsx) |
| popover | [apps/v4/registry/bases/radix/ui/popover.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/popover.tsx) |
| progress | [apps/v4/registry/bases/radix/ui/progress.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/progress.tsx) |
| questionnaire | [apps/v4/registry/bases/radix/ui/questionnaire.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/questionnaire.tsx) |
| radio-group | [apps/v4/registry/bases/radix/ui/radio-group.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/radio-group.tsx) |
| resizable | [apps/v4/registry/bases/radix/ui/resizable.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/resizable.tsx) |
| scroll-area | [apps/v4/registry/bases/radix/ui/scroll-area.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/scroll-area.tsx) |
| select | [apps/v4/registry/bases/radix/ui/select.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/select.tsx) |
| separator | [apps/v4/registry/bases/radix/ui/separator.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/separator.tsx) |
| sheet | [apps/v4/registry/bases/radix/ui/sheet.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/sheet.tsx) |
| sidebar | [apps/v4/registry/bases/radix/ui/sidebar.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/sidebar.tsx) |
| skeleton | [apps/v4/registry/bases/radix/ui/skeleton.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/skeleton.tsx) |
| slider | [apps/v4/registry/bases/radix/ui/slider.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/slider.tsx) |
| sonner | [apps/v4/registry/bases/radix/ui/sonner.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/sonner.tsx) |
| spinner | [apps/v4/registry/bases/radix/ui/spinner.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/spinner.tsx) |
| switch | [apps/v4/registry/bases/radix/ui/switch.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/switch.tsx) |
| table | [apps/v4/registry/bases/radix/ui/table.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/table.tsx) |
| tabs | [apps/v4/registry/bases/radix/ui/tabs.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/tabs.tsx) |
| textarea | [apps/v4/registry/bases/radix/ui/textarea.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/textarea.tsx) |
| toggle-group | [apps/v4/registry/bases/radix/ui/toggle-group.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/toggle-group.tsx) |
| toggle | [apps/v4/registry/bases/radix/ui/toggle.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/toggle.tsx) |
| tooltip | [apps/v4/registry/bases/radix/ui/tooltip.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/tooltip.tsx) |
| trace | [apps/v4/registry/bases/radix/ui/trace.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/ui/trace.tsx) |

</details>

<details>
<summary>功能块 | 27 项</summary>

| 名称 | 完整源码路径 |
| --- | --- |
| dashboard-01 | [apps/v4/registry/bases/radix/blocks/dashboard-01](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/dashboard-01) |
| login-01 | [apps/v4/registry/bases/radix/blocks/login-01](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/login-01) |
| login-02 | [apps/v4/registry/bases/radix/blocks/login-02](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/login-02) |
| login-03 | [apps/v4/registry/bases/radix/blocks/login-03](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/login-03) |
| login-04 | [apps/v4/registry/bases/radix/blocks/login-04](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/login-04) |
| login-05 | [apps/v4/registry/bases/radix/blocks/login-05](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/login-05) |
| sidebar-01 | [apps/v4/registry/bases/radix/blocks/sidebar-01](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/sidebar-01) |
| sidebar-02 | [apps/v4/registry/bases/radix/blocks/sidebar-02](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/sidebar-02) |
| sidebar-03 | [apps/v4/registry/bases/radix/blocks/sidebar-03](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/sidebar-03) |
| sidebar-04 | [apps/v4/registry/bases/radix/blocks/sidebar-04](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/sidebar-04) |
| sidebar-05 | [apps/v4/registry/bases/radix/blocks/sidebar-05](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/sidebar-05) |
| sidebar-06 | [apps/v4/registry/bases/radix/blocks/sidebar-06](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/sidebar-06) |
| sidebar-07 | [apps/v4/registry/bases/radix/blocks/sidebar-07](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/sidebar-07) |
| sidebar-08 | [apps/v4/registry/bases/radix/blocks/sidebar-08](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/sidebar-08) |
| sidebar-09 | [apps/v4/registry/bases/radix/blocks/sidebar-09](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/sidebar-09) |
| sidebar-10 | [apps/v4/registry/bases/radix/blocks/sidebar-10](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/sidebar-10) |
| sidebar-11 | [apps/v4/registry/bases/radix/blocks/sidebar-11](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/sidebar-11) |
| sidebar-12 | [apps/v4/registry/bases/radix/blocks/sidebar-12](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/sidebar-12) |
| sidebar-13 | [apps/v4/registry/bases/radix/blocks/sidebar-13](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/sidebar-13) |
| sidebar-14 | [apps/v4/registry/bases/radix/blocks/sidebar-14](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/sidebar-14) |
| sidebar-15 | [apps/v4/registry/bases/radix/blocks/sidebar-15](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/sidebar-15) |
| sidebar-16 | [apps/v4/registry/bases/radix/blocks/sidebar-16](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/sidebar-16) |
| signup-01 | [apps/v4/registry/bases/radix/blocks/signup-01](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/signup-01) |
| signup-02 | [apps/v4/registry/bases/radix/blocks/signup-02](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/signup-02) |
| signup-03 | [apps/v4/registry/bases/radix/blocks/signup-03](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/signup-03) |
| signup-04 | [apps/v4/registry/bases/radix/blocks/signup-04](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/signup-04) |
| signup-05 | [apps/v4/registry/bases/radix/blocks/signup-05](https://github.com/shadcn-ui/ui/tree/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/signup-05) |

</details>

<details>
<summary>图表 | 70 项</summary>

| 名称 | 完整源码路径 |
| --- | --- |
| chart-area-axes | [apps/v4/registry/new-york-v4/charts/chart-area-axes.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-area-axes.tsx) |
| chart-area-default | [apps/v4/registry/new-york-v4/charts/chart-area-default.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-area-default.tsx) |
| chart-area-gradient | [apps/v4/registry/new-york-v4/charts/chart-area-gradient.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-area-gradient.tsx) |
| chart-area-icons | [apps/v4/registry/new-york-v4/charts/chart-area-icons.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-area-icons.tsx) |
| chart-area-interactive | [apps/v4/registry/new-york-v4/charts/chart-area-interactive.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-area-interactive.tsx) |
| chart-area-legend | [apps/v4/registry/new-york-v4/charts/chart-area-legend.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-area-legend.tsx) |
| chart-area-linear | [apps/v4/registry/new-york-v4/charts/chart-area-linear.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-area-linear.tsx) |
| chart-area-stacked-expand | [apps/v4/registry/new-york-v4/charts/chart-area-stacked-expand.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-area-stacked-expand.tsx) |
| chart-area-stacked | [apps/v4/registry/new-york-v4/charts/chart-area-stacked.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-area-stacked.tsx) |
| chart-area-step | [apps/v4/registry/new-york-v4/charts/chart-area-step.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-area-step.tsx) |
| chart-bar-active | [apps/v4/registry/new-york-v4/charts/chart-bar-active.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-bar-active.tsx) |
| chart-bar-default | [apps/v4/registry/new-york-v4/charts/chart-bar-default.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-bar-default.tsx) |
| chart-bar-horizontal | [apps/v4/registry/new-york-v4/charts/chart-bar-horizontal.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-bar-horizontal.tsx) |
| chart-bar-interactive | [apps/v4/registry/new-york-v4/charts/chart-bar-interactive.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-bar-interactive.tsx) |
| chart-bar-label-custom | [apps/v4/registry/new-york-v4/charts/chart-bar-label-custom.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-bar-label-custom.tsx) |
| chart-bar-label | [apps/v4/registry/new-york-v4/charts/chart-bar-label.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-bar-label.tsx) |
| chart-bar-mixed | [apps/v4/registry/new-york-v4/charts/chart-bar-mixed.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-bar-mixed.tsx) |
| chart-bar-multiple | [apps/v4/registry/new-york-v4/charts/chart-bar-multiple.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-bar-multiple.tsx) |
| chart-bar-negative | [apps/v4/registry/new-york-v4/charts/chart-bar-negative.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-bar-negative.tsx) |
| chart-bar-stacked | [apps/v4/registry/new-york-v4/charts/chart-bar-stacked.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-bar-stacked.tsx) |
| chart-line-default | [apps/v4/registry/new-york-v4/charts/chart-line-default.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-line-default.tsx) |
| chart-line-dots-colors | [apps/v4/registry/new-york-v4/charts/chart-line-dots-colors.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-line-dots-colors.tsx) |
| chart-line-dots-custom | [apps/v4/registry/new-york-v4/charts/chart-line-dots-custom.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-line-dots-custom.tsx) |
| chart-line-dots | [apps/v4/registry/new-york-v4/charts/chart-line-dots.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-line-dots.tsx) |
| chart-line-interactive | [apps/v4/registry/new-york-v4/charts/chart-line-interactive.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-line-interactive.tsx) |
| chart-line-label-custom | [apps/v4/registry/new-york-v4/charts/chart-line-label-custom.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-line-label-custom.tsx) |
| chart-line-label | [apps/v4/registry/new-york-v4/charts/chart-line-label.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-line-label.tsx) |
| chart-line-linear | [apps/v4/registry/new-york-v4/charts/chart-line-linear.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-line-linear.tsx) |
| chart-line-multiple | [apps/v4/registry/new-york-v4/charts/chart-line-multiple.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-line-multiple.tsx) |
| chart-line-step | [apps/v4/registry/new-york-v4/charts/chart-line-step.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-line-step.tsx) |
| chart-pie-donut-active | [apps/v4/registry/new-york-v4/charts/chart-pie-donut-active.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-pie-donut-active.tsx) |
| chart-pie-donut-text | [apps/v4/registry/new-york-v4/charts/chart-pie-donut-text.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-pie-donut-text.tsx) |
| chart-pie-donut | [apps/v4/registry/new-york-v4/charts/chart-pie-donut.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-pie-donut.tsx) |
| chart-pie-interactive | [apps/v4/registry/new-york-v4/charts/chart-pie-interactive.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-pie-interactive.tsx) |
| chart-pie-label-custom | [apps/v4/registry/new-york-v4/charts/chart-pie-label-custom.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-pie-label-custom.tsx) |
| chart-pie-label-list | [apps/v4/registry/new-york-v4/charts/chart-pie-label-list.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-pie-label-list.tsx) |
| chart-pie-label | [apps/v4/registry/new-york-v4/charts/chart-pie-label.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-pie-label.tsx) |
| chart-pie-legend | [apps/v4/registry/new-york-v4/charts/chart-pie-legend.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-pie-legend.tsx) |
| chart-pie-separator-none | [apps/v4/registry/new-york-v4/charts/chart-pie-separator-none.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-pie-separator-none.tsx) |
| chart-pie-simple | [apps/v4/registry/new-york-v4/charts/chart-pie-simple.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-pie-simple.tsx) |
| chart-pie-stacked | [apps/v4/registry/new-york-v4/charts/chart-pie-stacked.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-pie-stacked.tsx) |
| chart-radar-default | [apps/v4/registry/new-york-v4/charts/chart-radar-default.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-radar-default.tsx) |
| chart-radar-dots | [apps/v4/registry/new-york-v4/charts/chart-radar-dots.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-radar-dots.tsx) |
| chart-radar-grid-circle-fill | [apps/v4/registry/new-york-v4/charts/chart-radar-grid-circle-fill.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-radar-grid-circle-fill.tsx) |
| chart-radar-grid-circle-no-lines | [apps/v4/registry/new-york-v4/charts/chart-radar-grid-circle-no-lines.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-radar-grid-circle-no-lines.tsx) |
| chart-radar-grid-circle | [apps/v4/registry/new-york-v4/charts/chart-radar-grid-circle.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-radar-grid-circle.tsx) |
| chart-radar-grid-custom | [apps/v4/registry/new-york-v4/charts/chart-radar-grid-custom.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-radar-grid-custom.tsx) |
| chart-radar-grid-fill | [apps/v4/registry/new-york-v4/charts/chart-radar-grid-fill.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-radar-grid-fill.tsx) |
| chart-radar-grid-none | [apps/v4/registry/new-york-v4/charts/chart-radar-grid-none.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-radar-grid-none.tsx) |
| chart-radar-icons | [apps/v4/registry/new-york-v4/charts/chart-radar-icons.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-radar-icons.tsx) |
| chart-radar-label-custom | [apps/v4/registry/new-york-v4/charts/chart-radar-label-custom.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-radar-label-custom.tsx) |
| chart-radar-legend | [apps/v4/registry/new-york-v4/charts/chart-radar-legend.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-radar-legend.tsx) |
| chart-radar-lines-only | [apps/v4/registry/new-york-v4/charts/chart-radar-lines-only.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-radar-lines-only.tsx) |
| chart-radar-multiple | [apps/v4/registry/new-york-v4/charts/chart-radar-multiple.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-radar-multiple.tsx) |
| chart-radar-radius | [apps/v4/registry/new-york-v4/charts/chart-radar-radius.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-radar-radius.tsx) |
| chart-radial-grid | [apps/v4/registry/new-york-v4/charts/chart-radial-grid.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-radial-grid.tsx) |
| chart-radial-label | [apps/v4/registry/new-york-v4/charts/chart-radial-label.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-radial-label.tsx) |
| chart-radial-shape | [apps/v4/registry/new-york-v4/charts/chart-radial-shape.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-radial-shape.tsx) |
| chart-radial-simple | [apps/v4/registry/new-york-v4/charts/chart-radial-simple.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-radial-simple.tsx) |
| chart-radial-stacked | [apps/v4/registry/new-york-v4/charts/chart-radial-stacked.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-radial-stacked.tsx) |
| chart-radial-text | [apps/v4/registry/new-york-v4/charts/chart-radial-text.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-radial-text.tsx) |
| chart-tooltip-advanced | [apps/v4/registry/new-york-v4/charts/chart-tooltip-advanced.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-tooltip-advanced.tsx) |
| chart-tooltip-default | [apps/v4/registry/new-york-v4/charts/chart-tooltip-default.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-tooltip-default.tsx) |
| chart-tooltip-formatter | [apps/v4/registry/new-york-v4/charts/chart-tooltip-formatter.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-tooltip-formatter.tsx) |
| chart-tooltip-icons | [apps/v4/registry/new-york-v4/charts/chart-tooltip-icons.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-tooltip-icons.tsx) |
| chart-tooltip-indicator-line | [apps/v4/registry/new-york-v4/charts/chart-tooltip-indicator-line.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-tooltip-indicator-line.tsx) |
| chart-tooltip-indicator-none | [apps/v4/registry/new-york-v4/charts/chart-tooltip-indicator-none.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-tooltip-indicator-none.tsx) |
| chart-tooltip-label-custom | [apps/v4/registry/new-york-v4/charts/chart-tooltip-label-custom.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-tooltip-label-custom.tsx) |
| chart-tooltip-label-formatter | [apps/v4/registry/new-york-v4/charts/chart-tooltip-label-formatter.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-tooltip-label-formatter.tsx) |
| chart-tooltip-label-none | [apps/v4/registry/new-york-v4/charts/chart-tooltip-label-none.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/new-york-v4/charts/chart-tooltip-label-none.tsx) |

</details>

### 深入阅读入口

- [apps/v4/app/globals.css](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/app/globals.css)
- [apps/v4/registry/styles/style-nova.css](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/styles/style-nova.css)
- [apps/v4/components/site-header.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/components/site-header.tsx)
- [apps/v4/components/page-header.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/components/page-header.tsx)
- [apps/v4/registry/bases/radix/blocks/dashboard-01/page.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/dashboard-01/page.tsx)
- [apps/v4/registry/bases/radix/blocks/dashboard-01/components/app-sidebar.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/dashboard-01/components/app-sidebar.tsx)
- [apps/v4/registry/bases/radix/blocks/dashboard-01/components/data-table.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/registry/bases/radix/blocks/dashboard-01/components/data-table.tsx)
- [apps/v4/app/(app)/examples/tasks/page.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/app/(app)/examples/tasks/page.tsx)
- [apps/v4/app/(app)/examples/tasks/components/data-table.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/app/(app)/examples/tasks/components/data-table.tsx)
- [apps/v4/app/(app)/examples/tasks/components/columns.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/app/(app)/examples/tasks/components/columns.tsx)
- [apps/v4/app/(app)/examples/tasks/components/data-table-toolbar.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/app/(app)/examples/tasks/components/data-table-toolbar.tsx)
- [apps/v4/examples/radix/field-responsive.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/examples/radix/field-responsive.tsx)
- [apps/v4/examples/radix/drawer-dialog.tsx](https://github.com/shadcn-ui/ui/blob/b8d7baa15b1dca5716f13153e63795fc3d741f6b/apps/v4/examples/radix/drawer-dialog.tsx)
