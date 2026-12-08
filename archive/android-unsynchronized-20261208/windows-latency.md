# Windows 低延迟口径与参考

目标是低输入延迟、稳定显示节奏与低维护成本。Windows 关闭同步，其他原生平台默认同步。锁 60 帧与高刷分开测，逻辑频率、呈现频率及物理显示刷新率分别登记。

## 可以采用的目标

锁 60 帧时，将 PresentMon `AllInputToPhotonLatency` 中位数约 14 ms 作为待验证目标。同时记录 P95、P99、有效输入样本数、丢帧、实际显示间隔和连续长间隔，并核对 `PresentMode`、`SyncInterval`、`AllowsTearing`。加载、转场与实战分开。已有约 8 ms 中位数来自高刷 th07 对照，不是锁 60 的成绩，原始数据见[历史 Windows 测量](../android-pacing-20261207/README.md#输入延迟实测)。

刷新周期不是输入延迟的普遍下限。在固定 60 Hz、每逻辑步采样一次且输入相位均匀的简化模型里，等待下次采样为 0～16.67 ms，平均约 8.33 ms。这是采样等待，不含游戏工作、排队、合成、扫描和面板响应。显示为 120 Hz 也不会自动将 60 Hz 游戏逻辑的采样间隔减半。

上游 `some100/th07` 的 reallyportable 固定版本 `ae2b19c` 默认开启前后逻辑状态插值。渲染系数使用剩余累积时间除以 1/60 秒，玩家位置在前后状态之间取值，因此画面状态存在约一个逻辑步的时间滞后。这是该呈现方式的代价，逻辑为 60 Hz 时约 16.67 ms，不随屏幕改成 120 Hz 就变为 8.33 ms。画面状态的年龄也不能直接等同于首次可见输入响应。[默认选项](https://github.com/some100/th07/blob/ae2b19cb7d082d111b7562cbf0c803db78da4d12/CMakeLists.txt) | [渲染系数](https://github.com/some100/th07/blob/ae2b19cb7d082d111b7562cbf0c803db78da4d12/src/GameWindow.cpp) | [玩家绘制](https://github.com/some100/th07/blob/ae2b19cb7d082d111b7562cbf0c803db78da4d12/src/Player.cpp)

PresentMon 将进程取得的输入时间关联到呈现帧，以显示时间减输入时间计算指标。丢弃的帧可将输入带到后续显示帧。它不识别人物何时真正响应，点击列还专指鼠标点击。输入设备处理、部分驱动、扫描与面板耗时不全在软件指标内。验证“首次游戏响应”需对应输入与游戏状态，物理输入到发光需高速摄影或等效硬件。不能把读取输入却未使用的帧当作已响应。[输入计算源码](https://github.com/GameTechDev/PresentMon/blob/v2.5.1/IntelPresentMon/CommonUtilities/mc/MetricsCalculatorInput.cpp) | [输入关联源码](https://github.com/GameTechDev/PresentMon/blob/v2.5.1/PresentData/PresentMonTraceConsumer.cpp) | [指标边界](https://github.com/GameTechDev/PresentMon/blob/v2.5.1/Tools/generate/readme/metrics.awk)

## vpatch 与当前替代实现

vpatch 作者文档允许关闭同步并接管限帧。`BltPrepareTime` 指定提前开始游戏循环的时间，绘制完成后等到目标时刻提交。作者明确说明较大准备时间可改善提交节奏，同时增加输入等待。因此不直接照抄准备时间，也不把 vpatch 所有版本混为一种实现。[作者文档发布包](https://maribelhearn.com/mirror/VsyncPatch.zip)

本地对 2010-02-06 th09 vpatch 的既有分析发现固定时间原点、逐帧截止时间、可等待计时器与末段短自旋。该结论限定于对应二进制及参数，未推广到所有作品。

本次还检查 neopatch 固定提交 `8298a80ea41b9cc5d1d73e3321e0bb77c6d3cd49`：

- th07 把原来的先绘制后计算改为计算、绘制、提交，去掉旧限帧路径。
- 共用节拍使用 QPC 固定周期、高分辨率可等待计时器和最后约 0.2 ms 自旋，较长停顿后重定时。
- D3D9 使用立即呈现，D3D9Ex 设置最大预渲染延迟为 1。它也提高 GPU 线程优先级，并带有提前半周期的节拍策略。提前提交有益的假设在其源码中明确未由节拍器验证，不能直接采纳为本项目结论。

[th07 循环](https://github.com/astral4/neopatch/blob/8298a80ea41b9cc5d1d73e3321e0bb77c6d3cd49/neopatch_th07/src/patches.rs) | [节拍器](https://github.com/astral4/neopatch/blob/8298a80ea41b9cc5d1d73e3321e0bb77c6d3cd49/neopatch_core/src/pacer.rs) | [D3D9 队列](https://github.com/astral4/neopatch/blob/8298a80ea41b9cc5d1d73e3321e0bb77c6d3cd49/neopatch_core/src/d3d9.rs)

## 本项目的采用顺序

先复用 SDL，核对等待之后取得输入、使用最新状态绘制并立即提交，查找额外旧帧和队列。SDL 已提供高精度等待和末段忙等；操作系统调度仍可能使其晚醒。现有 Windows 宿主在取输入前等待，节拍器按唤醒时刻重排下一帧，与固定截止时间不同。之前单改等待器曾改变逻辑步数，因此如需调整，必须一起验证共用逻辑节拍、录像和联机，不能只看 FPS 数字。

D3D9Ex 的队列接口不能直接用于当前 SDL/GLES 后端。DXGI 官方建议先等交换链就绪，再读取最新输入并绘制；它支持按交换链限制队列，但减少排队也减少 CPU/GPU 并行。应用请求交换间隔 0 不代表绕过桌面合成器，实际显示路径需由 PresentMon 核对。当前不为这一点额外引入渲染后端或私有 SDL 补丁。确认实际队列是瓶颈后，再通过相应后端的公开接口处理。[SDL 等待](https://wiki.libsdl.org/SDL3/SDL_DelayPrecise) | [微软低延迟说明](https://learn.microsoft.com/en-us/windows/uwp/gaming/reduce-latency-with-dxgi-1-3-swap-chains)

上述是源码调研与验收建议，尚无本次锁 60 帧的实体输入延迟成绩。
