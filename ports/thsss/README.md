# thsss | 东方夏夜祭

[历史验收记录](../../archive/port-verification-20261229/thsss.md) | [练习与录像](#练习与录像) | [改游戏逻辑](README-UPSTREAM.md#改游戏逻辑) | [上游说明](README-UPSTREAM.md) | [源码来源](../../docs/migration/thsss-subtree-20261122.md)

这是单人网页版。启动器把它列为测试作品。游戏数据由使用者提供。

## 构建网页包

在 Windows 上准备 .NET 10 SDK、`wasm-tools` 和 Node.js。在 `ports/thsss` 运行以下命令。

```powershell
dotnet tool restore
npm ci
node scripts/build-eagler.mjs
```

构建脚本选择匹配的工具包，发布 `THSSS.Browser`，再将网页和 Wasm 打包到 `build-eagler/`。`THSSS_PUBLISH_DIR` 指定中间发布目录，`EAGLER_RUNTIME_OUTPUT` 指定网页包目录。

默认从 `Assets/` 准备资源，输出到 `THSSS.Browser/wwwroot/assets/`。已有 `thsss.dat` 时，工具会验证资源目录并沿用该文件。若要复用外部资源，在构建前设置 `$env:EAGLER_THSSS_SKIP_ASSETS = "1"`，再按下节指定资源目录。

## 从启动器进入

用本地生成的资源启动时，在主仓根目录运行以下命令。链接脚本将网页包的封面接入 `ports/thsss/content/artwork/` 和 `games/host-artwork/`。

```powershell
node ports/thsss/scripts/link-runtime.mjs
$env:EAGLER_DEVELOPMENT_GAMES = "thsss"
$env:EAGLER_THSSS_CONTENT_DIR = (Resolve-Path "ports/thsss/THSSS.Browser/wwwroot/assets").Path
npm start
```

打开 <http://127.0.0.1:8130/?test=thsss>。如使用外部资源，将 `EAGLER_THSSS_CONTENT_DIR` 改为包含 `thsss.dat` 与 `BGM/` 的目录。没设置该变量时，启动器读取 `ports/thsss/content/`。

运行 `node ports/thsss/scripts/link-runtime.mjs <网页包目录>` 可以切换到外部网页包。脚本先核对清单、文件校验值和封面，再一起切换网页包与两处封面链接。目标位置已有普通目录或自定义封面时，请先将它移到保留位置。重新构建到本地时，选择独立输出目录，或先解除 `build-eagler` 链接。

## 练习与录像

启动器在开局前传入 `thpracEnabled` 和 `thpracLocale`。作品负责选关、资源和工具。关闭增强练习时仍可使用原版选关。

| 操作 | 效果 |
| --- | --- |
| Backspace | 打开或关闭练习菜单 |
| F1 | 无敌 |
| F2 | 禁用炸弹 |
| F3 | 切换并记录「失焦不暂停」选项。当前网页失焦不会触发这项暂停判断 |
| 关卡按钮 | 跳到 `St1` 至 `St6`、`Bs1` 至 `Bs6` 或 `StEx` |
| 资源调整 | 每次增减 1。自机出现后可应用残机 0 至 8、炸弹 0 至 8 和 Power 0 至 400 |

触控功能键与键盘共用这些操作。`thprac-mouse` 用于点击菜单。内置中文使用 `zh-CN`，传入 `ja` 时仍显示中文。`en-US` 选择英文。

触控录像使用 `.trpy`，键位录像使用 `.rpy`。练习参数保存在 `TouchDelta` 之后的 `Prac=` 行，回放从录像恢复。字段依次是版本、无敌、禁炸弹、失焦选项、残机、炸弹和 Power。

[练习工具来源](https://github.com/RUEEE/ShiningShootingStar_Prac) | [原版录像对照](docs/replay-verify-windows.md) | [浮点计算](docs/x87-native-math.md)
