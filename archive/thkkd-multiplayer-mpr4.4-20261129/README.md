# 海恵堂联机 mpr4.4 交付验收（2026-11-29）

mpr4.4 接在 mpr4.3 之后，包含四类变化：正常推进中同伴退出时保留画面并交给启动器连接窗口，且**不再自动生成录像**；房间与传输选项按启动器契约校验；补齐启动器读取的网络诊断字段；共享暂停菜单下的原生保存测试按两端当前子模式推进。游戏数值、机制、联机输入语义和联机 Replay `0.4` 均未改变。

## Runtime

- 多人 Runtime：`d9e55533e009d04002648d29770ccdd578499a974c9218511e3738c9f8467107`
- 多人 `thkkd.wasm`：6,471,754 字节，SHA-256 `4cd269e857c040b710af834a349b2f525ae7d0446e4a5f339abe257f50f8b2d4`
- 单机 Runtime：`cfc860d7f88937618670ac708c0317b79ebca4cbaea404054957934f4830f989`
- 单机 `thkkd.wasm`：6,240,476 字节，SHA-256 `c0e84d19314d49b2f6886d93109948d1f3eb6ba25abd5e349903674a18fee223`

## 对照

- TH07：断线作为连接结束处理，保留对局历史但不写入新录像。
- TH08／TH10：活动对局断线交给启动器连接界面，录像只在原生终局结算时生成。
- 海恵堂沿用同一口径：断线不自动保存，正常结局／EX／团灭仍使用原生 `MenuReplay` 保存询问、联机列表和命名。

## 验收

```powershell
node ports/thkkd-mp/tests/network-disconnect-browser.mjs
node ports/thkkd-mp/tests/launcher-room-browser.mjs --spectator --disconnect --site=ports/thkkd-mp/build/site-terminal-save-20261129
node ports/thkkd-mp/tests/network-browser.mjs
node ports/thkkd-mp/tests/multiplayer-terminal-browser.mjs --quick
node --test ports/thkkd-mp/tests/room-options.test.mjs
```

- 断线：RTC／Relay 各 600 帧，画面冻结、连接视图有效、录像列表为空；旁观保留 600 帧尾帧并可重播。
- 启动器：正式站点房间安装与复用资源、旁观时间轴、原生暂停保存、再次开局、同伴退出后的“联机连接已断开”窗口和返回房间全部通过；断线后录像数不变。
- 网络：两／三人、回滚／纯延迟、RTC／Relay 八组通过；回滚组 `resimulated>0`，纯延迟组为 0。
- 原局末：快速矩阵、结局／EX 原生保存、团灭与终局确认阶段截断通过。
- 项目门禁：`docs:check`、来源清单、`ports check` 9/9 通过。

详细结果见 `validation.json` 与各 result JSON；历史功能分别见 `archive/thkkd-multiplayer-terminal-save-20261129/`、`archive/thkkd-multiplayer-live-disconnect-20261129/` 与 `archive/thkkd-multiplayer-playability-20261127/`。
