#pragma once
#include <iterator>

namespace th5w {

// Exact th04/shiftjis/music.hpp + bgm.hpp bytes, including leading/trailing spaces.
// Non-ASCII bytes are CP932, not UTF-8.
struct MusicTrack { const char* stem; const char* title; };
inline constexpr MusicTrack MusicTracks[] = {
    {"OP",    "No.1  " " \x8c\xb6\x91\x7a\x8b\xbd  \x81\x60 Lotus Land Story"},
    {"ST00",  "No.2  " "       Witching Dream       "},
    {"ST10",  "No.3  " "       Selene's light       "},
    {"ST00B", "No.4  " "\x91\x95\x8f\xfc\x90\xed\x81\x40\x81\x60 Decoration Battle"},
    {"ST01",  "No.5  " "      Break the Sabbath     "},
    {"ST01B", "No.6  " " \x8d\x67\x8b\xbf\x8b\xc8  \x81\x60 Scarlet Phoneme "},
    {"ST02",  "No.7  " "         Bad Apple!!        "},
    {"ST02B", "No.8  " "  \x97\xec\x90\xed\x81\x40\x81\x60 Perdition crisis "},
    {"ST03",  "No.9  " "      \x83\x41\x83\x8a\x83\x58\x83\x7d\x83\x47\x83\x58\x83\x65\x83\x89      "},
    {"ST03C", "No.10 " "  \x8f\xad\x8f\x97\xe3\x59\x91\x7a\x8b\xc8\x81\x40\x81\x60 Capriccio  "},
    {"ST03B", "No.11 " " \x90\xaf\x82\xcc\x8a\xed\x81\x40\x81\x60 Casket of Star  "},
    {"ST04",  "No.12 " "         Lotus Love         "},
    {"ST04B", "No.13 " "\x96\xb0\x82\xea\x82\xe9\x8b\xb0\x95\x7c \x81\x60Sleeping Terror"},
    {"ST05",  "No.14 " "         Dream Land         "},
    {"ST05B", "No.15 " "  \x97\x48\x96\xb2\x81\x40\x81\x60 Inanimate Dream  "},
    {"ST06",  "No.16 " "    \x8b\xd6\x82\xb6\x82\xb4\x82\xe9\x82\xf0\x82\xa6\x82\xc8\x82\xa2\x97\x56\x8b\x59    "},
    {"ST06B", "No.17 " "\x83\x81\x83\x43\x83\x68\x8c\xb6\x91\x7a\x81\x40\x81\x60 Icemilk Magic"},
    {"ST06C", "No.18 " " \x82\xa9\x82\xed\x82\xa2\x82\xa2\x88\xab\x96\x82\x81\x40\x81\x60 Innocence "},
    {"END1",  "No.19 " "            Days            "},
    {"END2",  "No.20 " "          Peaceful          "},
    {"STAFF", "No.21 " "       Arcadian Dream       "},
    {"NAME",  "No.22 " "         \x8c\xb6\x91\x7a\x82\xcc\x8f\x5a\x90\x6c         "},
};
inline constexpr char MusicQuit[] = "      " "      \x81\x40\x81\x40\x82\x70\x82\x95\x82\x89\x82\x94          ";
inline constexpr int MusicTrackCount = int(std::size(MusicTracks));
static_assert(MusicTrackCount == 22);

}
