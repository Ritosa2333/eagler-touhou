# 第三方依赖与资源

网页字体使用 GNU Unifont 15.1.05 的完整字形集，原文件为 `unifont-15.1.05.otf`，来源为 `https://unifoundry.com/pub/unifont/unifont-15.1.05/font-builds/unifont-15.1.05.otf`，SHA-256 为 `7b62b50acbb186689dc30c446ce4367b87d79489e9907b83255f9fbe0dcfb9e1`。fontTools 4.68.0 与 Brotli 1.2.1 转为随源码携带的 `third_party/unifont.woff2`，保留完整命名和字形；许可证见同目录 `OFL-Unifont.txt`。网页程序直接使用随源码携带的 WOFF2，构建时复制到 Runtime 的 `fonts/`。

浏览器使用 UPNG.js 2.1.0（MIT，Photopea）读取和生成 PNG；BMP 按原位深解码，JPEG 交给浏览器。原生 alpha 与独立 `_a` 遮罩的红色通道相乘。MP3 与 WAV 使用原字节，四段 WMV 通过 FFmpeg WebAssembly 在本机转为 VP8 WebM（CRF 10、2 Mbps，保留原时间戳）。UPNG 的许可证见 `third_party/UPNG-LICENSE.txt`。

媒体转换与普通版共用专用 FFmpeg WebAssembly 内核，包含 FFmpeg 5.1.4、libvpx 1.13.1 及 ASF／WMV3→VP8 WebM 必需组件；Worker 包装层保持 `@ffmpeg/ffmpeg` 0.12.15（MIT，Jerome Wu）。固定来源、校验值和重建入口见[专用内核说明](../../launcher/third_party/thkkd-video/README.md)。FFmpeg 的 LGPL-2.1-or-later 与 libvpx 的 BSD 许可全文随组件及 Runtime 提供，FFmpeg.wasm 的 MIT 署名保留在 `third_party/FFmpeg-WASM-LICENSE.txt`。JS、Worker 和 WASM 随网站交付，首次转换视频时按需获取。

DXA v3/v4 的默认密钥、索引与 LZ 压缩布局参考 [GARbro 的 DxLib 实现](https://github.com/morkt/GARbro/tree/master/ArcFormats/DxLib)。morkt 的 MIT 署名与许可全文保存在 `third_party/GARbro-LICENSE.txt`。

本地历史资源对照脚本 `scripts/prepare-assets.py` 使用 Pillow 13.0.0 与命令行 FFmpeg，供已有测试数据复用。网页导入使用上述浏览器转换器；原版档案和本机原始素材保持原字节与修改时间。

多人右侧底图 `web/hud-background.png` 使用内置 imagegen，以原版 `frame03.png` 的海底纹理和龙纹为参考编辑，去除文字并形成连续背景。原版星星仍从玩家导入的资源读取，界面文字和动态数值由游戏字体绘制；原作美术署名保持在本作来源说明中。

## AI 测试依赖

`tests/vendor/avoidance-ai` 保留 Tweet-META/eagler-touhou-AI 提交 `cf4329de355ea53766ed84ee9950c518fd53f775` 的 C++ 规划器和浏览器适配器，采用 [MIT 许可](tests/vendor/avoidance-ai/LICENSE)。逐文件来源和 SHA-256 见 [SOURCE.json](tests/vendor/avoidance-ai/SOURCE.json)。依赖只用于测试构建，通过普通席位按键驱动游戏。

软件 x87 数值内核采用 Bochs 的 FPATAN、FSIN、FCOS 与 SoftFloat 子集，只使用可移植整数运算。固定版本、输入文件及适配后摘要见 [`third_party/x87-source.json`](third_party/x87-source.json)，BSD 与 Bochs 许可全文见 [`third_party/X87-LICENSE.txt`](third_party/X87-LICENSE.txt)。
