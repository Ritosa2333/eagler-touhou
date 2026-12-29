# 原生启动器的历史界面对照

此处按 2026 年 11 月 28 日的 Windows 控件图和后续复测整理。旧编号帮助定位当时的规格和样例。后来的需求、平台能力和实现可能已经改变。维护时查[原生界面](../../docs/dev/native-ui.md)与[启动器](../../docs/dev/native.md)。

网页基准为 [85941f0d56](https://github.com/Ritosa2333/eagler-touhou/tree/85941f0d564cf10378d2af6b14d41a000bd27612)。按同一视口、状态和语言对照。Pencil 导出图中的账号、历史记录和作品数可能不同。Flutter 的图像来自控件测试，实窗记录另列。旧版原生账号表单、个人主页与独立榜单均已[归档](../../native/archive/web-only/README.md)。

[当时的截图操作](https://github.com/Ritosa2333/eagler-touhou/blob/1a062ecceda31371e82c78829b886c23245fd4bc/native/README.md#截图复现) | [采集清单](#采集清单) | [视口对照](#视口对照) | [书架与导航](#书架与导航) | [游戏详情与设置](#游戏详情与设置) | [外观与字号](#外观与字号) | [联机大厅](#联机大厅) | [房间与时序](#房间与时序) | [云存档](#云存档) | [账号与返回](#账号与返回) | [公告与私信](#公告与私信) | [th09 评分](#th09-评分) | [系统与权限](#系统与权限) | [网页基准](#网页基准) | [验收记录](#验收记录)

## 采集清单

[原始记录](https://github.com/Ritosa2333/eagler-touhou/blob/1a062ecceda31371e82c78829b886c23245fd4bc/native/docs/evidence/current/README.md)

Windows 控件图使用 Flutter 3.50.1、游客会话和隔离偏好。清单记录 210 张图及源码哈希。源码迁移后，旧清单已无法验证当前构建。th10 触控另见[后续对照](../touch-controls-20261206/README.md)。

- [manifest.json](../../native/docs/evidence/current/manifest.json)
- 显示 | [桌面中文 1440 × 734](../../native/docs/evidence/current/game-settings/desktop-game-settings-display-zh-CN.png)、[手机中文 390 × 844](../../native/docs/evidence/current/game-settings/mobile-game-settings-display-zh-CN.png)
- 输入 | [桌面中文 1440 × 734](../../native/docs/evidence/current/game-settings/desktop-game-settings-input-zh-CN.png)、[手机中文 390 × 844](../../native/docs/evidence/current/game-settings/mobile-game-settings-input-zh-CN.png)
- 音量 | [桌面中文 1440 × 734](../../native/docs/evidence/current/game-settings/desktop-game-settings-volume-zh-CN.png)、[手机中文 390 × 844](../../native/docs/evidence/current/game-settings/mobile-game-settings-volume-zh-CN.png)
- 高级 | [桌面中文 1440 × 734](../../native/docs/evidence/current/game-settings/desktop-game-settings-advanced-zh-CN.png)、[手机中文 390 × 844](../../native/docs/evidence/current/game-settings/mobile-game-settings-advanced-zh-CN.png)
- 存档与录像 | [桌面中文 1440 × 734](../../native/docs/evidence/current/game-settings/desktop-game-files-zh-CN.png)、[手机中文 390 × 844](../../native/docs/evidence/current/game-settings/mobile-game-files-zh-CN.png)
- 书架 | [桌面中文 1440 × 734](../../native/docs/evidence/current/core/desktop-library.png)、[手机中文 390 × 844](../../native/docs/evidence/current/core/mobile-library.png)
- 游戏详情 | [桌面中文 1440 × 734](../../native/docs/evidence/current/core/desktop-game-detail.png)、[手机中文 390 × 844](../../native/docs/evidence/current/core/mobile-game-detail.png)
- 大厅 | [桌面中文 1440 × 734](../../native/docs/evidence/current/lobby/desktop-lobby-live.png)、[手机中文 390 × 844](../../native/docs/evidence/current/lobby/mobile-lobby-live.png)

## 视口对照

[原始记录](https://github.com/Ritosa2333/eagler-touhou/blob/1a062ecceda31371e82c78829b886c23245fd4bc/native/docs/comparison.md)

简中、英语和日语分别比较。游客公告、登录资料样例、公开大厅和双人等待室使用不同的数据来源。原表中标记缺图的状态未据此验收。

### 桌面 1440 × 734

- 书架 | [网页](../../native/docs/evidence/web/desktop-library.png)、[Pencil](../../native/docs/evidence/pencil/desktop-library.png)、[Flutter](../../native/docs/evidence/flutter/desktop-library.png)
- 界面语言 | [网页](../../native/docs/evidence/web/desktop-interface-language.png)、[Flutter](../../native/docs/evidence/flutter/desktop-interface-language.png)
- 英文书架 | [网页](../../native/docs/evidence/web/desktop-library-en.png)、[Flutter](../../native/docs/evidence/flutter/desktop-library-en.png)
- 日文书架 | [网页](../../native/docs/evidence/web/desktop-library-ja.png)、[Flutter](../../native/docs/evidence/flutter/desktop-library-ja.png)
- 最近游玩 | [网页](../../native/docs/evidence/web/desktop-library-recent.png)、[Flutter](../../native/docs/evidence/flutter/desktop-library-recent.png)
- th06 最后运行日期 | [网页](../../native/docs/evidence/web/desktop-game-last-played.png)、[Flutter](../../native/docs/evidence/flutter/desktop-game-last-played.png)
- 书架列表 | [网页](../../native/docs/evidence/web/desktop-library-list.png)、[Flutter](../../native/docs/evidence/flutter/desktop-library-list.png)
- 封面编号倒序 | [网页](../../native/docs/evidence/web/desktop-library-reverse.png)、[Flutter](../../native/docs/evidence/flutter/desktop-library-reverse.png)
- 列表编号倒序 | [网页](../../native/docs/evidence/web/desktop-library-list-reverse.png)、[Flutter](../../native/docs/evidence/flutter/desktop-library-list-reverse.png)
- 常见问题 | [网页](../../native/docs/evidence/web/desktop-site-faq.png)、[Flutter](../../native/docs/evidence/flutter/desktop-site-faq.png)
- 关于本站 | [网页](../../native/docs/evidence/web/desktop-site-about.png)、[Flutter](../../native/docs/evidence/flutter/desktop-site-about.png)
- 联机玩法介绍 | [网页](../../native/docs/evidence/web/desktop-site-guide.png)、[Flutter](../../native/docs/evidence/flutter/desktop-site-guide.png)
- 协作通用规则 | [网页](../../native/docs/evidence/web/desktop-site-guide-coop.png)、[Flutter](../../native/docs/evidence/flutter/desktop-site-guide-coop.png)
- 服务状态 | [网页](../../native/docs/evidence/web/desktop-site-uptime.png)、[Flutter](../../native/docs/evidence/flutter/desktop-site-uptime.png)
- 支持面板 | [网页](../../native/docs/evidence/web/desktop-site-donation.png)、[Flutter](../../native/docs/evidence/flutter/desktop-site-donation.png)
- 联机大厅 | [网页](../../native/docs/evidence/web/desktop-lobby-live.png)、[Flutter](../../native/docs/evidence/flutter/desktop-lobby-live.png)
- 超量目录单选 | [网页](../../native/docs/evidence/web/desktop-lobby-capped.png)、[Flutter](../../native/docs/evidence/flutter/desktop-lobby-capped.png)
- 退出旧房间 | [网页](../../native/docs/evidence/web/desktop-lobby-membership.png)、[Flutter](../../native/docs/evidence/flutter/desktop-lobby-membership.png)
- 花映塚大厅评分卡 | [网页](../../native/docs/evidence/web/desktop-lobby-rating-card.png)、[Flutter](../../native/docs/evidence/flutter/desktop-lobby-rating-card.png)
- 花映塚等待室评分卡 | [网页](../../native/docs/evidence/web/desktop-room-rating-card.png)、[Flutter](../../native/docs/evidence/flutter/desktop-room-rating-card.png)
- 花映塚排行榜评分卡 | [网页](../../native/docs/evidence/web/desktop-board-rating-card.png)、[Flutter](../../native/docs/evidence/flutter/desktop-board-rating-card.png)
- 大厅网络检查 | [网页](../../native/docs/evidence/web/desktop-network-check.png)、[Flutter](../../native/docs/evidence/flutter/desktop-network-check.png)
- 联机大厅 | 断连 | [网页](../../native/docs/evidence/web/desktop-lobby-disconnected.png)、[Flutter](../../native/docs/evidence/flutter/desktop-lobby-disconnected.png)
- 联机房间 | 等待开局 | [网页](../../native/docs/evidence/web/desktop-room-waiting.png)、[Flutter](../../native/docs/evidence/flutter/desktop-room-waiting.png)
- 联机房间 | 聊天 | [网页](../../native/docs/evidence/web/desktop-room-chat.png)、[Flutter](../../native/docs/evidence/flutter/desktop-room-chat.png)
- th06 详情 | [网页](../../native/docs/evidence/web/desktop-game-detail.png)、[Pencil](../../native/docs/evidence/pencil/desktop-game-detail.png)、[Flutter](../../native/docs/evidence/flutter/desktop-game-detail.png)
- 游客通关表 | [网页](../../native/docs/evidence/web/desktop-game-progress-guest.png)、[Flutter](../../native/docs/evidence/flutter/desktop-game-progress-guest.png)
- th07 通关表 | [网页](../../native/docs/evidence/web/desktop-game-progress.png)、[Flutter](../../native/docs/evidence/flutter/desktop-game-progress.png)
- th07 好友游玩记录 | [网页](../../native/docs/evidence/web/desktop-game-friend-activity.png)、[Flutter](../../native/docs/evidence/flutter/desktop-game-friend-activity.png)
- 符卡收取图 | [网页](../../native/docs/evidence/web/desktop-spell-map.png)、[Pencil](../../native/docs/evidence/pencil/desktop-spell-map.png)、[Flutter](../../native/docs/evidence/flutter/desktop-spell-map.png)
- 符卡列表 | [网页](../../native/docs/evidence/web/desktop-spell-list.png)、[Pencil](../../native/docs/evidence/pencil/desktop-spell-list.png)、[Flutter](../../native/docs/evidence/flutter/desktop-spell-list.png)
- 游戏设置 | [网页](../../native/docs/evidence/web/desktop-game-settings.png)、[Pencil](../../native/docs/evidence/pencil/desktop-game-settings.png)、[Flutter](../../native/docs/evidence/flutter/desktop-game-settings.png)
- 显示设置展开 | [网页](../../native/docs/evidence/web/desktop-game-settings-display.png)、[Flutter](../../native/docs/evidence/flutter/desktop-game-settings-display.png)
- 键盘改键 | [网页](../../native/docs/evidence/web/desktop-game-keyboard.png)、[Flutter](../../native/docs/evidence/flutter/desktop-game-keyboard.png)
- 手柄改键 | [网页](../../native/docs/evidence/web/desktop-game-gamepad.png)、[Flutter](../../native/docs/evidence/flutter/desktop-game-gamepad.png)
- th09 本地双人 | [网页](../../native/docs/evidence/web/desktop-th09-local-duel.png)、[Flutter](../../native/docs/evidence/flutter/desktop-th09-local-duel.png)
- th09 存档与录像设置 | [网页](../../native/docs/evidence/web/desktop-game-files.png)、[Flutter](../../native/docs/evidence/flutter/desktop-game-files.png)
- th09 录像管理空态 | [Flutter](../../native/docs/evidence/flutter/desktop-replay-manager-empty.png)
- th09 录像操作菜单 | [Flutter](../../native/docs/evidence/flutter/desktop-replay-manager-actions.png)
- th06 触控布局 | [网页](../../native/docs/evidence/web/desktop-touch-layout.png)、[Flutter](../../native/docs/evidence/flutter/desktop-touch-layout.png)
- th075 触控布局 | [网页](../../native/docs/evidence/web/desktop-touch-layout-fighting.png)、[Flutter](../../native/docs/evidence/flutter/desktop-touch-layout-fighting.png)
- 导入游戏资源 | [网页](../../native/docs/evidence/web/desktop-game-data-import.png)、[Flutter](../../native/docs/evidence/flutter/desktop-game-data-import.png)
- 登录 | [网页](../../native/docs/evidence/web/desktop-login.png)、[Flutter](../../native/docs/evidence/flutter/desktop-login.png)
- 注册账号 | [网页](../../native/docs/evidence/web/desktop-register.png)、[Flutter](../../native/docs/evidence/flutter/desktop-register.png)
- 重置密码 | [网页](../../native/docs/evidence/web/desktop-reset.png)、[Flutter](../../native/docs/evidence/flutter/desktop-reset.png)
- 注册同意条款 | [网页](../../native/docs/evidence/web/desktop-registration-terms.png)、[Flutter](../../native/docs/evidence/flutter/desktop-registration-terms.png)
- 注册隐私条款 | [网页](../../native/docs/evidence/web/desktop-privacy.png)、[Flutter](../../native/docs/evidence/flutter/desktop-registration-privacy.png)
- 公告预览 | [网页](../../native/docs/evidence/web/desktop-announcement-preview.png)、[Flutter](../../native/docs/evidence/flutter/desktop-announcement-preview.png)
- 私信游客预览 | [网页](../../native/docs/evidence/web/desktop-inbox-preview-guest.png)、[Flutter](../../native/docs/evidence/flutter/desktop-inbox-preview-guest.png)
- 私信登录态 | [网页 列表](../../native/docs/evidence/web/desktop-inbox-member.png)、[网页 对话](../../native/docs/evidence/web/desktop-inbox-thread.png)、[Pencil 列表](../../native/docs/evidence/pencil/desktop-inbox.png)、[Pencil 对话](../../native/docs/evidence/pencil/desktop-inbox-thread.png)、[Flutter 列表](../../native/docs/evidence/flutter/desktop-inbox-member.png)、[Flutter 对话](../../native/docs/evidence/flutter/desktop-inbox-thread.png)
- 公告 | [网页](../../native/docs/evidence/web/desktop-announcements-guest.png)、[Pencil](../../native/docs/evidence/pencil/desktop-message-center.png)、[Flutter](../../native/docs/evidence/flutter/desktop-announcements-guest.png)
- 个人主页 | 花映塚 | [网页](../../native/docs/evidence/web/desktop-profile-public.png)、[Flutter](../../native/docs/evidence/flutter/desktop-profile-public.png)
- WHR 走势 | [网页](../../native/docs/evidence/web/desktop-profile-whr.png)、[Pencil](../../native/docs/evidence/pencil/desktop-whr.png)、[Flutter](../../native/docs/evidence/flutter/desktop-profile-whr.png)
- 机体分对照 | [网页](../../native/docs/evidence/web/desktop-profile-whr-comparison.png)、[Flutter](../../native/docs/evidence/flutter/desktop-profile-whr-comparison.png)
- 逐局录像 | [网页](../../native/docs/evidence/web/desktop-profile-duel-replays.png)、[Flutter](../../native/docs/evidence/flutter/desktop-profile-duel-replays.png)
- 花映塚排行榜 | [网页](../../native/docs/evidence/web/desktop-th09-board.png)、[Flutter](../../native/docs/evidence/flutter/desktop-th09-board.png)
- 个人主页 | 全部作品 | [网页](../../native/docs/evidence/web/desktop-profile-all-games.png)、[Pencil](../../native/docs/evidence/pencil/desktop-profile.png)、[Flutter](../../native/docs/evidence/flutter/desktop-profile-all-games.png)
- 云存档 | [网页](../../native/docs/evidence/web/desktop-cloud-saves.png)、[Flutter](../../native/docs/evidence/flutter/desktop-cloud-saves.png)
- 粉丝列表 | [网页](../../native/docs/evidence/web/desktop-profile-social-followers.png)、[Flutter](../../native/docs/evidence/flutter/desktop-profile-social-followers.png)
- 个人资料编辑 | [网页](../../native/docs/evidence/web/desktop-profile-edit.png)、[Flutter](../../native/docs/evidence/flutter/desktop-profile-edit.png)

### 手机 390 × 844

- 书架 | [网页](../../native/docs/evidence/web/mobile-library.png)、[Pencil](../../native/docs/evidence/pencil/mobile-library.png)、[Flutter](../../native/docs/evidence/flutter/mobile-library.png)
- 界面语言 | [网页](../../native/docs/evidence/web/mobile-interface-language.png)、[Flutter](../../native/docs/evidence/flutter/mobile-interface-language.png)
- 游客主页 | [网页](../../native/docs/evidence/web/mobile-home-guest.png)、[Pencil](../../native/docs/evidence/pencil/mobile-home-guest.png)、[Flutter](../../native/docs/evidence/flutter/mobile-home-guest.png)
- 主页语言设置 | [网页](../../native/docs/evidence/web/mobile-home-language.png)、[Pencil](../../native/docs/evidence/pencil/mobile-home-expanded.png)、[Flutter](../../native/docs/evidence/flutter/mobile-home-language.png)
- 英文书架 | [网页](../../native/docs/evidence/web/mobile-library-en.png)、[Flutter](../../native/docs/evidence/flutter/mobile-library-en.png)
- 日文书架 | [网页](../../native/docs/evidence/web/mobile-library-ja.png)、[Flutter](../../native/docs/evidence/flutter/mobile-library-ja.png)
- 最近游玩 | [网页](../../native/docs/evidence/web/mobile-library-recent.png)、[Flutter](../../native/docs/evidence/flutter/mobile-library-recent.png)
- th06 最后运行日期 | [网页](../../native/docs/evidence/web/mobile-game-last-played.png)、[Flutter](../../native/docs/evidence/flutter/mobile-game-last-played.png)
- 书架列表 | [网页](../../native/docs/evidence/web/mobile-library-list.png)、[Flutter](../../native/docs/evidence/flutter/mobile-library-list.png)
- 封面编号倒序 | [网页](../../native/docs/evidence/web/mobile-library-reverse.png)、[Flutter](../../native/docs/evidence/flutter/mobile-library-reverse.png)
- 列表编号倒序 | [网页](../../native/docs/evidence/web/mobile-library-list-reverse.png)、[Flutter](../../native/docs/evidence/flutter/mobile-library-list-reverse.png)
- 站点菜单 | [网页](../../native/docs/evidence/web/mobile-library-drawer.png)、[Pencil](../../native/docs/evidence/pencil/mobile-drawer-guest.png)、[Flutter](../../native/docs/evidence/flutter/mobile-library-drawer.png)
- 常见问题 | [网页](../../native/docs/evidence/web/mobile-site-faq.png)、[Flutter](../../native/docs/evidence/flutter/mobile-site-faq.png)
- 关于本站 | [网页](../../native/docs/evidence/web/mobile-site-about.png)、[Flutter](../../native/docs/evidence/flutter/mobile-site-about.png)
- 联机玩法介绍 | [网页](../../native/docs/evidence/web/mobile-site-guide.png)、[Flutter](../../native/docs/evidence/flutter/mobile-site-guide.png)
- 协作通用规则 | [网页](../../native/docs/evidence/web/mobile-site-guide-coop.png)、[Flutter](../../native/docs/evidence/flutter/mobile-site-guide-coop.png)
- 服务状态 | [网页](../../native/docs/evidence/web/mobile-site-uptime.png)、[Flutter](../../native/docs/evidence/flutter/mobile-site-uptime.png)
- 联机大厅 | [网页](../../native/docs/evidence/web/mobile-lobby-live.png)、[Flutter](../../native/docs/evidence/flutter/mobile-lobby-live.png)
- 超量目录单选 | [网页](../../native/docs/evidence/web/mobile-lobby-capped.png)、[Flutter](../../native/docs/evidence/flutter/mobile-lobby-capped.png)
- 退出旧房间 | [网页](../../native/docs/evidence/web/mobile-lobby-membership.png)、[Flutter](../../native/docs/evidence/flutter/mobile-lobby-membership.png)
- 花映塚大厅评分卡 | [网页](../../native/docs/evidence/web/mobile-lobby-rating-card.png)、[Flutter](../../native/docs/evidence/flutter/mobile-lobby-rating-card.png)
- 花映塚等待室评分卡 | [网页](../../native/docs/evidence/web/mobile-room-rating-card.png)、[Flutter](../../native/docs/evidence/flutter/mobile-room-rating-card.png)
- 花映塚排行榜评分卡 | [网页](../../native/docs/evidence/web/mobile-board-rating-card.png)、[Flutter](../../native/docs/evidence/flutter/mobile-board-rating-card.png)
- 大厅网络检查 | [网页](../../native/docs/evidence/web/mobile-network-check.png)、[Flutter](../../native/docs/evidence/flutter/mobile-network-check.png)
- 联机大厅 | 断连 | [网页](../../native/docs/evidence/web/mobile-lobby-disconnected.png)、[Flutter](../../native/docs/evidence/flutter/mobile-lobby-disconnected.png)
- 联机房间 | 等待开局 | [网页](../../native/docs/evidence/web/mobile-room-waiting.png)、[Flutter](../../native/docs/evidence/flutter/mobile-room-waiting.png)
- 联机房间 | 聊天 | [网页](../../native/docs/evidence/web/mobile-room-chat.png)、[Flutter](../../native/docs/evidence/flutter/mobile-room-chat.png)
- th06 详情 | [网页](../../native/docs/evidence/web/mobile-game-detail.png)、[Pencil](../../native/docs/evidence/pencil/mobile-game-detail.png)、[Flutter](../../native/docs/evidence/flutter/mobile-game-detail.png)
- 游客通关表 | [网页](../../native/docs/evidence/web/mobile-game-progress-guest.png)、[Flutter](../../native/docs/evidence/flutter/mobile-game-progress-guest.png)
- th07 通关表 | [网页](../../native/docs/evidence/web/mobile-game-progress.png)、[Flutter](../../native/docs/evidence/flutter/mobile-game-progress.png)
- th07 好友游玩记录 | [网页](../../native/docs/evidence/web/mobile-game-friend-activity.png)、[Flutter](../../native/docs/evidence/flutter/mobile-game-friend-activity.png)
- 符卡收取图 | [网页](../../native/docs/evidence/web/mobile-spell-map.png)、[Pencil](../../native/docs/evidence/pencil/mobile-spell-map.png)、[Flutter](../../native/docs/evidence/flutter/mobile-spell-map.png)
- 符卡列表 | [网页](../../native/docs/evidence/web/mobile-spell-list.png)、[Pencil](../../native/docs/evidence/pencil/mobile-spell-list.png)、[Flutter](../../native/docs/evidence/flutter/mobile-spell-list.png)
- 游戏设置 | [网页](../../native/docs/evidence/web/mobile-game-settings.png)、[Pencil](../../native/docs/evidence/pencil/mobile-game-settings.png)、[Flutter](../../native/docs/evidence/flutter/mobile-game-settings.png)
- 键盘改键 | [网页](../../native/docs/evidence/web/mobile-game-keyboard.png)、[Flutter](../../native/docs/evidence/flutter/mobile-game-keyboard.png)
- 手柄改键 | [网页](../../native/docs/evidence/web/mobile-game-gamepad.png)、[Flutter](../../native/docs/evidence/flutter/mobile-game-gamepad.png)
- th09 本地双人 | [网页](../../native/docs/evidence/web/mobile-th09-local-duel.png)、[Flutter](../../native/docs/evidence/flutter/mobile-th09-local-duel.png)
- th09 存档与录像设置 | [网页](../../native/docs/evidence/web/mobile-game-files.png)、[Flutter](../../native/docs/evidence/flutter/mobile-game-files.png)
- th09 录像管理空态 | [Flutter](../../native/docs/evidence/flutter/mobile-replay-manager-empty.png)
- th09 录像操作菜单 | [Flutter](../../native/docs/evidence/flutter/mobile-replay-manager-actions.png)
- th06 触控布局 | [网页](../../native/docs/evidence/web/mobile-touch-layout.png)、[Flutter](../../native/docs/evidence/flutter/mobile-touch-layout.png)
- th075 触控布局 | [网页](../../native/docs/evidence/web/mobile-touch-layout-fighting.png)、[Flutter](../../native/docs/evidence/flutter/mobile-touch-layout-fighting.png)
- 导入游戏资源 | [网页](../../native/docs/evidence/web/mobile-game-data-import.png)、[Flutter](../../native/docs/evidence/flutter/mobile-game-data-import.png)
- 登录 | [网页](../../native/docs/evidence/web/mobile-login.png)、[Flutter](../../native/docs/evidence/flutter/mobile-login.png)
- 注册账号 | [网页](../../native/docs/evidence/web/mobile-register.png)、[Flutter](../../native/docs/evidence/flutter/mobile-register.png)
- 重置密码 | [网页](../../native/docs/evidence/web/mobile-reset.png)、[Flutter](../../native/docs/evidence/flutter/mobile-reset.png)
- 注册同意条款 | [网页](../../native/docs/evidence/web/mobile-registration-terms.png)、[Flutter](../../native/docs/evidence/flutter/mobile-registration-terms.png)
- 注册隐私条款 | [网页](../../native/docs/evidence/web/mobile-privacy.png)、[Flutter](../../native/docs/evidence/flutter/mobile-registration-privacy.png)
- 公告 | [网页](../../native/docs/evidence/web/mobile-announcements-guest.png)、[Pencil](../../native/docs/evidence/pencil/mobile-announcement.png)、[Flutter](../../native/docs/evidence/flutter/mobile-announcements-guest.png)
- 个人主页 | 花映塚 | [网页](../../native/docs/evidence/web/mobile-profile-public.png)、[Flutter](../../native/docs/evidence/flutter/mobile-profile-public.png)
- WHR 走势 | [网页](../../native/docs/evidence/web/mobile-profile-whr.png)、[Pencil](../../native/docs/evidence/pencil/mobile-whr.png)、[Flutter](../../native/docs/evidence/flutter/mobile-profile-whr.png)
- 机体分对照 | [网页](../../native/docs/evidence/web/mobile-profile-whr-comparison.png)、[Flutter](../../native/docs/evidence/flutter/mobile-profile-whr-comparison.png)
- 逐局录像 | [网页](../../native/docs/evidence/web/mobile-profile-duel-replays.png)、[Pencil](../../native/docs/evidence/pencil/mobile-match-record.png)、[Flutter](../../native/docs/evidence/flutter/mobile-profile-duel-replays.png)
- 花映塚排行榜 | [网页](../../native/docs/evidence/web/mobile-th09-board.png)、[Flutter](../../native/docs/evidence/flutter/mobile-th09-board.png)
- 个人主页 | 全部作品 | [网页](../../native/docs/evidence/web/mobile-profile-all-games.png)、[Pencil](../../native/docs/evidence/pencil/mobile-profile.png)、[Flutter](../../native/docs/evidence/flutter/mobile-profile-all-games.png)
- 云存档 | [网页](../../native/docs/evidence/web/mobile-cloud-saves.png)、[Flutter](../../native/docs/evidence/flutter/mobile-cloud-saves.png)
- 粉丝列表 | [网页](../../native/docs/evidence/web/mobile-profile-social-followers.png)、[Flutter](../../native/docs/evidence/flutter/mobile-profile-social-followers.png)
- 个人资料编辑 | [网页](../../native/docs/evidence/web/mobile-profile-edit.png)、[Flutter](../../native/docs/evidence/flutter/mobile-profile-edit.png)

### 手机窄屏 320 × 640

- 书架 | [网页](../../native/docs/evidence/web/mobile-narrow-library.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-library.png)
- 界面语言 | [网页](../../native/docs/evidence/web/mobile-narrow-interface-language.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-interface-language.png)
- 游客主页 | [网页](../../native/docs/evidence/web/mobile-narrow-home-guest.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-home-guest.png)
- 主页语言设置 | [网页](../../native/docs/evidence/web/mobile-narrow-home-language.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-home-language.png)
- 英文书架 | [网页](../../native/docs/evidence/web/mobile-narrow-library-en.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-library-en.png)
- 日文书架 | [网页](../../native/docs/evidence/web/mobile-narrow-library-ja.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-library-ja.png)
- 最近游玩 | [网页](../../native/docs/evidence/web/mobile-narrow-library-recent.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-library-recent.png)
- th06 最后运行日期 | [网页](../../native/docs/evidence/web/mobile-narrow-game-last-played.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-game-last-played.png)
- 书架列表 | [网页](../../native/docs/evidence/web/mobile-narrow-library-list.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-library-list.png)
- 封面编号倒序 | [网页](../../native/docs/evidence/web/mobile-narrow-library-reverse.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-library-reverse.png)
- 列表编号倒序 | [网页](../../native/docs/evidence/web/mobile-narrow-library-list-reverse.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-library-list-reverse.png)
- 站点菜单 | [网页](../../native/docs/evidence/web/mobile-narrow-library-drawer.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-library-drawer.png)
- 常见问题 | [网页](../../native/docs/evidence/web/mobile-narrow-site-faq.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-site-faq.png)
- 关于本站 | [网页](../../native/docs/evidence/web/mobile-narrow-site-about.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-site-about.png)
- 联机玩法介绍 | [网页](../../native/docs/evidence/web/mobile-narrow-site-guide.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-site-guide.png)
- 协作通用规则 | [网页](../../native/docs/evidence/web/mobile-narrow-site-guide-coop.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-site-guide-coop.png)
- 服务状态 | [网页](../../native/docs/evidence/web/mobile-narrow-site-uptime.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-site-uptime.png)
- 联机大厅 | [网页](../../native/docs/evidence/web/mobile-narrow-lobby-live.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-lobby-live.png)
- 超量目录单选 | [网页](../../native/docs/evidence/web/mobile-narrow-lobby-capped.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-lobby-capped.png)
- 退出旧房间 | [网页](../../native/docs/evidence/web/mobile-narrow-lobby-membership.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-lobby-membership.png)
- 花映塚大厅评分卡 | [网页](../../native/docs/evidence/web/mobile-narrow-lobby-rating-card.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-lobby-rating-card.png)
- 花映塚等待室评分卡 | [网页](../../native/docs/evidence/web/mobile-narrow-room-rating-card.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-room-rating-card.png)
- 花映塚排行榜评分卡 | [网页](../../native/docs/evidence/web/mobile-narrow-board-rating-card.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-board-rating-card.png)
- 大厅网络检查 | [网页](../../native/docs/evidence/web/mobile-narrow-network-check.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-network-check.png)
- 联机大厅 | 断连 | [网页](../../native/docs/evidence/web/mobile-narrow-lobby-disconnected.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-lobby-disconnected.png)
- 联机房间 | 等待开局 | [网页](../../native/docs/evidence/web/mobile-narrow-room-waiting.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-room-waiting.png)
- 联机房间 | 聊天 | [网页](../../native/docs/evidence/web/mobile-narrow-room-chat.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-room-chat.png)
- th06 详情 | [网页](../../native/docs/evidence/web/mobile-narrow-game-detail.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-game-detail.png)
- 游客通关表 | [网页](../../native/docs/evidence/web/mobile-narrow-game-progress-guest.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-game-progress-guest.png)
- th07 通关表 | [网页](../../native/docs/evidence/web/mobile-narrow-game-progress.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-game-progress.png)
- th07 好友游玩记录 | [网页](../../native/docs/evidence/web/mobile-narrow-game-friend-activity.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-game-friend-activity.png)
- 符卡收取图 | [网页](../../native/docs/evidence/web/mobile-narrow-spell-map.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-spell-map.png)
- 符卡列表 | [网页](../../native/docs/evidence/web/mobile-narrow-spell-list.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-spell-list.png)
- 游戏设置 | [网页](../../native/docs/evidence/web/mobile-narrow-game-settings.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-game-settings.png)
- 键盘改键 | [网页](../../native/docs/evidence/web/mobile-narrow-game-keyboard.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-game-keyboard.png)
- 手柄改键 | [网页](../../native/docs/evidence/web/mobile-narrow-game-gamepad.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-game-gamepad.png)
- th09 本地双人 | [网页](../../native/docs/evidence/web/mobile-narrow-th09-local-duel.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-th09-local-duel.png)
- th09 存档与录像设置 | [网页](../../native/docs/evidence/web/mobile-narrow-game-files.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-game-files.png)
- th09 录像管理空态 | [Flutter](../../native/docs/evidence/flutter/mobile-narrow-replay-manager-empty.png)
- th09 录像操作菜单 | [Flutter](../../native/docs/evidence/flutter/mobile-narrow-replay-manager-actions.png)
- th06 触控布局 | [网页](../../native/docs/evidence/web/mobile-narrow-touch-layout.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-touch-layout.png)
- th075 触控布局 | [网页](../../native/docs/evidence/web/mobile-narrow-touch-layout-fighting.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-touch-layout-fighting.png)
- 导入游戏资源 | [网页](../../native/docs/evidence/web/mobile-narrow-game-data-import.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-game-data-import.png)
- 登录 | [网页](../../native/docs/evidence/web/mobile-narrow-login.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-login.png)
- 注册账号 | [网页](../../native/docs/evidence/web/mobile-narrow-register.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-register.png)
- 重置密码 | [网页](../../native/docs/evidence/web/mobile-narrow-reset.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-reset.png)
- 注册同意条款 | [网页](../../native/docs/evidence/web/mobile-narrow-registration-terms.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-registration-terms.png)
- 注册隐私条款 | [网页](../../native/docs/evidence/web/mobile-narrow-privacy.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-registration-privacy.png)
- 公告 | [网页](../../native/docs/evidence/web/mobile-narrow-announcements-guest.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-announcements-guest.png)
- 个人主页 | 花映塚 | [网页](../../native/docs/evidence/web/mobile-narrow-profile-public.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-profile-public.png)
- WHR 走势 | [网页](../../native/docs/evidence/web/mobile-narrow-profile-whr.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-profile-whr.png)
- 机体分对照 | [网页](../../native/docs/evidence/web/mobile-narrow-profile-whr-comparison.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-profile-whr-comparison.png)
- 逐局录像 | [网页](../../native/docs/evidence/web/mobile-narrow-profile-duel-replays.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-profile-duel-replays.png)
- 花映塚排行榜 | [网页](../../native/docs/evidence/web/mobile-narrow-th09-board.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-th09-board.png)
- 个人主页 | 全部作品 | [网页](../../native/docs/evidence/web/mobile-narrow-profile-all-games.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-profile-all-games.png)
- 云存档 | [网页](../../native/docs/evidence/web/mobile-narrow-cloud-saves.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-cloud-saves.png)
- 粉丝列表 | [网页](../../native/docs/evidence/web/mobile-narrow-profile-social-followers.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-profile-social-followers.png)
- 个人资料编辑 | [网页](../../native/docs/evidence/web/mobile-narrow-profile-edit.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-profile-edit.png)
- [网页截图与元素坐标总清单](../../native/docs/evidence/web/manifest.json)、[Pencil 导出清单](../../native/docs/evidence/pencil/manifest.json)
- 账户安全 | [desktop-account-security](../../native/docs/evidence/web/desktop-account-security.png)、[desktop-account-security](../../native/docs/evidence/flutter/desktop-account-security.png)
- 账户安全 | 密码区 | [desktop-account-security-password](../../native/docs/evidence/web/desktop-account-security-password.png)、[desktop-account-security-password](../../native/docs/evidence/flutter/desktop-account-security-password.png)
- 账户安全 | [mobile-account-security](../../native/docs/evidence/web/mobile-account-security.png)、[mobile-account-security](../../native/docs/evidence/flutter/mobile-account-security.png)
- 账户安全 | 密码区 | [mobile-account-security-password](../../native/docs/evidence/web/mobile-account-security-password.png)、[mobile-account-security-password](../../native/docs/evidence/flutter/mobile-account-security-password.png)
- 账户安全 | [mobile-narrow-account-security](../../native/docs/evidence/web/mobile-narrow-account-security.png)、[mobile-narrow-account-security](../../native/docs/evidence/flutter/mobile-narrow-account-security.png)
- 账户安全 | 密码区 | [mobile-narrow-account-security-password](../../native/docs/evidence/web/mobile-narrow-account-security-password.png)、[mobile-narrow-account-security-password](../../native/docs/evidence/flutter/mobile-narrow-account-security-password.png)

### 游戏设置三语

- 1440 × 734 英文 | [网页显示设置](../../native/docs/evidence/web/desktop-game-settings-display-en.png)、[Flutter 显示设置](../../native/docs/evidence/flutter/desktop-game-settings-display-en.png)、[网页存档与录像](../../native/docs/evidence/web/desktop-game-files-en.png)、[Flutter 存档与录像](../../native/docs/evidence/flutter/desktop-game-files-en.png)
- 390 × 844 日文 | [网页显示设置](../../native/docs/evidence/web/mobile-game-settings-display-ja.png)、[Flutter 显示设置](../../native/docs/evidence/flutter/mobile-game-settings-display-ja.png)、[网页存档与录像](../../native/docs/evidence/web/mobile-game-files-ja.png)、[Flutter 存档与录像](../../native/docs/evidence/flutter/mobile-game-files-ja.png)
- 320 × 640 英文 | [网页显示设置](../../native/docs/evidence/web/mobile-narrow-game-settings-display-en.png)、[Flutter 显示设置](../../native/docs/evidence/flutter/mobile-narrow-game-settings-display-en.png)、[网页存档与录像](../../native/docs/evidence/web/mobile-narrow-game-files-en.png)、[Flutter 存档与录像](../../native/docs/evidence/flutter/mobile-narrow-game-files-en.png)

### 改键与录像管理三语

- 1440 × 734 英文 | [键盘 网页](../../native/docs/evidence/web/desktop-game-keyboard-en.png)、[键盘 Flutter](../../native/docs/evidence/flutter/desktop-game-keyboard-en.png)、[手柄 网页](../../native/docs/evidence/web/desktop-game-gamepad-en.png)、[手柄 Flutter](../../native/docs/evidence/flutter/desktop-game-gamepad-en.png)、[本地双人 网页](../../native/docs/evidence/web/desktop-th09-local-duel-en.png)、[本地双人 Flutter](../../native/docs/evidence/flutter/desktop-th09-local-duel-en.png)、[录像空态 网页](../../native/docs/evidence/web/desktop-replay-manager-empty-en.png)、[录像空态 Flutter](../../native/docs/evidence/flutter/desktop-replay-manager-empty-en.png)
- 390 × 844 日文 | [键盘 网页](../../native/docs/evidence/web/mobile-game-keyboard-ja.png)、[键盘 Flutter](../../native/docs/evidence/flutter/mobile-game-keyboard-ja.png)、[手柄 网页](../../native/docs/evidence/web/mobile-game-gamepad-ja.png)、[手柄 Flutter](../../native/docs/evidence/flutter/mobile-game-gamepad-ja.png)、[本地双人 网页](../../native/docs/evidence/web/mobile-th09-local-duel-ja.png)、[本地双人 Flutter](../../native/docs/evidence/flutter/mobile-th09-local-duel-ja.png)、[录像空态 网页](../../native/docs/evidence/web/mobile-replay-manager-empty-ja.png)、[录像空态 Flutter](../../native/docs/evidence/flutter/mobile-replay-manager-empty-ja.png)
- 320 × 640 英文 | [键盘 网页](../../native/docs/evidence/web/mobile-narrow-game-keyboard-en.png)、[键盘 Flutter](../../native/docs/evidence/flutter/mobile-narrow-game-keyboard-en.png)、[手柄 网页](../../native/docs/evidence/web/mobile-narrow-game-gamepad-en.png)、[手柄 Flutter](../../native/docs/evidence/flutter/mobile-narrow-game-gamepad-en.png)、[本地双人 网页](../../native/docs/evidence/web/mobile-narrow-th09-local-duel-en.png)、[本地双人 Flutter](../../native/docs/evidence/flutter/mobile-narrow-th09-local-duel-en.png)、[录像空态 网页](../../native/docs/evidence/web/mobile-narrow-replay-manager-empty-en.png)、[录像空态 Flutter](../../native/docs/evidence/flutter/mobile-narrow-replay-manager-empty-en.png)
- [空文件导入提示](../../native/docs/evidence/flutter/mobile-narrow-replay-manager-invalid-en.png)、[导入真实录像后的菜单](../../native/docs/evidence/flutter/mobile-narrow-replay-manager-actions-en.png)

### 云存档三语

- 桌面英文 | [网页](../../native/docs/evidence/web/desktop-cloud-saves-en.png)、[Flutter](../../native/docs/evidence/flutter/desktop-cloud-saves-en.png)
- 390 px 日文 | [网页](../../native/docs/evidence/web/mobile-cloud-saves-ja.png)、[Flutter](../../native/docs/evidence/flutter/mobile-cloud-saves-ja.png)
- 320 px 英文 | [网页](../../native/docs/evidence/web/mobile-narrow-cloud-saves-en.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-cloud-saves-en.png)
- 桌面英文展开文件 | [网页](../../native/docs/evidence/web/desktop-cloud-files-en.png)、[Flutter](../../native/docs/evidence/flutter/desktop-cloud-files-en.png)
- 390 px 日文展开文件 | [网页](../../native/docs/evidence/web/mobile-cloud-files-ja.png)、[Flutter](../../native/docs/evidence/flutter/mobile-cloud-files-ja.png)
- 320 px 英文展开文件 | [网页](../../native/docs/evidence/web/mobile-narrow-cloud-files-en.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-cloud-files-en.png)
- [英文](../../native/docs/evidence/flutter/mobile-narrow-cloud-conflict-en.png)、[日文](../../native/docs/evidence/flutter/mobile-cloud-conflict-ja.png)

### 通关与符卡三语

- 320 × 640 英文 | [通关进度 网页](../../native/docs/evidence/web/mobile-narrow-game-progress-en.png)、[通关进度 Flutter](../../native/docs/evidence/flutter/mobile-narrow-game-progress-en.png)、[符卡收取图 网页](../../native/docs/evidence/web/mobile-narrow-spell-map-en.png)、[符卡收取图 Flutter](../../native/docs/evidence/flutter/mobile-narrow-spell-map-en.png)、[符卡列表 网页](../../native/docs/evidence/web/mobile-narrow-spell-list-en.png)、[符卡列表 Flutter](../../native/docs/evidence/flutter/mobile-narrow-spell-list-en.png)
- 390 × 844 日文 | [通关进度 网页](../../native/docs/evidence/web/mobile-game-progress-ja.png)、[通关进度 Flutter](../../native/docs/evidence/flutter/mobile-game-progress-ja.png)、[符卡收取图 网页](../../native/docs/evidence/web/mobile-spell-map-ja.png)、[符卡收取图 Flutter](../../native/docs/evidence/flutter/mobile-spell-map-ja.png)、[符卡列表 网页](../../native/docs/evidence/web/mobile-spell-list-ja.png)、[符卡列表 Flutter](../../native/docs/evidence/flutter/mobile-spell-list-ja.png)
- [传统模式](../../native/docs/evidence/flutter/mobile-narrow-th15-legacy.png)、[绀珠传模式](../../native/docs/evidence/flutter/mobile-narrow-th15-pointdevice.png)

### 通关表刷新与符卡焦点

- [刷新后的通关表](../../native/docs/evidence/flutter/mobile-narrow-refreshed.png)
- [桌面焦点](../../native/docs/evidence/flutter/desktop-spell-keyboard.png)、[窄屏焦点](../../native/docs/evidence/flutter/mobile-narrow-en-spell-keyboard.png)

### 真实存档通关状态

- th08，320 × 640 英文 | [网页](../../native/docs/evidence/web/mobile-narrow-real-progress-th08.png)、[Flutter](../../native/docs/evidence/flutter/real-progress-th08.png)
- th10，1440 × 734 英文 | [网页](../../native/docs/evidence/web/desktop-real-progress-th10.png)、[Flutter](../../native/docs/evidence/flutter/real-progress-th10.png)
- th11，320 × 640 英文 | [网页](../../native/docs/evidence/web/mobile-narrow-real-progress-th11.png)、[Flutter](../../native/docs/evidence/flutter/real-progress-th11.png)
- th12，390 × 844 日文 | [网页](../../native/docs/evidence/web/mobile-real-progress-th12.png)、[Flutter](../../native/docs/evidence/flutter/real-progress-th12.png)

### th08 符卡收取

- 320 × 640 英文 | [符卡练习 收取图](../../native/docs/evidence/flutter/mobile-narrow-th08-spell-practice.png)、[Last Word 收取图](../../native/docs/evidence/flutter/mobile-narrow-th08-last-word.png)、[Last Word 列表](../../native/docs/evidence/flutter/mobile-narrow-th08-last-word-list.png)
- 390 × 844 日文 | [符卡练习 收取图](../../native/docs/evidence/flutter/mobile-th08-spell-practice.png)、[Last Word](../../native/docs/evidence/flutter/mobile-th08-last-word.png)
- 1440 × 734 中文 | [符卡练习 收取图](../../native/docs/evidence/flutter/desktop-th08-spell-practice.png)、[Last Word](../../native/docs/evidence/flutter/desktop-th08-last-word.png)

### 通关表亮暗层次

- 320 × 640 | [亮色未读取](../../native/docs/evidence/flutter/mobile-narrow-light-game-progress-guest.png)、[亮色记录与符卡](../../native/docs/evidence/flutter/mobile-narrow-light-game-progress.png)
- 390 × 844 | [亮色未读取](../../native/docs/evidence/flutter/mobile-light-game-progress-guest.png)、[亮色记录与符卡](../../native/docs/evidence/flutter/mobile-light-game-progress.png)
- 1440 × 734 | [亮色未读取](../../native/docs/evidence/flutter/desktop-light-game-progress-guest.png)、[亮色记录与符卡](../../native/docs/evidence/flutter/desktop-light-game-progress.png)
- [桌面配色](../../native/docs/evidence/windows/progress-light.jpg)、[竖屏收缩](../../native/docs/evidence/windows/portrait-progress-light.jpg)

### 游戏资源导入三语

- 320 × 640 英文 | [导入 网页](../../native/docs/evidence/web/mobile-narrow-game-package-import-en.png)、[导入 Flutter](../../native/docs/evidence/flutter/mobile-narrow-game-package-import.png)、[备用下载地址 网页](../../native/docs/evidence/web/mobile-narrow-game-package-reference-en.png)、[备用下载地址 Flutter](../../native/docs/evidence/flutter/mobile-narrow-game-package-reference.png)
- 390 × 844 日文 | [导入 网页](../../native/docs/evidence/web/mobile-game-package-import-ja.png)、[导入 Flutter](../../native/docs/evidence/flutter/mobile-game-package-import.png)、[备用下载地址 网页](../../native/docs/evidence/web/mobile-game-package-reference-ja.png)、[备用下载地址 Flutter](../../native/docs/evidence/flutter/mobile-game-package-reference.png)
- 1440 × 734 中文 | [导入 网页](../../native/docs/evidence/web/desktop-game-package-import-zh.png)、[导入 Flutter](../../native/docs/evidence/flutter/desktop-game-package-import.png)、[备用下载地址 网页](../../native/docs/evidence/web/desktop-game-package-reference-zh.png)、[备用下载地址 Flutter](../../native/docs/evidence/flutter/desktop-game-package-reference.png)

### 详情首屏整改

- 1440 × 734 暗色 | [网页](../../native/docs/evidence/web/desktop-game-detail-entry.png)、[整改前](../../native/docs/evidence/flutter/desktop-detail-layout-before.png)、[当前整改](../../native/docs/evidence/flutter/desktop-detail-layout-after.png)、[测量 坐标](../../native/docs/evidence/flutter/desktop-detail-layout.json)
- 1440 × 734 亮色 | [网页](../../native/docs/evidence/web/desktop-game-detail-entry-light.png)、[整改前](../../native/docs/evidence/flutter/desktop-light-detail-layout-before.png)、[当前整改](../../native/docs/evidence/flutter/desktop-light-detail-layout-after.png)、[测量 坐标](../../native/docs/evidence/flutter/desktop-light-detail-layout.json)
- 390 × 844 暗色 | [网页](../../native/docs/evidence/web/mobile-game-detail-entry.png)、[整改前](../../native/docs/evidence/flutter/mobile-detail-layout-before.png)、[当前整改](../../native/docs/evidence/flutter/mobile-detail-layout-after.png)、[测量 坐标](../../native/docs/evidence/flutter/mobile-detail-layout.json)
- 390 × 844 亮色 | [网页](../../native/docs/evidence/web/mobile-game-detail-entry-light.png)、[整改前](../../native/docs/evidence/flutter/mobile-light-detail-layout-before.png)、[当前整改](../../native/docs/evidence/flutter/mobile-light-detail-layout-after.png)、[测量 坐标](../../native/docs/evidence/flutter/mobile-light-detail-layout.json)
- 320 × 640 暗色 | [网页](../../native/docs/evidence/web/mobile-narrow-game-detail-entry.png)、[整改前](../../native/docs/evidence/flutter/mobile-narrow-detail-layout-before.png)、[当前整改](../../native/docs/evidence/flutter/mobile-narrow-detail-layout-after.png)、[测量 坐标](../../native/docs/evidence/flutter/mobile-narrow-detail-layout.json)
- 320 × 640 亮色 | [网页](../../native/docs/evidence/web/mobile-narrow-game-detail-entry-light.png)、[整改前](../../native/docs/evidence/flutter/mobile-narrow-light-detail-layout-before.png)、[当前整改](../../native/docs/evidence/flutter/mobile-narrow-light-detail-layout-after.png)、[测量 坐标](../../native/docs/evidence/flutter/mobile-narrow-light-detail-layout.json)

## 书架与导航

[原始记录](https://github.com/Ritosa2333/eagler-touhou/blob/1a062ecceda31371e82c78829b886c23245fd4bc/native/docs/library.md)

<details><summary>查旧编号</summary>

- NAV-01、NAV-02、NAV-03、NAV-04、NAV-05、NAV-06、NAV-07、NAV-08
- NAV-09、LIB-01、LIB-02、LIB-02.1、LIB-03、LIB-04、LIB-05、LIB-06
- LIB-07、LIB-08

</details>

### 跨断点回归

- [网页记录](../../native/docs/evidence/web/resize-breakpoint.json)、[Flutter 记录](../../native/docs/evidence/flutter/navigation-breakpoint.json)
- 781 × 550 | [正式站](../../native/docs/evidence/web/resize-detail-wide.png)、[Flutter](../../native/docs/evidence/flutter/resize-detail-wide.png)
- 780 × 550 | [正式站](../../native/docs/evidence/web/resize-detail-compact.png)、[Flutter](../../native/docs/evidence/flutter/resize-detail-compact.png)

### 作品链接

- [桌面直达](../../native/docs/evidence/flutter/desktop-game-link.png)、[320 px 直达](../../native/docs/evidence/flutter/mobile-game-link.png)、[作品不可用](../../native/docs/evidence/flutter/mobile-game-link-unavailable.png)

### 桌面顶栏对齐

- [改前书架](../../native/docs/evidence/flutter/desktop-library-before-masthead.png)、[菜单展开](../../native/docs/evidence/flutter/desktop-masthead-site-menu.png)、[781 px 已登录](../../native/docs/evidence/flutter/desktop-masthead-narrow-account-light.png)、[781 px 英文](../../native/docs/evidence/flutter/desktop-masthead-narrow-en.png)、[781 px 日文](../../native/docs/evidence/flutter/desktop-masthead-narrow-ja.png)、[坐标记录](../../native/docs/evidence/flutter/desktop-masthead.json)
- [验收记录](../../native/docs/evidence/windows/brand-accessibility.json)

### 共用侧栏对齐

- 深色 | [单机](../../native/docs/evidence/flutter/desktop-side-library-dark.png)、[联机](../../native/docs/evidence/flutter/desktop-side-lobby-dark.png)、[坐标 测量](../../native/docs/evidence/flutter/desktop-sidebar-alignment-dark.json)
- 亮色 | [单机](../../native/docs/evidence/flutter/desktop-side-library-light.png)、[联机](../../native/docs/evidence/flutter/desktop-side-lobby-light.png)、[坐标 测量](../../native/docs/evidence/flutter/desktop-sidebar-alignment-light.json)
- [旧单机截图](../../native/docs/evidence/flutter/desktop-library-before-sidebar.png)、[改前](../../native/docs/evidence/flutter/desktop-lobby-live-before-sidebar.png)

### 工具栏对齐

- [320 px 改前](../../native/docs/evidence/flutter/mobile-narrow-polish-library-before-type.png)、[320 px 中文](../../native/docs/evidence/flutter/mobile-narrow-polish-library.png)、[390 px 中文](../../native/docs/evidence/flutter/mobile-polish-library.png)、[320 px 英文](../../native/docs/evidence/flutter/mobile-narrow-en-polish-library.png)、[桌面](../../native/docs/evidence/flutter/desktop-polish-library.png)

### 首屏设计校准

- 1440 × 734，暗色、英语、三条最近记录 | [整改前 首屏](../../native/docs/evidence/flutter/desktop-shelf-layout-before.png)、[整改后 首屏](../../native/docs/evidence/flutter/desktop-shelf-layout-after.png)
- 320 × 734，同一语言与记录 | [整改前 首屏](../../native/docs/evidence/flutter/narrow-shelf-layout-before.png)、[整改后 首屏](../../native/docs/evidence/flutter/narrow-shelf-layout-after.png)

### 放大字体下的书架文字

- 320 × 734 | [整改前 手机](../../native/docs/evidence/flutter/mobile-book-caption-before.png)、[整改后 手机](../../native/docs/evidence/flutter/mobile-book-caption-after.png)
- 1440 × 734 | [整改前 桌面](../../native/docs/evidence/flutter/desktop-book-caption-before.png)、[整改后 桌面](../../native/docs/evidence/flutter/desktop-book-caption-after.png)

### 桌面窗口

- [包与操作核对记录](../../native/archive/delivery-audit-20261128/audit.json)、[窗口测量](../../native/archive/performance-audit-20261128/window-frames.jsonl)
- [桌面窗口](../../native/docs/evidence/windows/desktop-caption.png)、[窄桌面](../../native/docs/evidence/windows/desktop-caption-801.png)、[独立页面](../../native/docs/evidence/windows/desktop-caption-login.png)、[桌面详情](../../native/docs/evidence/windows/detail-layout-1280.png)、[竖屏详情](../../native/docs/evidence/windows/detail-layout-390.png)、[窄竖屏](../../native/docs/evidence/windows/detail-layout-320.png)
- [回归范围](../../native/archive/performance-audit-20261128/account-return-summary.json)
- [Release 名称核对](../../native/docs/evidence/windows/release-caption-accessibility.json)、[验证记录](../../native/docs/evidence/windows/caption-accessibility.json)
- 桌面窗口栏 | [调整前](../../native/docs/evidence/windows/caption-accessibility-before-desktop-caption.png)、[调整后](../../native/docs/evidence/windows/caption-accessibility-after-desktop-caption.png)
- 320 px 紧凑窗口栏 | [调整前](../../native/docs/evidence/windows/caption-accessibility-before-desktop-caption-320.png)、[调整后](../../native/docs/evidence/windows/caption-accessibility-after-desktop-caption-320.png)

### 作品入口语义

- [验证记录](../../native/docs/evidence/windows/library-accessibility.json)、[Windows 书架](../../native/docs/evidence/windows/library-accessibility-release-library.png)、[Windows 详情](../../native/docs/evidence/windows/library-accessibility-release-detail.png)

### 键盘排序

- [网页](../../native/docs/evidence/web/desktop-library-sort-keyboard.png)、[Flutter](../../native/docs/evidence/flutter/desktop-library-sort-keyboard.png)

### 逐帧回归

- [打开详情中间帧](../../native/docs/evidence/flutter/motion-open-game.png)、[进入设置中间帧](../../native/docs/evidence/flutter/motion-open-settings.png)、[回书架中间帧](../../native/docs/evidence/flutter/motion-back-to-library.png)
- [桌面逐帧记录](../../native/docs/evidence/flutter/navigation-desktop-normal.json)、[手机默认](../../native/docs/evidence/flutter/navigation-mobile-normal.json)、[站内减少动画](../../native/docs/evidence/flutter/navigation-mobile-app-reduced.json)、[系统减少动画](../../native/docs/evidence/flutter/navigation-mobile-system-reduced.json)
- [64 ms 调整前](../../native/docs/evidence/flutter/desktop-detail-fade-before.png)、[调整后](../../native/docs/evidence/flutter/desktop-detail-fade-after.png)、[desktop-detail-fade](../../native/docs/evidence/flutter/desktop-detail-fade.json)
- [中断前](../../native/docs/evidence/flutter/rapid-tabs-source.png)、[旧版中断](../../native/docs/evidence/flutter/rapid-tabs-old-interruption.png)、[修复后](../../native/docs/evidence/flutter/rapid-tabs-interruption.png)、[星点背景](../../native/docs/evidence/flutter/rapid-tabs-wallpaper.png)、[桌面](../../native/docs/evidence/flutter/rapid-tabs-desktop.png)

### iOS 侧滑返回

- 手机空白背景，详情返回途中 | [修复前](../../native/docs/evidence/flutter/ios-back-before-plain.png)、[修复后](../../native/docs/evidence/flutter/ios-back-after-plain.png)
- 手机星点背景，同一拖动位置 | [修复前](../../native/docs/evidence/flutter/ios-back-before-dots.png)、[修复后](../../native/docs/evidence/flutter/ios-back-after-dots.png)
- 平板侧栏与详情 | [修复后 途中截图](../../native/docs/evidence/flutter/ios-back-tablet.png)
- 手机减少动画 | [修复后 淡化反馈](../../native/docs/evidence/flutter/ios-back-reduced.png)
- [手机普通坐标](../../native/docs/evidence/flutter/ios-back-phone-normal.json)、[站内减少动画](../../native/docs/evidence/flutter/ios-back-phone-app-reduced.json)、[系统减少动画](../../native/docs/evidence/flutter/ios-back-phone-system-reduced.json)、[平板普通坐标](../../native/docs/evidence/flutter/ios-back-tablet-normal.json)、[星点背景坐标](../../native/docs/evidence/flutter/ios-back-phone-dots.json)
- [回书架后的画面](../../native/docs/evidence/flutter/ios-back-returned-library.png)、[原先的松手帧](../../native/docs/evidence/flutter/ios-back-navigation-before.png)、[调整后的松手帧](../../native/docs/evidence/flutter/ios-back-navigation-after.png)

### 分组动效

- [原反馈](../../native/docs/evidence/flutter/unfold-settings-press-before.png)、[调整后](../../native/docs/evidence/flutter/unfold-settings-press-after.png)
- [开始收起](../../native/docs/evidence/flutter/unfold-library-first.png)、[收起途中](../../native/docs/evidence/flutter/unfold-library-middle.png)、[完全收起](../../native/docs/evidence/flutter/unfold-library-closed.png)、[途中反向](../../native/docs/evidence/flutter/unfold-library-reverse.png)、[减少动画](../../native/docs/evidence/flutter/unfold-library-reduced.png)
- [单机坐标](../../native/docs/evidence/flutter/unfold-library-normal.json)、[联机坐标](../../native/docs/evidence/flutter/unfold-lobby-normal.json)、[主页设置](../../native/docs/evidence/flutter/unfold-home-normal.json)、[减少动画设置](../../native/docs/evidence/flutter/unfold-home-reduced.json)

## 游戏详情与设置

[原始记录](https://github.com/Ritosa2333/eagler-touhou/blob/1a062ecceda31371e82c78829b886c23245fd4bc/native/docs/game.md)

<details><summary>查旧编号</summary>

- GAME-01、GAME-02、GAME-03、GAME-04、GAME-05、GAME-06、GAME-07、GAME-07.1
- GAME-07.2、GAME-07.3、CLEAR-01、CLEAR-02、CLEAR-03、CLEAR-04、CLEAR-05、CLEAR-06
- CLEAR-07、GAME-SET-01、GAME-SET-02、GAME-SET-03、GAME-SET-04、GAME-SET-05、GAME-SET-06、GAME-SET-07
- GAME-SET-08、GAME-SET-09、GAME-SET-07.1、GAME-SET-07.2、GAME-SET-07.3、GAME-SET-07.4、GAME-SET-02.1、GAME-SET-02.2
- GAME-SET-02.3、GAME-SET-02.4、GAME-SET-03.1、GAME-SET-03.2、GAME-SET-03.3、GAME-SET-03.4、GAME-SET-03.5、GAME-SET-03.6
- GAME-SET-03.7、GAME-SET-03.8、GAME-SET-03.9、GAME-SET-03.10、GAME-SET-03.11、GAME-SET-04.1、GAME-SET-04.2、GAME-SET-04.3
- GAME-SET-04.4、GAME-SET-04.5、GAME-SET-04.6、GAME-SET-04.7、GAME-SET-04.8、GAME-SET-04.9、GAME-SET-04.10、GAME-SET-06.1
- GAME-SET-06.2、GAME-SET-06.3、GAME-SET-06.4、GAME-SET-06.5、GAME-SET-06.6、GAME-SET-06.7、GAME-SET-06.8、GAME-SET-06.9
- GAME-SET-06.10、GAME-06.1、GAME-06.2、GAME-06.3、GAME-06.4、GAME-06.5、GAME-06.6

</details>

### 通关与符卡

- [修正前](../../native/docs/evidence/flutter/detail-caption-before.png)、[修正后](../../native/docs/evidence/flutter/detail-caption-after.png)
- [标题修正前](../../native/docs/evidence/flutter/detail-content-heading-before.png)、[修正后](../../native/docs/evidence/flutter/detail-content-heading-after.png)、[列表修正前](../../native/docs/evidence/flutter/detail-content-list-before.png)、[修正后](../../native/docs/evidence/flutter/detail-content-list-after.png)
- [提示](../../native/docs/evidence/pencil/spell-tooltip.png)

### 输入与音量布局校准

- [桌面输入改前](../../native/docs/evidence/flutter/settings-input-before.png)、[改后](../../native/docs/evidence/flutter/settings-input-after.png)、[320 px 双倍字体音量改前](../../native/docs/evidence/flutter/settings-volume-before.png)、[改后](../../native/docs/evidence/flutter/settings-volume-after.png)

### 外部 MIDI

- 1440 px 简中 | [选择设备](../../native/docs/evidence/flutter/desktop-midi-selected.png)、[设备失联](../../native/docs/evidence/flutter/desktop-midi-disconnected.png)
- 390 px 日语 | [选择设备](../../native/docs/evidence/flutter/mobile-midi-selected.png)、[设备失联](../../native/docs/evidence/flutter/mobile-midi-disconnected.png)
- 320 px 英语 | [选择设备](../../native/docs/evidence/flutter/mobile-narrow-midi-selected.png)、[设备失联](../../native/docs/evidence/flutter/mobile-narrow-midi-disconnected.png)
- [原生枚举记录](../../native/docs/evidence/windows/midi-devices.json)
- [最终 APK 检查](../../native/docs/evidence/android/midi-package.json)、[正常启动器入口](../../native/docs/evidence/windows/midi-launcher-main.jpg)

### 触控工作台三语

- 390 × 844 | [网页](../../native/docs/evidence/web/mobile-touch-layout-fighting-ja.png)、[Flutter](../../native/docs/evidence/flutter/mobile-touch-layout-fighting-ja.png)
- 320 × 640 | [网页](../../native/docs/evidence/web/mobile-narrow-touch-layout-en.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-touch-layout-en.png)
- 844 × 390 | [网页](../../native/docs/evidence/web/mobile-landscape-touch-layout-landscape-en.png)、[Flutter](../../native/docs/evidence/flutter/mobile-landscape-touch-layout-en.png)
- [网页桌面](../../native/docs/evidence/web/desktop-touch-sensitivity-drag.png)、[Flutter 桌面](../../native/docs/evidence/flutter/desktop-touch-layout-sensitivity-drag.png)、[网页 320 px](../../native/docs/evidence/web/mobile-narrow-touch-sensitivity-drag-en.png)、[Flutter 320 px](../../native/docs/evidence/flutter/mobile-narrow-touch-layout-en-sensitivity-drag.png)

### th15 存档导入

- 存档与录像按钮 | [1440 px 网页](../../native/docs/evidence/web/desktop-th15-save-tools-en.png)、[1440 px Flutter](../../native/docs/evidence/flutter/desktop-th15-save-tools-en.png)、[320 px 网页](../../native/docs/evidence/web/mobile-narrow-th15-save-tools-en.png)、[320 px Flutter](../../native/docs/evidence/flutter/mobile-narrow-th15-save-tools-en.png)
- 文件选择前的覆盖确认 | [1440 px 网页](../../native/docs/evidence/web/desktop-th15-confirm-save-en.png)、[1440 px Flutter](../../native/docs/evidence/flutter/desktop-th15-confirm-save-en.png)、[320 px 网页](../../native/docs/evidence/web/mobile-narrow-th15-confirm-save-en.png)、[320 px Flutter](../../native/docs/evidence/flutter/mobile-narrow-th15-confirm-save-en.png)

### Windows 存档与录像往返

- [文件核对](../../native/docs/evidence/windows/file-roundtrip.json)
- 存档导入后回到设置 | [save-imported](../../native/docs/evidence/windows/save-imported.jpg)
- 存档导出后仍在原分组 | [save-exported](../../native/docs/evidence/windows/save-exported.jpg)
- 录像导入后显示名称和大小 | [replay-imported](../../native/docs/evidence/windows/replay-imported.jpg)
- 单个录像导出后回到列表 | [replay-exported](../../native/docs/evidence/windows/replay-exported.jpg)
- 键盘取消后回到导入按钮 | [replay-keyboard-cancel](../../native/docs/evidence/windows/replay-keyboard-cancel.jpg)
- 随后按空格重新打开系统选择器 | [replay-keyboard-reopen](../../native/docs/evidence/windows/replay-keyboard-reopen.jpg)
- 录像 ZIP 导出后回到设置 | [replay-zip-exported](../../native/docs/evidence/windows/replay-zip-exported.jpg)

### 联机录像

- 导入 `.th09r` 后的原生占位 | [1440 px 中文 桌面](../../native/docs/evidence/flutter/desktop-lobby-match-replay.png)、[390 px 日文 手机](../../native/docs/evidence/flutter/mobile-lobby-match-replay.png)、[320 px 英文 窄屏](../../native/docs/evidence/flutter/mobile-narrow-lobby-match-replay.png)
- 联机 ZIP 中的对局资料 | [1440 px 中文 桌面](../../native/docs/evidence/flutter/desktop-lobby-replay-metadata.png)、[390 px 日文 手机](../../native/docs/evidence/flutter/mobile-lobby-replay-metadata.png)、[320 px 英文 窄屏](../../native/docs/evidence/flutter/mobile-narrow-lobby-replay-metadata.png)

### 游戏资源导入

- [系统选择器](../../native/docs/evidence/windows/resources-select.png)、[安装文件核对](../../native/docs/evidence/windows/resource-import.json)、[取消返回](../../native/docs/evidence/windows/resources-cancel.png)、[按空格重新打开](../../native/docs/evidence/windows/resources-keyboard-reopen.png)
- [窄屏英文](../../native/docs/evidence/flutter/mobile-narrow-game-package-reference-retry.png)、[手机日文](../../native/docs/evidence/flutter/mobile-game-package-reference-retry.png)、[桌面中文](../../native/docs/evidence/flutter/desktop-game-package-reference-retry.png)

## 外观与字号

[原始记录](https://github.com/Ritosa2333/eagler-touhou/blob/1a062ecceda31371e82c78829b886c23245fd4bc/native/docs/appearance.md)

<details><summary>查旧编号</summary>

- APPEAR-01、APPEAR-02、APPEAR-03、APPEAR-04、APPEAR-05、APPEAR-06、APPEAR-07、APPEAR-08
- A11Y-04.1、A11Y-04.2、A11Y-04.3、A11Y-04.4、A11Y-04.5

</details>

### 共用控件形状

- [调整前](../../native/docs/evidence/flutter/mobile-light-form-outline-before.png)、[调整后](../../native/docs/evidence/flutter/mobile-light-form-outline-after.png)
- [调整前](../../native/docs/evidence/flutter/mobile-home-rows-before.png)、[当前调整](../../native/docs/evidence/flutter/mobile-home-rows-after.png)
- [调整前](../../native/docs/evidence/flutter/mobile-room-panels-before.png)、[调整后](../../native/docs/evidence/flutter/mobile-room-panels-after.png)
- 390 px 登录 | [调整前](../../native/docs/evidence/flutter/mobile-login-controls-before.png)、[当前调整](../../native/docs/evidence/flutter/mobile-login-controls-after.png)
- 320 px 注册 | [调整前](../../native/docs/evidence/flutter/mobile-narrow-register-controls-before.png)、[当前调整](../../native/docs/evidence/flutter/mobile-narrow-register-controls-after.png)
- 390 px 键盘设置 | [调整前](../../native/docs/evidence/flutter/mobile-game-keyboard-controls-before.png)、[当前调整](../../native/docs/evidence/flutter/mobile-game-keyboard-controls-after.png)
- 390 px 手柄设置 | [调整前](../../native/docs/evidence/flutter/mobile-game-gamepad-controls-before.png)、[当前调整](../../native/docs/evidence/flutter/mobile-game-gamepad-controls-after.png)

### 平台字体

- [修正前](../../native/docs/evidence/flutter/glyphs-ja-400-before.png)、[修正后](../../native/docs/evidence/flutter/glyphs-ja-400-after.png)

### 竖屏视觉验收

- [像素测量](../../native/docs/evidence/flutter/portrait-visible-glyphs.json)
- 390 px 中文 | [主页](../../native/docs/evidence/flutter/mobile-polish-home.png)、[主题面板](../../native/docs/evidence/flutter/mobile-background-settings.png)
- 320 px 中文 | [主页](../../native/docs/evidence/flutter/mobile-narrow-polish-home.png)、[主题面板](../../native/docs/evidence/flutter/mobile-narrow-background-settings.png)
- 320 px 英文 | [主页](../../native/docs/evidence/flutter/mobile-narrow-en-polish-home.png)、[主题面板](../../native/docs/evidence/flutter/mobile-narrow-en-background-settings.png)

### 同状态对照

- 1440 × 734 | [网页 主题设置](../../native/docs/evidence/web/desktop-background-settings.png)、[Flutter 主题设置](../../native/docs/evidence/flutter/desktop-background-settings.png)
- 390 × 844 | [网页 主题设置](../../native/docs/evidence/web/mobile-background-settings.png)
- 320 × 640 | [网页 主题设置](../../native/docs/evidence/web/mobile-narrow-background-settings.png)

### 弹层内切换主题

- 1440 × 734 | [亮色](../../native/docs/evidence/flutter/desktop-theme-switch-light.png)、[暗色](../../native/docs/evidence/flutter/desktop-theme-switch-dark.png)
- 390 × 844 | [亮色](../../native/docs/evidence/flutter/mobile-theme-switch-light.png)、[暗色](../../native/docs/evidence/flutter/mobile-theme-switch-dark.png)
- 320 × 640 | [亮色](../../native/docs/evidence/flutter/mobile-narrow-theme-switch-light.png)、[暗色](../../native/docs/evidence/flutter/mobile-narrow-theme-switch-dark.png)
- [修复前](../../native/docs/evidence/windows/theme-switch-before.png)、[暗色](../../native/docs/evidence/windows/theme-switch-dark.jpg)、[亮色](../../native/docs/evidence/windows/theme-switch-light.jpg)

### 大字号与换行

- 主页语言设置 | [调整前](../../native/docs/evidence/flutter/text-scale-before-home.png)、[调整后](../../native/docs/evidence/flutter/text-scale-home.png)
- 游戏详情 | [调整前](../../native/docs/evidence/flutter/text-scale-before-detail.png)、[调整后](../../native/docs/evidence/flutter/text-scale-detail.png)
- 游戏语言 | [调整后](../../native/docs/evidence/flutter/text-scale-language.png)
- 大厅连接提示 | [调整后](../../native/docs/evidence/flutter/text-scale-lobby.png)
- 底栏附近的菜单 | [调整前 底栏挡住暗色项](../../native/docs/evidence/flutter/text-scale-before-menu.png)、[调整后 暗色项完整并可点按](../../native/docs/evidence/flutter/text-scale-menu.png)
- [390 px 简中详情](../../native/docs/evidence/flutter/text-scale-mobile-zh-detail.png)、[390 px 日语主页](../../native/docs/evidence/flutter/text-scale-mobile-ja-home.png)、[1440 px 英语设置](../../native/docs/evidence/flutter/text-scale-desktop-settings.png)

## 联机大厅

[原始记录](https://github.com/Ritosa2333/eagler-touhou/blob/1a062ecceda31371e82c78829b886c23245fd4bc/native/docs/lobby.md)

<details><summary>查旧编号</summary>

- LOBBY-01、LOBBY-02、LOBBY-03、LOBBY-04、LOBBY-05、LOBBY-06、LOBBY-07、LOBBY-08
- LOBBY-08.1、LOBBY-09、LOBBY-10、LOBBY-11、LOBBY-12

</details>

### 验收

- [窄屏修正前](../../native/docs/evidence/flutter/lobby-layout-before.png)、[修正后](../../native/docs/evidence/flutter/lobby-layout-after.png)、[断连大字号](../../native/docs/evidence/flutter/lobby-disconnected-large-text.png)
- [旧房间大字号](../../native/docs/evidence/flutter/lobby-membership-large-text.png)
- [邀请预览](../../native/docs/evidence/flutter/mobile-narrow-room-invite.png)

### 邀请直达

- 320 × 640 | [网页](../../native/docs/evidence/web/mobile-narrow-room-invite-direct.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-room-invite-direct.png)
- 390 × 844 | [网页](../../native/docs/evidence/web/mobile-room-invite-direct.png)、[Flutter](../../native/docs/evidence/flutter/mobile-room-invite-direct.png)
- 1440 × 734 | [网页](../../native/docs/evidence/web/desktop-room-invite-direct.png)、[Flutter](../../native/docs/evidence/flutter/desktop-room-invite-direct.png)

## 房间与时序

[原始记录](https://github.com/Ritosa2333/eagler-touhou/blob/1a062ecceda31371e82c78829b886c23245fd4bc/native/docs/room.md)

<details><summary>查旧编号</summary>

- ROOM-01、ROOM-02、ROOM-03、ROOM-04、ROOM-05、ROOM-06、ROOM-07、ROOM-08
- ROOM-09、ROOM-10、ROOM-11、ROOM-12、ROOM-13、ROOM-14、ROOM-15、ROOM-16
- ROOM-17、ROOM-18

</details>

### 常用发言

- 320 × 640 | [网页](../../native/docs/evidence/web/mobile-narrow-room-quick-picker.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-room-quick-picker.png)
- 390 × 844 | [网页](../../native/docs/evidence/web/mobile-room-quick-picker.png)、[Flutter](../../native/docs/evidence/flutter/mobile-room-quick-picker.png)
- 1440 × 734 | [网页](../../native/docs/evidence/web/desktop-room-quick-picker.png)、[Flutter](../../native/docs/evidence/flutter/desktop-room-quick-picker.png)

### 联机时序

- 320 × 640 | [网页](../../native/docs/evidence/web/mobile-narrow-room-timing.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-room-timing.png)
- 390 × 844 | [网页](../../native/docs/evidence/web/mobile-room-timing.png)、[Flutter](../../native/docs/evidence/flutter/mobile-room-timing.png)
- 1440 × 734 | [网页](../../native/docs/evidence/web/desktop-room-timing.png)、[Flutter](../../native/docs/evidence/flutter/desktop-room-timing.png)

### 房间规则表单

- 320 × 640 | [网页 简中](../../native/docs/evidence/web/mobile-narrow-room-rules.png)、[Flutter 简中](../../native/docs/evidence/flutter/mobile-narrow-room-rules.png)、[Flutter 英语](../../native/docs/evidence/flutter/mobile-narrow-room-rules-en.png)、[Flutter 日语](../../native/docs/evidence/flutter/mobile-narrow-room-rules-ja.png)
- 390 × 844 | [网页 简中](../../native/docs/evidence/web/mobile-room-rules.png)、[Flutter 简中](../../native/docs/evidence/flutter/mobile-room-rules.png)
- 1440 × 734 | [网页 简中](../../native/docs/evidence/web/desktop-room-rules.png)、[Flutter 简中](../../native/docs/evidence/flutter/desktop-room-rules.png)

### 房间内游戏设置

- 320 × 640 | [网页](../../native/docs/evidence/web/mobile-narrow-room-game-display-th05-en.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-room-game-display-th05.png)
- 390 × 844 | [网页](../../native/docs/evidence/web/mobile-room-game-display-th05-ja.png)、[Flutter](../../native/docs/evidence/flutter/mobile-room-game-display-th05.png)
- 1440 × 734 | [网页](../../native/docs/evidence/web/desktop-room-game-display-th05.png)、[Flutter](../../native/docs/evidence/flutter/desktop-room-game-display-th05.png)

### 限速房间的触控设置

- 320 × 640 | [网页](../../native/docs/evidence/web/mobile-narrow-room-touch-policy-en.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-room-touch-policy-en.png)
- 390 × 844 | [网页](../../native/docs/evidence/web/mobile-room-touch-policy-ja.png)、[Flutter](../../native/docs/evidence/flutter/mobile-room-touch-policy-ja.png)
- 1440 × 734 | [网页](../../native/docs/evidence/web/desktop-room-touch-policy.png)、[Flutter](../../native/docs/evidence/flutter/desktop-room-touch-policy.png)

### 视觉对齐

- 320 × 640 | [改前](../../native/docs/evidence/flutter/mobile-narrow-room-before-prism.png)、[深色 改后](../../native/docs/evidence/flutter/mobile-narrow-room-waiting-en.png)、[坐标 测量](../../native/docs/evidence/flutter/mobile-narrow-room-waiting-en.geometry.json)
- 390 × 844 | [改前](../../native/docs/evidence/flutter/mobile-room-before-prism.png)、[深色 改后](../../native/docs/evidence/flutter/mobile-room-waiting-en.png)、[亮色](../../native/docs/evidence/flutter/mobile-room-waiting-en-light.png)、[坐标 测量](../../native/docs/evidence/flutter/mobile-room-waiting-en.geometry.json)
- 1440 × 734 | [改前](../../native/docs/evidence/flutter/desktop-room-before-prism.png)、[深色 改后](../../native/docs/evidence/flutter/desktop-room-waiting-en.png)、[亮色](../../native/docs/evidence/flutter/desktop-room-waiting-en-light.png)、[坐标 测量](../../native/docs/evidence/flutter/desktop-room-waiting-en.geometry.json)

### 英语

- 大厅房间列表 | [桌面 1440 px 网页](../../native/docs/evidence/web/desktop-lobby-live-en.png)、[桌面 1440 px Flutter](../../native/docs/evidence/flutter/desktop-lobby-live-en.png)、[手机 390 px 网页](../../native/docs/evidence/web/mobile-lobby-live-en.png)、[手机 390 px Flutter](../../native/docs/evidence/flutter/mobile-lobby-live-en.png)、[手机 320 px 网页](../../native/docs/evidence/web/mobile-narrow-lobby-live-en.png)、[手机 320 px Flutter](../../native/docs/evidence/flutter/mobile-narrow-lobby-live-en.png)
- 大厅断连 | [桌面 1440 px 网页](../../native/docs/evidence/web/desktop-lobby-disconnected-en.png)、[桌面 1440 px Flutter](../../native/docs/evidence/flutter/desktop-lobby-disconnected-en.png)、[手机 390 px 网页](../../native/docs/evidence/web/mobile-lobby-disconnected-en.png)、[手机 390 px Flutter](../../native/docs/evidence/flutter/mobile-lobby-disconnected-en.png)、[手机 320 px 网页](../../native/docs/evidence/web/mobile-narrow-lobby-disconnected-en.png)、[手机 320 px Flutter](../../native/docs/evidence/flutter/mobile-narrow-lobby-disconnected-en.png)
- 等待室 | [桌面 1440 px 网页](../../native/docs/evidence/web/desktop-room-waiting-en.png)、[手机 390 px 网页](../../native/docs/evidence/web/mobile-room-waiting-en.png)、[手机 320 px 网页](../../native/docs/evidence/web/mobile-narrow-room-waiting-en.png)
- 聊天记录 | [桌面 1440 px 网页](../../native/docs/evidence/web/desktop-room-chat-en.png)、[桌面 1440 px Flutter](../../native/docs/evidence/flutter/desktop-room-chat-en.png)、[手机 390 px 网页](../../native/docs/evidence/web/mobile-room-chat-en.png)、[手机 390 px Flutter](../../native/docs/evidence/flutter/mobile-room-chat-en.png)、[手机 320 px 网页](../../native/docs/evidence/web/mobile-narrow-room-chat-en.png)、[手机 320 px Flutter](../../native/docs/evidence/flutter/mobile-narrow-room-chat-en.png)

### 日语

- 大厅房间列表 | [桌面 1440 px 网页](../../native/docs/evidence/web/desktop-lobby-live-ja.png)、[桌面 1440 px Flutter](../../native/docs/evidence/flutter/desktop-lobby-live-ja.png)、[手机 390 px 网页](../../native/docs/evidence/web/mobile-lobby-live-ja.png)、[手机 390 px Flutter](../../native/docs/evidence/flutter/mobile-lobby-live-ja.png)、[手机 320 px 网页](../../native/docs/evidence/web/mobile-narrow-lobby-live-ja.png)、[手机 320 px Flutter](../../native/docs/evidence/flutter/mobile-narrow-lobby-live-ja.png)
- 大厅断连 | [桌面 1440 px 网页](../../native/docs/evidence/web/desktop-lobby-disconnected-ja.png)、[桌面 1440 px Flutter](../../native/docs/evidence/flutter/desktop-lobby-disconnected-ja.png)、[手机 390 px 网页](../../native/docs/evidence/web/mobile-lobby-disconnected-ja.png)、[手机 390 px Flutter](../../native/docs/evidence/flutter/mobile-lobby-disconnected-ja.png)、[手机 320 px 网页](../../native/docs/evidence/web/mobile-narrow-lobby-disconnected-ja.png)、[手机 320 px Flutter](../../native/docs/evidence/flutter/mobile-narrow-lobby-disconnected-ja.png)
- 等待室 | [桌面 1440 px 网页](../../native/docs/evidence/web/desktop-room-waiting-ja.png)、[桌面 1440 px Flutter](../../native/docs/evidence/flutter/desktop-room-waiting-ja.png)、[手机 390 px 网页](../../native/docs/evidence/web/mobile-room-waiting-ja.png)、[手机 390 px Flutter](../../native/docs/evidence/flutter/mobile-room-waiting-ja.png)、[手机 320 px 网页](../../native/docs/evidence/web/mobile-narrow-room-waiting-ja.png)、[手机 320 px Flutter](../../native/docs/evidence/flutter/mobile-narrow-room-waiting-ja.png)
- 聊天记录 | [桌面 1440 px 网页](../../native/docs/evidence/web/desktop-room-chat-ja.png)、[桌面 1440 px Flutter](../../native/docs/evidence/flutter/desktop-room-chat-ja.png)、[手机 390 px 网页](../../native/docs/evidence/web/mobile-room-chat-ja.png)、[手机 390 px Flutter](../../native/docs/evidence/flutter/mobile-room-chat-ja.png)、[手机 320 px 网页](../../native/docs/evidence/web/mobile-narrow-room-chat-ja.png)、[手机 320 px Flutter](../../native/docs/evidence/flutter/mobile-narrow-room-chat-ja.png)

## 云存档

[原始记录](https://github.com/Ritosa2333/eagler-touhou/blob/1a062ecceda31371e82c78829b886c23245fd4bc/native/docs/cloud-saves.md)

<details><summary>查旧编号</summary>

- CLOUD-01、CLOUD-02、CLOUD-03、CLOUD-04、CLOUD-05、CLOUD-06、CLOUD-07、CLOUD-08
- CLOUD-09、CLOUD-10、CLOUD-11

</details>

- [320 px 刷新中](../../native/docs/evidence/flutter/mobile-narrow-cloud-refresh-en.png)、[320 px 刷新后](../../native/docs/evidence/flutter/mobile-narrow-cloud-refreshed-en.png)、[1440 px 刷新中](../../native/docs/evidence/flutter/desktop-cloud-refresh-en.png)、[1440 px 刷新后](../../native/docs/evidence/flutter/desktop-cloud-refreshed-en.png)
- [320 px 提示](../../native/docs/evidence/flutter/th10-cloud-language-320.png)、[1440 px 提示](../../native/docs/evidence/flutter/th10-cloud-language-1440.png)

### 目录与比较排版

- 1440 × 734 英文 | [整改前](../../native/docs/evidence/flutter/desktop-cloud-saves-en-layout-before.png)、[当前调整](../../native/docs/evidence/flutter/desktop-cloud-saves-en-layout-after.png)
- 320 × 640 英文 | [整改前](../../native/docs/evidence/flutter/mobile-narrow-cloud-saves-en-layout-before.png)、[当前调整](../../native/docs/evidence/flutter/mobile-narrow-cloud-saves-en-layout-after.png)
- [320 px 空目录](../../native/docs/evidence/flutter/mobile-narrow-settings-empty-en.png)、[390 px 读取失败](../../native/docs/evidence/flutter/mobile-settings-failed-ja.png)、[桌面游客安全页](../../native/docs/evidence/flutter/desktop-settings-guest-security-zh-CN.png)

### th09 原档往返复核

- [输入校验值与结果](../../native/docs/evidence/windows/cloud-file-recheck.json)

## 账号与返回

[原始记录](https://github.com/Ritosa2333/eagler-touhou/blob/1a062ecceda31371e82c78829b886c23245fd4bc/native/docs/account.md)

<details><summary>查旧编号</summary>

- AUTH-WEB-01、AUTH-WEB-02、AUTH-WEB-03、AUTH-WEB-04、AUTH-WEB-05、AUTH-WEB-06

</details>

### 迁移验收

- [会话查询回执](../../native/archive/performance-audit-20261128/account-cookie-reuse-summary.json)

### 原生容器

- [验收记录](../../native/docs/evidence/account-web.json)

### Windows 真实网页区域

- [account-document](../../native/docs/evidence/windows/account-document.json)
- [对照与完整回执](../../native/archive/performance-audit-20261128/account-document-summary.json)
- [本轮构建与对照](../../native/archive/performance-audit-20261128/account-navigation-summary.json)
- 登录 | [桌面](../../native/docs/evidence/windows/webview-account-login-1280.png)、[390 px 窗口](../../native/docs/evidence/windows/webview-account-login-390.png)、[320 px 窗口](../../native/docs/evidence/windows/webview-account-login-320.png)
- 注册 | [桌面](../../native/docs/evidence/windows/webview-account-register-1280.png)、[390 px 窗口](../../native/docs/evidence/windows/webview-account-register-390.png)、[320 px 窗口](../../native/docs/evidence/windows/webview-account-register-320.png)

## 公告与私信

[原始记录](https://github.com/Ritosa2333/eagler-touhou/blob/1a062ecceda31371e82c78829b886c23245fd4bc/native/docs/inbox.md)

<details><summary>查旧编号</summary>

- INBOX-01、INBOX-02、INBOX-03、INBOX-04、INBOX-05、INBOX-06、INBOX-07、INBOX-08
- INBOX-09、INBOX-10、INBOX-11、INBOX-12、INBOX-13、INBOX-14

</details>

### 共用头像回归

- [气泡整改前](../../native/docs/evidence/flutter/bubble-layout-before.png)、[整改后](../../native/docs/evidence/flutter/bubble-layout-after.png)
- [320 px 公告](../../native/docs/evidence/flutter/announcement-avatar-320.png)、[1440 px 公告和账户入口](../../native/docs/evidence/flutter/announcement-avatar-1440.png)

### 同状态对照

- 游客私信页 | [网页 桌面](../../native/docs/evidence/web/desktop-messages-guest.png)、[网页 手机](../../native/docs/evidence/web/mobile-messages-guest.png)、[Flutter 桌面](../../native/docs/evidence/flutter/desktop-messages-guest.png)、[Flutter 手机](../../native/docs/evidence/flutter/mobile-messages-guest.png)、[Flutter 320 px](../../native/docs/evidence/flutter/mobile-narrow-messages-guest.png)
- 781 × 640 已选中会话 | [Flutter](../../native/docs/evidence/flutter/desktop-narrow-inbox-thread.png)

## th09 评分

[原始记录](https://github.com/Ritosa2333/eagler-touhou/blob/1a062ecceda31371e82c78829b886c23245fd4bc/native/docs/th09-ratings.md)

<details><summary>查旧编号</summary>

- WHR-01、WHR-02、WHR-03、WHR-04、WHR-05、WHR-06、WHR-07、WHR-08
- WHR-09、WHR-10、WHR-11、WHR-12、WHR-13、WHR-14

</details>

### 在全榜定位

- 320 × 640 | [网页](../../native/docs/evidence/web/mobile-narrow-board-locate.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-board-locate.png)
- 1440 × 734 | [网页](../../native/docs/evidence/web/desktop-board-locate.png)、[Flutter](../../native/docs/evidence/flutter/desktop-board-locate.png)

### 榜单筛选与三语

- 简中 1440 × 734 | [网页](../../native/docs/evidence/web/desktop-board-filters-zh-CN.png)、[Flutter](../../native/docs/evidence/flutter/desktop-board-filters-zh-CN.png)
- 英语 320 × 640 | [网页](../../native/docs/evidence/web/mobile-narrow-board-filters-en.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-board-filters-en.png)
- 日语 390 × 844 | [网页](../../native/docs/evidence/web/mobile-board-filters-ja.png)、[Flutter](../../native/docs/evidence/flutter/mobile-board-filters-ja.png)

### 桌面列与断点

- 1440 × 734 | [网页 深色总榜](../../native/docs/evidence/web/desktop-board-columns.png)、[网页 亮色总榜](../../native/docs/evidence/web/desktop-board-columns-light.png)、[Flutter 深色总榜](../../native/docs/evidence/flutter/desktop-board-columns.png)、[Flutter 亮色总榜](../../native/docs/evidence/flutter/desktop-board-columns-light.png)
- 801 × 640 | [网页 机体榜](../../native/docs/evidence/web/desktop-narrow-board-character-columns.png)、[Flutter 机体榜](../../native/docs/evidence/flutter/desktop-narrow-board-character-columns.png)

### 个人主页三语

- 简中名次，1440 × 734 | [网页](../../native/docs/evidence/web/desktop-profile-th09-rank-zh-CN.png)、[Flutter](../../native/docs/evidence/flutter/desktop-profile-th09-rank-zh-CN.png)
- 英文机体分，320 × 640 | [网页](../../native/docs/evidence/web/mobile-narrow-profile-th09-comparison-en.png)、[Flutter](../../native/docs/evidence/flutter/mobile-narrow-profile-th09-comparison-en.png)
- 日语逐局录像，390 × 844 | [网页](../../native/docs/evidence/web/mobile-profile-th09-replays-ja.png)、[Flutter](../../native/docs/evidence/flutter/mobile-profile-th09-replays-ja.png)

## 系统与权限

[原始记录](https://github.com/Ritosa2333/eagler-touhou/blob/1a062ecceda31371e82c78829b886c23245fd4bc/native/docs/platforms.md)

<details><summary>查旧编号</summary>

- PLAT-01、PLAT-02、PLAT-03、PLAT-04、PLAT-05、PLAT-06

</details>

- [初次平台配置记录](../../native/docs/evidence/platform-configuration.json)

## 网页基准

[原始记录](https://github.com/Ritosa2333/eagler-touhou/blob/1a062ecceda31371e82c78829b886c23245fd4bc/native/docs/baseline.md)

- [复现登记](../../native/docs/web-baseline.json)

## 验收记录

[原始记录](https://github.com/Ritosa2333/eagler-touhou/blob/1a062ecceda31371e82c78829b886c23245fd4bc/native/docs/acceptance.md)

原表中的测试状态只适用于对应采集时点。设备权限、跨网联机、真实账号写入与视觉认可需要另外核实。

- [交付记录](../../native/docs/evidence/windows/ui-handoff.json)
