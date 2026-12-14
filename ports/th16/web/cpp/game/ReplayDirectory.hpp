// th16 用户录像目录——标题 Replay 页扫描槽位时枚举存档目录下的 replay/（原版 0x451560 的
// FindFirstFile 部分），并给出用户行排序用的名字序。本模块无状态，随每次扫描调用。
//
// 原版锚点        职责
//   0x451560      标题 Replay 槽位扫描：先读 th16_01..25.rpy，再按名字序列出 replay/th16_ud????.rpy
//   0x451750      标题 Replay 页；25 个存档槽之后是用户行，行首名字取文件名 ud 后 4 字节
//
// 相邻模块：TitleScene::scan_replay_slots 把枚举到的文件名拼成路径交给 ReplayFile::open_file 读摘要；
// ReplayRecording::ensure_replay_dir 负责建出这个目录。Windows 走原版的 FindFirstFile，其余平台走
// POSIX 目录读取。
#pragma once

#include <string>
#include <vector>

namespace th16 {

// 目录下的名字（文件与子目录，不含路径，不含 . 与 ..）；目录为空串、不存在或打不开时为空。
std::vector<std::string> replay_directory_names(const std::string& directory);

// NTFS 目录枚举的名字序：大小写不敏感的字典序。
bool replay_name_precedes(const std::string& left, const std::string& right);

}  // namespace th16
