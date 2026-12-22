# TH05 多语言与字体

Option 第一页和练习器 F12 左下角共用语言设置。点击语言名或在 F12 中按 L 轮换。
选择保存在 thprac-uth05.ini 的 Display / Language。运行页的 ?lang=ja-JP、en-US、zh-CN、zh-TW 可覆盖本次启动。

网页使用共享字体和 Canvas，Windows 使用 GDI。普通字符半角 8×16、全角 16×16；
练习器只在第一次使用字形时绘制，切换语言时更新缓存。生成脚本不生成字体或图片。
原版标题菜单贴图、HUD 图标和署名等美术仍由游戏资源提供。

在 ports/th05 下运行 python scripts/generate-locales.py 更新字符串表，使用 --check 校验。
portable/locales.json 每行是简中、英文、日文、繁中。其他 JSON 按英文、简中、繁中排列；
日文通常沿用游戏脚本，音乐室等没有原文的地方另列日文。StoryText 的 D 键是 TX2 文件编号和正文偏移，
最后一项为原文的显示计数。EndingText 的 E 键是结局和自机编号、从零开始的页码。MenuText 的 x 键为原始 CP932 字节。

## 译文来源

依据以下版本核对脚本与曲目，按游戏原有框宽调整分句、译名和措辞。繁中在 OpenCC 转换基础上整理。
结局英文按原脚本分页翻译，旧作曲评部分采用节译。以下署名和许可仅对应各自的引用及改编文本。

- THBWiki 贡献者（[CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/)）：
  [博丽灵梦](https://thwiki.cc/Special:PermanentLink/626772)、[博丽灵梦 ExStory](https://thwiki.cc/Special:PermanentLink/626766)、[雾雨魔理沙](https://thwiki.cc/Special:PermanentLink/705206)、[雾雨魔理沙 ExStory](https://thwiki.cc/Special:PermanentLink/626767)、[魅魔](https://thwiki.cc/Special:PermanentLink/704505)、[魅魔 ExStory](https://thwiki.cc/Special:PermanentLink/626768)、[幽香](https://thwiki.cc/Special:PermanentLink/738403)、[幽香 ExStory](https://thwiki.cc/Special:PermanentLink/706791)、[东方怪绮谈/Music](https://thwiki.cc/Special:PermanentLink/834300)。
- Touhou Wiki on Fandom contributors（[CC BY-SA](https://www.fandom.com/licensing)）：
  [Reimu's Scenario](https://touhou.fandom.com/wiki/Special:PermanentLink/191178)、[Reimu's Extra](https://touhou.fandom.com/wiki/Special:PermanentLink/191179)、[Reimu's Bad Ending](https://touhou.fandom.com/wiki/Special:PermanentLink/191653)、[Reimu's Good Ending](https://touhou.fandom.com/wiki/Special:PermanentLink/191656)、[Reimu's Extra Ending](https://touhou.fandom.com/wiki/Special:PermanentLink/191665)、
  [Marisa's Scenario](https://touhou.fandom.com/wiki/Special:PermanentLink/191175)、[Marisa's Extra](https://touhou.fandom.com/wiki/Special:PermanentLink/191180)、[Marisa's Bad Ending](https://touhou.fandom.com/wiki/Special:PermanentLink/191651)、[Marisa's Good Ending](https://touhou.fandom.com/wiki/Special:PermanentLink/191662)、[Marisa's Extra Ending](https://touhou.fandom.com/wiki/Special:PermanentLink/191666)、
  [Mima's Scenario](https://touhou.fandom.com/wiki/Special:PermanentLink/191176)、[Mima's Extra](https://touhou.fandom.com/wiki/Special:PermanentLink/191181)、[Mima's Bad Ending](https://touhou.fandom.com/wiki/Special:PermanentLink/191652)、[Mima's Good Ending](https://touhou.fandom.com/wiki/Special:PermanentLink/191663)、[Mima's Extra Ending](https://touhou.fandom.com/wiki/Special:PermanentLink/191667)、
  [Yuuka's Scenario](https://touhou.fandom.com/wiki/Special:PermanentLink/191177)、[Yuuka's Extra](https://touhou.fandom.com/wiki/Special:PermanentLink/191182)、[Yuuka's Bad Ending](https://touhou.fandom.com/wiki/Special:PermanentLink/191655)、[Yuuka's Good Ending](https://touhou.fandom.com/wiki/Special:PermanentLink/199078)、[Yuuka's Extra Ending](https://touhou.fandom.com/wiki/Special:PermanentLink/191668)、[Mystic Square/Music](https://touhou.fandom.com/wiki/Special:PermanentLink/170210)。
