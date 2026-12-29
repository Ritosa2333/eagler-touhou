# Web BGM关闭模式832–837

当前启动器支持`music:'ogg'`和`music:'none'`。none关闭本次会话的BGM输出，音效仍使用原输出；没有修改保存的音量、默认设置、原生逻辑、录像或个人存档。MIDI继续明确拒绝。

此适配器仍依赖完整且已验证的DAT＋OGG包。none是输出静音，曲目可以继续读取、解码并保留真实source生命周期，不表示无需音乐资源或节省下载/解码成本。runtime-info明确报告requiresCompletePackage与有限适配范围。

## 输出归属

`music-output.mjs`对OGG直接返回原destination，不新增节点；none在BGM专用路径加入0增益节点，以destination/context为归属用WeakMap复用。StageMusic、OriginalTitleAudio、普通终局Music7交接、旧标题/音乐室及结局数字PCM都接入。原音量、渐隐、停止和Music7重接在静音门上游执行，无法重新打开输出；音效不经过该门。

游戏保持实际source/fade/stop及既有严格收据和原生ACK顺序，没有假造完成。Web的“听过曲目”设置辅助函数在none不写seenMask；原生档案的逻辑标记未改，均不冒充设备可听证据。

## 验证与开销修正

| 编号 | 结果 |
|---|---|
|832→833|当前none配置、实际BGM输出及heard辅助10项失败，7个控制项通过；接线后同17项通过。|
|834|当前入口、协议、Replay、分数、Main、启动资格、OGG与结局媒体格式、依赖图及语法等193项通过。|
|835→836|新发现每次策略读取会完整克隆启动配置：1000次热读取额外克隆1000次；按不可变owner缓存后降为0，18项通过。|
|837|最终受影响194项全部通过，0失败/跳过，53个输入指纹，退出码0。|

1000→0是实际配置getter读取次数，测试资源及AudioContext图是自编接缝，不是游戏帧率、设备CPU或弹幕性能实测。本轮无浏览器、World、工厂、原生编译、GPU或物理声音验收。结局新增检查只执行生产输出分配块；既有媒体格式/清理回归保持，不冒完整结局运行。

成功case不重跑。历史770–837共1422个输入引用，1181当前精确、241精确归档，0未解；原core112、本地v7、93MB资源v2和公开三文件未改。没有打包新Runtime或公开网址，旧772网站目录仍是历史版本。第三阶段继续，多人尚未实施。

历史运行的结构化证据保留在作品 Git 历史中；当前接入的音频验收见 [适配表](https://github.com/Ritosa2333/eagler-touhou/blob/e7d6cccfecd37ae332c7a7571edce54feb0b2ba5/ports/th128/ADAPTATION.md)。
