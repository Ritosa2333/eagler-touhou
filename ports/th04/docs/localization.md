# TH04 多语言

Option 第一页的语言行和 F12 的语言面板共用配置。支持日文、英文、简体中文和繁体中文。
网页可用 `?lang=ja-JP`、`?lang=en-US`、`?lang=zh-CN`、`?lang=zh-TW` 指定启动语言；无参数时读取存档设置。

原版标题、菜单贴图、右侧日文计分面板、HUD 数字及图标、Stage / Extra Stage、结局祝贺图文和署名保留原样。关卡奖励、得分登记和技术评价随语言切换。
日文游戏文本仍由原脚本和 CP932 字符串提供。网页通过 Canvas、Windows 通过 GDI 在运行时绘制字体，
半角 8×16、全角 16×16。无需外部位图字库。字形缓存只在运行时存在。

## 校对

修改 `portable` 中的 UTF-8 JSON，再从仓库根目录运行 `node scripts/generate-locales.mjs`，提交对应的 .inc 字符串表。
生成器检查框宽和行数，不生成任何字体资源。

- `locales.json`：练习、设置和录像等界面，顺序为简中、英文、日文、繁中。
- `MenuText.json`：原 CP932 字节的十六进制键，值依次为英文、简中、繁中。
- `StoryText.json`：同样的三列译文。D 为对话，另附原文字形数以控制逐字显示；S 为关卡副标题，T 和 M 为曲名及曲评。脚本中的空头像指令占用编号，不另配译文。
- `EndingText.json`：E 后为角色、机体、结局类型及从 0 开始的页码。原脚本仍负责等待、淡入淡出和翻页。

## 文本来源

剧情、关卡名和音乐室译文根据下列页面及原脚本整理，按游戏框宽重新分行、精简措辞并校对角色名。繁中以 OpenCC 转换为基础。结局按原脚本分页翻译。以下署名和许可对应各自来源的文本，不涉及原游戏素材。

- THBWiki 贡献者（[CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/)）：
  [博丽灵梦](https://thwiki.cc/index.php?oldid=736194)、[雾雨魔理沙](https://thwiki.cc/index.php?oldid=679801)、
  [灵梦 Extra](https://thwiki.cc/index.php?oldid=626802)、[魔理沙 Extra](https://thwiki.cc/index.php?oldid=898827)、
  [东方幻想乡/Music](https://thwiki.cc/index.php?oldid=834297)。
- Touhou Wiki on Fandom contributors（[CC BY-SA](https://www.fandom.com/licensing)）：
  [Reimu](https://touhou.fandom.com/wiki/Special:PermanentLink/191169)、[Marisa](https://touhou.fandom.com/wiki/Special:PermanentLink/191170)、
  [Reimu Extra](https://touhou.fandom.com/wiki/Special:PermanentLink/190876)、[Marisa Extra](https://touhou.fandom.com/wiki/Special:PermanentLink/190877)、
  [Music](https://touhou.fandom.com/wiki/Special:PermanentLink/184703)。
  结局参考：[Reimu Good](https://touhou.fandom.com/wiki/Special:PermanentLink/191648)、
  [Reimu Bad](https://touhou.fandom.com/wiki/Special:PermanentLink/191634)、
  [Marisa Good](https://touhou.fandom.com/wiki/Special:PermanentLink/191649)、
  [Marisa Bad](https://touhou.fandom.com/wiki/Special:PermanentLink/191647)。
