// th16 宿主路径：浏览器 MEMFS 挂载点与原生命令行目录走同一组入口。
//
// 职责与生命周期：只有内联字符串与拼接函数，进程存续期间不变；Application 装入档案、字体与音频之前由宿主填好。
// 浏览器（web/sdl-runtime/shell.mjs 与 eagler-host.mjs 装入 MEMFS）：字体与 CP932 表在根下（/msgothic.ttc、
// /fonts/cp932.bin），语言包 /thcrap/th16/，乐曲 /bgm-ogg，存档 /savesth16/<jp|chs>。
// 原生（desktop/Main.cpp 的 --data-dir / --save-dir / --font / --font-map / --music-dir）：档案、thbgm.dat、
// fonts/ 与 thcrap/th16/ 都在数据目录下。
// 与相邻模块的关系：FontPainter、Application 与 desktop/Main.cpp 只经这里的函数取路径，不各自拼目录。
#pragma once

#include <SDL3/SDL_filesystem.h>

#include <string>
#include <string_view>

namespace th16::sdl::paths {

#ifndef __EMSCRIPTEN__
inline std::string assets;    // --data-dir：th16.data 或 th16.dat、thbgm.dat、fonts/、thcrap/th16/
inline std::string supplied_archive;
inline std::string language;  // --language-pack: thcrap/th16
inline std::string language_font;
inline std::string saves;     // --save-dir：scoreth16.dat、th16.cfg、replay/th16_XX.rpy
inline std::string gothic;    // --font：ＭＳ ゴシック
inline std::string mapping;   // --font-map：CP932 → Unicode 表（131072 字节）
inline std::string music;     // --music-dir：OGG 乐曲目录
#endif

// 数据目录下的资源（字体、语言包）；浏览器为 MEMFS 绝对路径
inline std::string asset(std::string_view file) {
#ifdef __EMSCRIPTEN__
    return "/" + std::string(file);
#else
    return assets + "/" + std::string(file);
#endif
}

inline std::string language_root() {
#ifndef __EMSCRIPTEN__
    if (!language.empty()) return language;
#endif
    return asset("thcrap/th16");
}

inline bool exists(const std::string& path) { return SDL_GetPathInfo(path.c_str(), nullptr); }

// 字体文件（msgothic.ttc / msmincho.ttc / meiryo.ttc / thcrap.otf）：先找数据目录，再找其 fonts/；
// 浏览器即 MEMFS 根与 /fonts；原生的 ＭＳ ゴシック另可由 --font 指定。都不存在时返回空串
inline std::string font_path(std::string_view name) {
#ifndef __EMSCRIPTEN__
    if (name == "msgothic.ttc" && !gothic.empty()) return gothic;
    if (name == "thcrap.otf" && !language_font.empty()) return language_font;
#endif
    const std::string plain = asset(name);
    if (exists(plain)) return plain;
    const std::string nested = asset("fonts/" + std::string(name));
    return exists(nested) ? nested : std::string{};
}

// CP932 → Unicode 表（0x459240 的 Shift_JIS 字节 → 字形号；浏览器壳按 Shift_JIS 解码器生成同一个表）
inline std::string code_page_map() {
#ifdef __EMSCRIPTEN__
    return "/fonts/cp932.bin";
#else
    if (!mapping.empty()) return mapping;
    return exists(asset("fonts/cp932.bin")) ? asset("fonts/cp932.bin") : asset("cp932.bin");
#endif
}

#ifndef __EMSCRIPTEN__
inline std::string save(std::string_view file = {}) {
    return file.empty() ? saves : saves + "/" + std::string(file);
}

// 0x448c10 的档案：启动器数据包 th16.data，其次原版 th16.dat
inline std::string archive() {
    if (!supplied_archive.empty()) return supplied_archive;
    const std::string data = asset("th16.data");
    return exists(data) ? data : asset("th16.dat");
}

// OGG 乐曲目录（thbgm.dat 缺席时的退路）
inline std::string music_directory() {
    return music.empty() ? asset("music") : music;
}
#endif
}
