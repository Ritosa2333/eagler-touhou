# 共享日文字体

`msgothic.ttc` 是 Ume Gothic（梅ゴシック）670 的 `ume-tgo4.ttf` 原始文件，仅改兼容文件名。文件内容为 TrueType，未包含 Microsoft MS Gothic。

来源：[Debian 上游归档](https://deb.debian.org/debian/pool/main/f/fonts-horai-umefont/fonts-horai-umefont_670.orig.tar.xz)。SHA-256：`46b4748d44e9038801c6d116ad7cc59271ef3c275785b385d541543e5db0f781`。

完整授权见 [Umefont.LICENSE.html](Umefont.LICENSE.html)。发布字体时同时附带该文件。Host 和正式发布默认共用此字体，调用方可显式提供其他合法字体。

各作保留的 Windows GDI 字形测量工具用于原作对照，不是 Web Runtime 的打包前置步骤。它们记录的原版字体名称不代表发布包需要微软字体。

`unifont.otf` 用于 thprac，授权见 [OFL-Unifont.txt](OFL-Unifont.txt)。

`blend.bin` 与 `codepages.bin` 是共用栅格混色和 CP932／CP936 转码表，与 Web 的 th10 Runtime 一致。来源为已核对的不可变 Runtime `0361a3b200f1e7a5de9f9fdc78672e3a422b9e41fa443b479eb22b138a97d008`。SHA-256 分别为 `c24db3025b9c40b898464f3fcbc0bd4c2da6d98f7cf9d869802f5269ab87ae94`、`37bac4b17c210cc62858f8d88b6b94a7adc217d23d3bec9d8e54ced0ccba45c5`。
