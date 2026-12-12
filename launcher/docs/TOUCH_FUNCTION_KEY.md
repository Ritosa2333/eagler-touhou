# 移动端功能键

[产品目录](../../common/contracts/product-catalog.mjs) 的 `touchFunction` 声明键值、标签、动作与触发方式。未声明的作品和观战模式隐藏控件。新增支持时，在作品中处理对应的逻辑输入，运行 [Android 目录生成器](../../native/tools/generate-catalog.mjs) 更新触控配置。

## 归属与启用

| 内容 | 入口 |
| --- | --- |
| 按键声明与指针归属 | [功能键](../src/launcher/touch-function-key.mts) |
| 移动按键 UI 和宿主键盘发送 | [触控处理](../app/services/player-touch.ts) |
| Runtime 键位映射 | [宿主键盘](../src/launcher/hosted-keyboard.mts) |
| 游戏手柄和键位配置 | [键盘偏好](../src/launcher/keyboard-preferences.mts) |
| Android 按键分发 | [原生触控](../../common/src/input/NativeTouch.cpp) |

## 输入行为

- Web 的 `tap` 每次触摸按下 50 ms，释放 50 ms。连点排队，确保 60 Hz 的逻辑采样能读到独立边沿。
- `hold` 按住期间持续生效，例如 th128 的冰冻键。Web 松手时延后释放，让短触也能被采样。
- 只有取得控件的指针能正常释放它。失焦、触控取消或页面关闭会清理输入。
- 按键沿用宿主 `keyboard` 通道和现有布局。旧布局缺少功能键时使用默认位置。

## th11 游戏语义

C 对应普通逻辑输入位 `0x10`，录像沿用原有按键记录。

| 游戏状态 | Runtime 处理 |
| --- | --- |
| 灵梦 A | 在原生水平边界触发既有二次按键 Warp 状态机。原有双击行为仍有效 |
| 魔理沙 B | 进入既有五种阵型切换分支，可与原有射击/低速组合使用 |
| 其他机体或状态 | 保留原生行为，不增加 C 技能 |

Warp 的敌机检查、Bomb 限制、音效、选项重建、持续帧数和越界位置仍由 Runtime 原状态机决定。Replay 按原有逻辑输入记录和重放 C。更新 Launcher 时需同时使用含 C 行为的 Runtime。

## 验证

```sh
cd launcher
npm run build:launcher
npm run test:touch
```

[`tests/test-touch-function-key.mjs`](../tests/test-touch-function-key.mjs) 验证 50 ms 脉冲、快速连点、60 Hz 边沿、指针归属和取消。[`tests/react-main/player-touch.test.mjs`](../tests/react-main/player-touch.test.mjs) 验证控件可见性和触控面板消息。th11 游戏语义由 Runtime/Replay 用例验证。

触控输入整体约定见 [`docs/adaptation/input.md`](../../docs/adaptation/input.md)。协议和代码索引见 [`GAME_ADAPTER_CONTRACT.md`](GAME_ADAPTER_CONTRACT.md)。
