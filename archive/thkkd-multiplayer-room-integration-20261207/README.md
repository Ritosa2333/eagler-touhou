# 海恵堂公共房间流程接入

海恵堂沿用公共房间服务的入房、席位和旁观流程。刷新保留有效席位，席位失效后由已有自动入座／旁观入口处理。房间链接缺少一次性加入参数时按加入处理，保留既有席位与目录入房意图。

标题适配参考 `ports/th08-mp/web/sdl-runtime/shell.mjs`、`ports/th10-mp/web/sdl-runtime/shell.mjs` 与 `ports/th13-mp/web/sdl-runtime/shell.mjs`：挂载数据后报告 Runtime 就绪，在标题准备阶段解码资源，通过公共进度事件上报，在标题实际呈现后确认预览。预览与返回房间复用一个标题入口。

移除 mpr24 的强制转旁观状态和专用 `recover` 消息。保留海恵堂的核心、开局机体配置、输入契约、录像与旁观适配，游戏规则和录像版本保持 `0.13`。

本轮完成启动器编译、JavaScript 语法检查与 Runtime 组装，按用户要求未运行功能测试。当前入口见[开发指南](../../ports/thkkd-mp/docs/DEVELOPMENT.md)。
