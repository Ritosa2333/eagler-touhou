# Android 显示间隔浮层

th10 在右下角显示实际显示间隔、最近 3 秒峰值与长间隔次数。齿轮菜单切换本次会话，浮层不拦触控。单次长间隔通过峰值保留，读数通常延后约 0.2 秒。

同一 arm64 APK 在 TYH212U、Android 11 横屏验证，交换间隔 0、Swappy 关闭。[构建身份](build.json) | [完整结果](results.json)

| 样本 | Hz | 有效显示间隔 | 长间隔 | 核对窗口 |
| --- | ---: | ---: | ---: | ---: |
| hud-baseline-60-verified | 60 | 2034 | 61 | 2008 |
| hud-candidate-60-final | 60 | 2100 | 0 | 2015 |
| hud-off-60-final | 60 | 2100 | 0 | — |
| hud-on-60 | 60 | 2100 | 0 | — |

核对窗口逐项比较浮层的当前间隔、3 秒峰值、长间隔次数与样本数，独立来源为 SurfaceFlinger 相邻有效扫描时间。所有已核对的 60 Hz 窗口一致，覆盖单次长间隔。90 Hz 数值核对另验。候选的性能边界继续沿[期限实验](../android-reference-20261208/README.md)验收。

无文件采集的开关配对记录 CPU 时间与实际扫描间隔，CPU 数值见完整结果，不作功耗推定。当前浮层 APK 的普通启动和三次后台恢复另验，不沿用先前调度候选的恢复结论。

## 生命周期与复核

显示采样每帧最多查询 4 次，最多保留 128 个待查询帧、1,024 个显示间隔。后台恢复重建本段历史，关闭浮层停止查询。过期帧的 EGL_BAD_ACCESS 与表面失效分别处理，文件诊断结束不关闭窗口仍在使用的时间戳。[EGL 约定](https://registry.khronos.org/EGL/extensions/ANDROID/EGL_ANDROID_get_frame_timestamps.txt)

[原始设备记录](device-records.zip)包含 EGL、SurfaceFlinger、CPU、截图和退出记录。基线的 ADB 长连接中断后，通过同一进程的正常退出与 App 导出的记录恢复，恢复方法登记在结果中。[核对器](verify-monitor.py) | [设备入口](run-case.py) | [普通启动](run-normal.py)

正式代码提供浮层，调度实验继续单独保存于 [补丁](experiment.patch)和[构建脚本](build-experiments.py)。字体随包核对，原生三语文案纳入现有字体选字。

## osu 参考

osu-framework 的 Limit2x 将绘制上限设为屏幕刷新率两倍；纹理上传队列按每帧数量与像素预算处理，首次使用仍可触发即时上传。借鉴时分别核对节拍与资源准备，不改变本作固定 60 Hz 规则。[帧率设置](https://github.com/ppy/osu-framework/blob/fe47c276c0e980b9e5eee2ac27bcf2a33ee281b3/osu.Framework/Platform/GameHost.cs) | [纹理队列](https://github.com/ppy/osu-framework/blob/fe47c276c0e980b9e5eee2ac27bcf2a33ee281b3/osu.Framework/Graphics/Rendering/Renderer.cs)
