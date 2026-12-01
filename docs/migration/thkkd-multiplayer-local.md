# 海恵堂多人版来源与同步

`ports/thkkd-mp` 从 monorepo 提交 `74d23342a623ab8591e1945e96dc5e6b5d1fd75d` 的 `ports/thkkd` 派生，对应单机 r9。两目录保留在同一提交祖先链，普通版源头见[单机来源](thkkd-file-import-20261126.md)。当前开发分支为 `thkkd-multiplayer`。

多人目录保留原核心、显示计算、平台适配和构建输入，增加多席位世界、合作规则、网络时序、回滚、多人 Replay 与旁观。普通版后续修复通过[同步登记](../adaptation/port-sync.json)逐项评估；核心修复、资源转换、输入和显示修复进入同步范围，单机录像格式与菜单行为由普通版维护，多人会话与存储由多人目录维护。

2026-11-27 通过合并提交 `4677e4326caba7613efb743df2e7c2b13d9f7fb8` 接收普通版 `21c9eac76960e2f5b9775b29a0a33ea35214b160` 的精简视频内核，保留来源祖先。启动器共用同一专用内核，多人构建同步许可证、来源文件和打包记录；显示与测试 AI 的后续调整保留在多人目录。

产品身份 `thkkdmp` 对应 `thkkd` 的 `multiplayer` 构建配方，Runtime 路径为 `runtime/thkkd/multiplayer/`。游戏素材使用 `thkkd` 的 Package Store 和 `/thkkd.data`；用户数据写入 `/savesthkkd-multiplayer`。

AI 测试依赖锁定 [Tweet-META/eagler-touhou-AI](https://github.com/Tweet-META/eagler-touhou-AI/tree/cf4329de355ea53766ed84ee9950c518fd53f775) 的 `cf4329de355ea53766ed84ee9950c518fd53f775`，源文件和 MIT 许可放在多人目录 `tests/vendor/avoidance-ai`，精确清单及哈希见该目录的 `SOURCE.json`。正式 Runtime 的编译输入排除该测试依赖。
