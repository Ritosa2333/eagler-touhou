# 共享字体与字形

`msgothic.ttc` 是 Ume Gothic（梅ゴシック）670 的 `ume-tgo4.ttf` 原始文件，仅改兼容文件名。文件内容为 TrueType，未包含 Microsoft MS Gothic。

来源：[Debian 上游归档](https://deb.debian.org/debian/pool/main/f/fonts-horai-umefont/fonts-horai-umefont_670.orig.tar.xz)。SHA-256：`46b4748d44e9038801c6d116ad7cc59271ef3c275785b385d541543e5db0f781`。

完整授权见 [Umefont.LICENSE.html](Umefont.LICENSE.html)。发布字体时同时附带该文件。Host 和正式发布默认共用此字体，调用方可显式提供其他合法字体。

各作保留的 Windows GDI 字形测量工具用于原作对照，不是 Web Runtime 的打包前置步骤。它们记录的原版字体名称不代表发布包需要微软字体。

`blend.bin` 与 `codepages.bin` 是共用栅格混色和 CP932／CP936 转码表，与 Web 的 th10 Runtime 一致。来源为已核对的不可变 Runtime `0361a3b200f1e7a5de9f9fdc78672e3a422b9e41fa443b479eb22b138a97d008`。SHA-256 分别为 `c24db3025b9c40b898464f3fcbc0bd4c2da6d98f7cf9d869802f5269ab87ae94`、`37bac4b17c210cc62858f8d88b6b94a7adc217d23d3bec9d8e54ced0ccba45c5`。

## Web 字体约定

原版与语言包的动态文字均从字体文件按需绘制，禁止生成、加载或分发预生成字形位图库，包括 `original-glyphs.bin`、`localized-glyphs.bin` 和 `font0.bin` 一类像素表。共享组件 [`RuntimeFontRaster`](../include/eagler/text/RuntimeFontRaster.hpp) 提供 CP932 和 Unicode 字形接口，使用 SDL_ttf 加载字体，并限制内存缓存。各作继续管理排版与合成。

字体子集仍使用 TTF、TTC、OTF 或浏览器支持的 WOFF 格式。CP932 等编码映射、混色表、运行时内存中的字形缓存，以及原作或翻译包既有的美术图片各按原职责使用。

Runtime 发布、语言包生成和浏览器语言包校验共用 [`runtime-fonts.mjs`](../contracts/runtime-fonts.mjs)，拒绝字形位图库。CI 的 [`资源检查`](../tests/runtime-font-policy-test.mjs) 配合 Runtime 与语言包生产／消费测试验证限制。字体变更还需在网页实际检查共享字体加载、原文及翻译显示。

Unifont 15.1.05 的共享 `unifont.otf` 用于 thprac，授权见 [OFL-Unifont.txt](OFL-Unifont.txt)。大小为 5,105,508 字节，SHA-256：`7b62b50acbb186689dc30c446ce4367b87d79489e9907b83255f9fbe0dcfb9e1`。语言包引用与共享文件字节一致的字体，其他合法字体随包提供字体文件和授权。
