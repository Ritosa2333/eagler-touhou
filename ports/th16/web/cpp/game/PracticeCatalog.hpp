// Generated from rueee/thprac master_2 (MIT), TH16 source SHA-256 76440cfbef1966fd628046bc9be9191b289115533757da8b2f8833d67565eea5.
#pragma once
namespace th16 {
enum PracticeSection {
    TH16_ST1_MID1 = 1,
    TH16_ST1_BOSS1 = 2,
    TH16_ST1_BOSS2 = 3,
    TH16_ST1_BOSS3 = 4,
    TH16_ST1_BOSS4 = 5,
    TH16_ST2_MID1 = 6,
    TH16_ST2_BOSS1 = 7,
    TH16_ST2_BOSS2 = 8,
    TH16_ST2_BOSS3 = 9,
    TH16_ST2_BOSS4 = 10,
    TH16_ST2_BOSS5 = 11,
    TH16_ST3_MID1 = 12,
    TH16_ST3_MID2 = 13,
    TH16_ST3_BOSS1 = 14,
    TH16_ST3_BOSS2 = 15,
    TH16_ST3_BOSS3 = 16,
    TH16_ST3_BOSS4 = 17,
    TH16_ST3_BOSS5 = 18,
    TH16_ST3_BOSS6 = 19,
    TH16_ST4_MID1 = 20,
    TH16_ST4_MID2 = 21,
    TH16_ST4_BOSS1 = 22,
    TH16_ST4_BOSS2 = 23,
    TH16_ST4_BOSS3 = 24,
    TH16_ST4_BOSS4 = 25,
    TH16_ST4_BOSS5 = 26,
    TH16_ST4_BOSS6 = 27,
    TH16_ST5_MID1 = 28,
    TH16_ST5_BOSS1 = 29,
    TH16_ST5_BOSS2A = 30,
    TH16_ST5_BOSS2B = 31,
    TH16_ST5_BOSS3 = 32,
    TH16_ST5_BOSS4A = 33,
    TH16_ST5_BOSS4B = 34,
    TH16_ST5_BOSS5 = 35,
    TH16_ST5_BOSS6 = 36,
    TH16_ST5_BOSS7 = 37,
    TH16_ST6_BOSS1 = 38,
    TH16_ST6_BOSS2 = 39,
    TH16_ST6_BOSS3 = 40,
    TH16_ST6_BOSS4 = 41,
    TH16_ST6_BOSS5 = 42,
    TH16_ST6_BOSS6 = 43,
    TH16_ST6_BOSS7 = 44,
    TH16_ST6_BOSS8 = 45,
    TH16_ST6_BOSS9 = 46,
    TH16_ST6_BOSS10 = 47,
    TH16_ST6_SPRING_FINAL = 48,
    TH16_ST6_SUMMER_FINAL = 49,
    TH16_ST6_AUTUMN_FINAL = 50,
    TH16_ST6_WINTER_FINAL = 51,
    TH16_ST7_MID1 = 52,
    TH16_ST7_MID2 = 53,
    TH16_ST7_MID3 = 54,
    TH16_ST7_END_NS1 = 55,
    TH16_ST7_END_S1 = 56,
    TH16_ST7_END_NS2 = 57,
    TH16_ST7_END_S2 = 58,
    TH16_ST7_END_NS3 = 59,
    TH16_ST7_END_S3 = 60,
    TH16_ST7_END_NS4 = 61,
    TH16_ST7_END_S4 = 62,
    TH16_ST7_END_NS5 = 63,
    TH16_ST7_END_S5 = 64,
    TH16_ST7_END_NS6 = 65,
    TH16_ST7_END_S6 = 66,
    TH16_ST7_END_NS7 = 67,
    TH16_ST7_END_S7 = 68,
    TH16_ST7_END_NS8 = 69,
    TH16_ST7_END_S8 = 70,
    TH16_ST7_END_S9 = 71,
    TH16_ST7_END_S10 = 72,
};
struct PracticeSectionInfo { int stage, group, order, bgm; bool spell, dialogue; const char* names[5][3]; };
inline constexpr PracticeSectionInfo practice_sections[] = {
    {1, 1, 1, 0, false, false, {{"道中一非", "Mid Nonspell 1", "道中 通常1"}, {"道中一非", "Mid Nonspell 1", "道中 通常1"}, {"道中一非", "Mid Nonspell 1", "道中 通常1"}, {"道中一非", "Mid Nonspell 1", "道中 通常1"}, {"", "", ""}}},
    {1, 2, 1, 1, false, true, {{"关底一非", "Boss Nonspell 1", "ボス 通常1"}, {"关底一非", "Boss Nonspell 1", "ボス 通常1"}, {"关底一非", "Boss Nonspell 1", "ボス 通常1"}, {"关底一非", "Boss Nonspell 1", "ボス 通常1"}, {"", "", ""}}},
    {1, 2, 2, 1, true, false, {{"蝶符「细碎鳞粉」", "Butterfly Sign \"Minute Scales\"", "蝶符「ミニットスケールス」"}, {"蝶符「细碎鳞粉」", "Butterfly Sign \"Minute Scales\"", "蝶符「ミニットスケールス」"}, {"蝶符「凤蝶的鳞粉」", "Butterfly Sign \"Swallowtail's Scales\"", "蝶符「アゲハの鱗粉」"}, {"蝶符「凤蝶的鳞粉」", "Butterfly Sign \"Swallowtail's Scales\"", "蝶符「アゲハの鱗粉」"}, {"", "", ""}}},
    {1, 2, 3, 1, false, false, {{"关底二非", "Boss Nonspell 2", "ボス 通常2"}, {"关底二非", "Boss Nonspell 2", "ボス 通常2"}, {"关底二非", "Boss Nonspell 2", "ボス 通常2"}, {"关底二非", "Boss Nonspell 2", "ボス 通常2"}, {"", "", ""}}},
    {1, 2, 4, 1, true, false, {{"蝶符「扑翅之夏」", "Butterfly Sign \"Fluttering Summer\"", "蝶符「フラッタリングサマー」"}, {"蝶符「扑翅之夏」", "Butterfly Sign \"Fluttering Summer\"", "蝶符「フラッタリングサマー」"}, {"蝶符「盛夏振翅」", "Butterfly Sign \"Midsummer Wingbeats\"", "蝶符「真夏の羽ばたき」"}, {"蝶符「盛夏振翅」", "Butterfly Sign \"Midsummer Wingbeats\"", "蝶符「真夏の羽ばたき」"}, {"", "", ""}}},
    {2, 1, 1, 0, false, false, {{"道中一非", "Mid Nonspell 1", "道中 通常1"}, {"道中一非", "Mid Nonspell 1", "道中 通常1"}, {"道中一非", "Mid Nonspell 1", "道中 通常1"}, {"道中一非", "Mid Nonspell 1", "道中 通常1"}, {"", "", ""}}},
    {2, 2, 1, 1, false, true, {{"关底一非", "Boss Nonspell 1", "ボス 通常1"}, {"关底一非", "Boss Nonspell 1", "ボス 通常1"}, {"关底一非", "Boss Nonspell 1", "ボス 通常1"}, {"关底一非", "Boss Nonspell 1", "ボス 通常1"}, {"", "", ""}}},
    {2, 2, 2, 1, true, false, {{"雨符「被囚禁的秋雨」", "Rain Sign \"Imprisoning Autumn Rain\"", "雨符「囚われの秋雨」"}, {"雨符「被囚禁的秋雨」", "Rain Sign \"Imprisoning Autumn Rain\"", "雨符「囚われの秋雨」"}, {"雨符「被诅咒的暴雨」", "Rain Sign \"Cursed Torrential Rain\"", "雨符「呪われた柴榑雨」"}, {"雨符「被诅咒的暴雨」", "Rain Sign \"Cursed Torrential Rain\"", "雨符「呪われた柴榑雨」"}, {"", "", ""}}},
    {2, 2, 3, 1, false, false, {{"关底二非", "Boss Nonspell 2", "ボス 通常2"}, {"关底二非", "Boss Nonspell 2", "ボス 通常2"}, {"关底二非", "Boss Nonspell 2", "ボス 通常2"}, {"关底二非", "Boss Nonspell 2", "ボス 通常2"}, {"", "", ""}}},
    {2, 2, 4, 1, true, false, {{"刃符「山姥的菜刀研磨」", "Blade Sign \"Yamanba's Kitchen Knife Sharpening\"", "刃符「山姥の包丁研ぎ」"}, {"刃符「山姥的菜刀研磨」", "Blade Sign \"Yamanba's Kitchen Knife Sharpening\"", "刃符「山姥の包丁研ぎ」"}, {"刃符「山姥的鬼菜刀研磨」", "Blade Sign \"Yamanba's Oni Kitchen Knife Sharpening\"", "刃符「山姥の鬼包丁研ぎ」"}, {"刃符「山姥的鬼菜刀研磨」", "Blade Sign \"Yamanba's Oni Kitchen Knife Sharpening\"", "刃符「山姥の鬼包丁研ぎ」"}, {"", "", ""}}},
    {2, 2, 5, 1, true, false, {{"尽符「深山谋杀」", "Blade Exhaustion Sign \"Mountain Murder\"", "尽符「マウンテンマーダー」"}, {"尽符「深山谋杀」", "Blade Exhaustion Sign \"Mountain Murder\"", "尽符「マウンテンマーダー」"}, {"尽符「血腥的深山谋杀」", "Blade Exhaustion Sign \"Bloody Mountain Murder\"", "尽符「ブラッディマウンテンマーダー」"}, {"尽符「血腥的深山谋杀」", "Blade Exhaustion Sign \"Bloody Mountain Murder\"", "尽符「ブラッディマウンテンマーダー」"}, {"", "", ""}}},
    {3, 1, 1, 0, false, false, {{"道中一非", "Mid Nonspell 1", "道中 通常1"}, {"道中一非", "Mid Nonspell 1", "道中 通常1"}, {"道中一非", "Mid Nonspell 1", "道中 通常1"}, {"道中一非", "Mid Nonspell 1", "道中 通常1"}, {"", "", ""}}},
    {3, 1, 2, 0, true, false, {{"", "", ""}, {"", "", ""}, {"春符「惊喜之春」", "Spring Sign \"Surprise Spring\"", "春符「サプライズスプリング」"}, {"春符「惊喜之春」", "Spring Sign \"Surprise Spring\"", "春符「サプライズスプリング」"}, {"", "", ""}}},
    {3, 2, 1, 1, false, true, {{"关底一非", "Boss Nonspell 1", "ボス 通常1"}, {"关底一非", "Boss Nonspell 1", "ボス 通常1"}, {"关底一非", "Boss Nonspell 1", "ボス 通常1"}, {"关底一非", "Boss Nonspell 1", "ボス 通常1"}, {"", "", ""}}},
    {3, 2, 2, 1, true, false, {{"犬符「野犬的散步」", "Dog Sign \"Stray Dog's Walk\"", "犬符「野良犬の散歩」"}, {"犬符「野犬的散步」", "Dog Sign \"Stray Dog's Walk\"", "犬符「野良犬の散歩」"}, {"狗符「山狗的散步」", "Hound Sign \"Mountain Hound's Walk\"", "狗符「山狗の散歩」"}, {"狗符「山狗的散步」", "Hound Sign \"Mountain Hound's Walk\"", "狗符「山狗の散歩」"}, {"", "", ""}}},
    {3, 2, 3, 1, false, false, {{"关底二非", "Boss Nonspell 2", "ボス 通常2"}, {"关底二非", "Boss Nonspell 2", "ボス 通常2"}, {"关底二非", "Boss Nonspell 2", "ボス 通常2"}, {"关底二非", "Boss Nonspell 2", "ボス 通常2"}, {"", "", ""}}},
    {3, 2, 4, 1, true, false, {{"独乐「狛犬旋转」", "Spinning Top \"Koma-Inu Spin\"", "独楽「コマ犬回し」"}, {"独乐「狛犬旋转」", "Spinning Top \"Koma-Inu Spin\"", "独楽「コマ犬回し」"}, {"独乐「狛犬旋转」", "Spinning Top \"Koma-Inu Spin\"", "独楽「コマ犬回し」"}, {"独乐「蜷缩死去」", "Spinning Top \"Curl Up and Die\"", "独楽「カールアップアンドダイ」"}, {"", "", ""}}},
    {3, 2, 5, 1, false, false, {{"关底三非", "Boss Nonspell 3", "ボス 通常3"}, {"关底三非", "Boss Nonspell 3", "ボス 通常3"}, {"关底三非", "Boss Nonspell 3", "ボス 通常3"}, {"关底三非", "Boss Nonspell 3", "ボス 通常3"}, {"", "", ""}}},
    {3, 2, 6, 1, true, false, {{"狛符「单人式阿吽的呼吸」", "Koma Sign \"Solitary A-Um Breathing\"", "狛符「独り阿吽の呼吸」"}, {"狛符「单人式阿吽的呼吸」", "Koma Sign \"Solitary A-Um Breathing\"", "狛符「独り阿吽の呼吸」"}, {"狛符「单人式阿吽的呼吸」", "Koma Sign \"Solitary A-Um Breathing\"", "狛符「独り阿吽の呼吸」"}, {"狛符「单人式阿吽的呼吸」", "Koma Sign \"Solitary A-Um Breathing\"", "狛符「独り阿吽の呼吸」"}, {"", "", ""}}},
    {4, 1, 1, 0, false, false, {{"道中一非", "Mid Nonspell 1", "道中 通常1"}, {"道中一非", "Mid Nonspell 1", "道中 通常1"}, {"道中一非", "Mid Nonspell 1", "道中 通常1"}, {"道中一非", "Mid Nonspell 1", "道中 通常1"}, {"", "", ""}}},
    {4, 1, 2, 0, false, false, {{"道中结尾", "-", "-"}, {"道中结尾", "-", "-"}, {"道中结尾", "-", "-"}, {"道中结尾", "-", "-"}, {"", "", ""}}},
    {4, 2, 1, 1, false, true, {{"关底一非", "Boss Nonspell 1", "ボス 通常1"}, {"关底一非", "Boss Nonspell 1", "ボス 通常1"}, {"关底一非", "Boss Nonspell 1", "ボス 通常1"}, {"关底一非", "Boss Nonspell 1", "ボス 通常1"}, {"", "", ""}}},
    {4, 2, 2, 1, true, false, {{"魔符「顷刻菩提」", "Magic Sign \"Instant Bodhi\"", "魔符「インスタントボーディ」"}, {"魔符「顷刻菩提」", "Magic Sign \"Instant Bodhi\"", "魔符「インスタントボーディ」"}, {"魔符「即席菩提」", "Magic Sign \"Instant Bodhi\"", "魔符「即席菩提」"}, {"魔符「即席菩提」", "Magic Sign \"Instant Bodhi\"", "魔符「即席菩提」"}, {"", "", ""}}},
    {4, 2, 3, 1, false, false, {{"关底二非", "Boss Nonspell 2", "ボス 通常2"}, {"关底二非", "Boss Nonspell 2", "ボス 通常2"}, {"关底二非", "Boss Nonspell 2", "ボス 通常2"}, {"关底二非", "Boss Nonspell 2", "ボス 通常2"}, {"", "", ""}}},
    {4, 2, 4, 1, true, false, {{"魔符「弹丸魔像」", "Magic Sign \"Bullet Golem\"", "魔符「バレットゴーレム」"}, {"魔符「弹丸魔像」", "Magic Sign \"Bullet Golem\"", "魔符「バレットゴーレム」"}, {"魔符「作宠物的巨大弹生命体」", "Magic Sign \"Gigantic Pet Bullet Lifeform\"", "魔符「ペットの巨大弾生命体」"}, {"魔符「作宠物的巨大弹生命体」", "Magic Sign \"Gigantic Pet Bullet Lifeform\"", "魔符「ペットの巨大弾生命体」"}, {"", "", ""}}},
    {4, 2, 5, 1, false, false, {{"关底三非", "Boss Nonspell 3", "ボス 通常3"}, {"关底三非", "Boss Nonspell 3", "ボス 通常3"}, {"关底三非", "Boss Nonspell 3", "ボス 通常3"}, {"关底三非", "Boss Nonspell 3", "ボス 通常3"}, {"", "", ""}}},
    {4, 2, 6, 1, true, false, {{"地藏「罪业救赎」", "Jizo \"Criminal Salvation\"", "地蔵「クリミナルサルヴェイション」"}, {"地藏「罪业救赎」", "Jizo \"Criminal Salvation\"", "地蔵「クリミナルサルヴェイション」"}, {"地藏「业火救济」", "Jizo \"Hellfire Salvation\"", "地蔵「業火救済」"}, {"地藏「业火救济」", "Jizo \"Hellfire Salvation\"", "地蔵「業火救済」"}, {"", "", ""}}},
    {5, 1, 1, 0, false, false, {{"道中一非", "Mid Nonspell 1", "道中 通常1"}, {"道中一非", "Mid Nonspell 1", "道中 通常1"}, {"道中一非", "Mid Nonspell 1", "道中 通常1"}, {"道中一非", "Mid Nonspell 1", "道中 通常1"}, {"", "", ""}}},
    {5, 2, 1, 1, false, true, {{"关底一非", "Boss Nonspell 1", "ボス 通常1"}, {"关底一非", "Boss Nonspell 1", "ボス 通常1"}, {"关底一非", "Boss Nonspell 1", "ボス 通常1"}, {"关底一非", "Boss Nonspell 1", "ボス 通常1"}, {"", "", ""}}},
    {5, 2, 2, 1, true, false, {{"竹符「竹矛之舞」", "Bamboo Sign \"Bamboo Spear Dance\"", "竹符「バンブースピアダンス」"}, {"竹符「竹矛之舞」", "Bamboo Sign \"Bamboo Spear Dance\"", "竹符「バンブースピアダンス」"}, {"竹符「竹之狂舞」", "Bamboo Sign \"Bamboo Crazy Dance\"", "竹符「バンブークレイジーダンス」"}, {"竹符「竹之狂舞」", "Bamboo Sign \"Bamboo Crazy Dance\"", "竹符「バンブークレイジーダンス」"}, {"", "", ""}}},
    {5, 2, 3, 1, true, false, {{"茗荷「忘却你的名字」", "Myōga Ginger \"Forget Your Name\"", "茗荷「フォゲットユアネーム」"}, {"茗荷「忘却你的名字」", "Myōga Ginger \"Forget Your Name\"", "茗荷「フォゲットユアネーム」"}, {"茗荷「忘却你的名字」", "Myōga Ginger \"Forget Your Name\"", "茗荷「フォゲットユアネーム」"}, {"茗荷「忘却你的名字」", "Myōga Ginger \"Forget Your Name\"", "茗荷「フォゲットユアネーム」"}, {"", "", ""}}},
    {5, 2, 4, 1, false, false, {{"关底二非", "Boss Nonspell 2", "ボス 通常2"}, {"关底二非", "Boss Nonspell 2", "ボス 通常2"}, {"关底二非", "Boss Nonspell 2", "ボス 通常2"}, {"关底二非", "Boss Nonspell 2", "ボス 通常2"}, {"", "", ""}}},
    {5, 2, 5, 1, true, false, {{"笹符「七夕星祭」", "Broadleaf Sign \"Tanabata Star Festival\"", "笹符「タナバタスターフェスティバル」"}, {"笹符「七夕星祭」", "Broadleaf Sign \"Tanabata Star Festival\"", "笹符「タナバタスターフェスティバル」"}, {"笹符「七夕星祭」", "Broadleaf Sign \"Tanabata Star Festival\"", "笹符「タナバタスターフェスティバル」"}, {"笹符「七夕星祭」", "Broadleaf Sign \"Tanabata Star Festival\"", "笹符「タナバタスターフェスティバル」"}, {"", "", ""}}},
    {5, 2, 6, 1, true, false, {{"冥加「在你背后」", "Myōga Blessing \"Behind You\"", "冥加「ビハインドユー」"}, {"冥加「在你背后」", "Myōga Blessing \"Behind You\"", "冥加「ビハインドユー」"}, {"冥加「在你背后」", "Myōga Blessing \"Behind You\"", "冥加「ビハインドユー」"}, {"冥加「在你背后」", "Myōga Blessing \"Behind You\"", "冥加「ビハインドユー」"}, {"", "", ""}}},
    {5, 2, 7, 1, false, false, {{"关底三非", "Boss Nonspell 3", "ボス 通常3"}, {"关底三非", "Boss Nonspell 3", "ボス 通常3"}, {"关底三非", "Boss Nonspell 3", "ボス 通常3"}, {"关底三非", "Boss Nonspell 3", "ボス 通常3"}, {"", "", ""}}},
    {5, 2, 8, 1, true, false, {{"舞符「背后之祭」", "Dance Sign \"Behind Festival\"", "舞符「ビハインドフェスティバル」"}, {"舞符「背后之祭」", "Dance Sign \"Behind Festival\"", "舞符「ビハインドフェスティバル」"}, {"舞符「背后之祭」", "Dance Sign \"Behind Festival\"", "舞符「ビハインドフェスティバル」"}, {"舞符「背后之祭」", "Dance Sign \"Behind Festival\"", "舞符「ビハインドフェスティバル」"}, {"", "", ""}}},
    {5, 2, 9, 1, true, false, {{"狂舞「天狗怖吓」", "Mad Dance \"Tengu-odoshi\"", "狂舞「テングオドシ」"}, {"狂舞「天狗怖吓」", "Mad Dance \"Tengu-odoshi\"", "狂舞「テングオドシ」"}, {"狂舞「狂乱天狗怖吓」", "Mad Dance \"Frenzied Tengu-Frightening\"", "狂舞「狂乱天狗怖し」"}, {"狂舞「狂乱天狗怖吓」", "Mad Dance \"Frenzied Tengu-Frightening\"", "狂舞「狂乱天狗怖し」"}, {"", "", ""}}},
    {6, 2, 1, 1, false, true, {{"关底一非", "Boss Nonspell 1", "ボス 通常1"}, {"关底一非", "Boss Nonspell 1", "ボス 通常1"}, {"关底一非", "Boss Nonspell 1", "ボス 通常1"}, {"关底一非", "Boss Nonspell 1", "ボス 通常1"}, {"", "", ""}}},
    {6, 2, 2, 1, true, false, {{"后符「秘神的后光」", "Back Sign \"Halo of the Secret God\"", "後符「秘神の後光」"}, {"后符「秘神的后光」", "Back Sign \"Halo of the Secret God\"", "後符「秘神の後光」"}, {"后符「秘神的后光」", "Back Sign \"Halo of the Secret God\"", "後符「秘神の後光」"}, {"后符「绝对秘神的后光」", "Back Sign \"Halo of the Absolute Secret God\"", "後符「絶対秘神の後光」"}, {"", "", ""}}},
    {6, 2, 3, 1, false, false, {{"关底二非", "Boss Nonspell 2", "ボス 通常2"}, {"关底二非", "Boss Nonspell 2", "ボス 通常2"}, {"关底二非", "Boss Nonspell 2", "ボス 通常2"}, {"关底二非", "Boss Nonspell 2", "ボス 通常2"}, {"", "", ""}}},
    {6, 2, 4, 1, true, false, {{"里夏「暑夏炙烤」", "Hidden Summer \"Scorch By Hot Summer\"", "裏夏「スコーチ・バイ・ホットサマー」"}, {"里夏「暑夏炙烤」", "Hidden Summer \"Scorch By Hot Summer\"", "裏夏「スコーチ・バイ・ホットサマー」"}, {"里夏「异常酷暑之焦土」", "Hidden Summer \n\"Scorched Earth of Abnormal Intense Heat\"", "裏夏「異常猛暑の焦土」"}, {"里夏「异常酷暑之焦土」", "Hidden Summer \n\"Scorched Earth of Abnormal Intense Heat\"", "裏夏「異常猛暑の焦土」"}, {"", "", ""}}},
    {6, 2, 5, 1, false, false, {{"关底三非", "Boss Nonspell 3", "ボス 通常3"}, {"关底三非", "Boss Nonspell 3", "ボス 通常3"}, {"关底三非", "Boss Nonspell 3", "ボス 通常3"}, {"关底三非", "Boss Nonspell 3", "ボス 通常3"}, {"", "", ""}}},
    {6, 2, 6, 1, true, false, {{"里秋「死于饥荒」", "Hidden Fall \"Die of Famine\"", "裏秋「ダイ・オブ・ファミン」"}, {"里秋「死于饥荒」", "Hidden Fall \"Die of Famine\"", "裏秋「ダイ・オブ・ファミン」"}, {"里秋「异常枯死之饿鬼」", "Hidden Fall \"Preta of Abnormal Blight\"", "裏秋「異常枯死の餓鬼」"}, {"里秋「异常枯死之饿鬼」", "Hidden Fall \"Preta of Abnormal Blight\"", "裏秋「異常枯死の餓鬼」"}, {"", "", ""}}},
    {6, 2, 7, 1, false, false, {{"关底四非", "Boss Nonspell 4", "ボス 通常4"}, {"关底四非", "Boss Nonspell 4", "ボス 通常4"}, {"关底四非", "Boss Nonspell 4", "ボス 通常4"}, {"关底四非", "Boss Nonspell 4", "ボス 通常4"}, {"", "", ""}}},
    {6, 2, 8, 1, true, false, {{"里冬「黑色雪人」", "Hidden Winter \"Black Snowman\"", "裏冬「ブラックスノーマン」"}, {"里冬「黑色雪人」", "Hidden Winter \"Black Snowman\"", "裏冬「ブラックスノーマン」"}, {"里冬「异常降雪之雪人」", "Hidden Winter \n\"Snowman of Abnormal Snowfall\"", "裏冬「異常降雪の雪だるま」"}, {"里冬「异常降雪之雪人」", "Hidden Winter \n\"Snowman of Abnormal Snowfall\"", "裏冬「異常降雪の雪だるま」"}, {"", "", ""}}},
    {6, 2, 9, 1, false, false, {{"关底五非", "Boss Nonspell 5", "ボス 通常5"}, {"关底五非", "Boss Nonspell 5", "ボス 通常5"}, {"关底五非", "Boss Nonspell 5", "ボス 通常5"}, {"关底五非", "Boss Nonspell 5", "ボス 通常5"}, {"", "", ""}}},
    {6, 2, 10, 1, true, false, {{"里春「四月巫师」", "Hidden Spring \"April Wizard\"", "裏春「エイプリルウィザード」"}, {"里春「四月巫师」", "Hidden Spring \"April Wizard\"", "裏春「エイプリルウィザード」"}, {"里春「异常落花之魔术使」", "Hidden Spring \n\"Black Magician of Abnormal Falling Petals\"", "裏春「異常落花の魔術使い」"}, {"里春「异常落花之魔术使」", "Hidden Spring \n\"Black Magician of Abnormal Falling Petals\"", "裏春「異常落花の魔術使い」"}, {"", "", ""}}},
    {6, 2, 11, 1, true, false, {{"「里·吹拂樱花」", "\"Hidden Breezy Cherry Blossom\"", "「裏・ブリージーチェリーブロッサム」"}, {"「里·吹拂樱花」", "\"Hidden Breezy Cherry Blossom\"", "「裏・ブリージーチェリーブロッサム」"}, {"「里·吹拂樱花」", "\"Hidden Breezy Cherry Blossom\"", "「裏・ブリージーチェリーブロッサム」"}, {"「里·吹拂樱花」", "\"Hidden Breezy Cherry Blossom\"", "「裏・ブリージーチェリーブロッサム」"}, {"", "", ""}}},
    {6, 2, 12, 1, true, false, {{"「里·完美夏冰」", "\"Hidden Perfect Summer Ice\"", "「裏・パーフェクトサマーアイス」"}, {"「里·完美夏冰」", "\"Hidden Perfect Summer Ice\"", "「裏・パーフェクトサマーアイス」"}, {"「里·完美夏冰」", "\"Hidden Perfect Summer Ice\"", "「裏・パーフェクトサマーアイス」"}, {"「里·完美夏冰」", "\"Hidden Perfect Summer Ice\"", "「裏・パーフェクトサマーアイス」"}, {"", "", ""}}},
    {6, 2, 13, 1, true, false, {{"「里·疯狂秋风」", "\"Hidden Crazy Fall Wind\"", "「裏・クレイジーフォールウィンド」"}, {"「里·疯狂秋风」", "\"Hidden Crazy Fall Wind\"", "「裏・クレイジーフォールウィンド」"}, {"「里·疯狂秋风」", "\"Hidden Crazy Fall Wind\"", "「裏・クレイジーフォールウィンド」"}, {"「里·疯狂秋风」", "\"Hidden Crazy Fall Wind\"", "「裏・クレイジーフォールウィンド」"}, {"", "", ""}}},
    {6, 2, 14, 1, true, false, {{"「里·极端寒冬」", "\"Hidden Extreme Winter\"", "「裏・エクストリームウィンター」"}, {"「里·极端寒冬」", "\"Hidden Extreme Winter\"", "「裏・エクストリームウィンター」"}, {"「里·极端寒冬」", "\"Hidden Extreme Winter\"", "「裏・エクストリームウィンター」"}, {"「里·极端寒冬」", "\"Hidden Extreme Winter\"", "「裏・エクストリームウィンター」"}, {"", "", ""}}},
    {7, 1, 1, 0, true, true, {{"", "", ""}, {"", "", ""}, {"", "", ""}, {"", "", ""}, {"鼓舞「强力助威」", "Drum Dance \"Powerful Cheers\"", "鼓舞「パワフルチアーズ」"}}},
    {7, 1, 2, 0, true, false, {{"", "", ""}, {"", "", ""}, {"", "", ""}, {"", "", ""}, {"狂舞「疯狂的背景舞」", "Mad Dance \"Crazy Back Dance\"", "狂舞「クレイジーバックダンス」"}}},
    {7, 1, 3, 0, true, false, {{"", "", ""}, {"", "", ""}, {"", "", ""}, {"", "", ""}, {"弹舞「双目台风」", "Bullet Dance \"Twin Typhoons\"", "弾舞「二つ目の台風」"}}},
    {7, 2, 1, 1, false, true, {{"", "", ""}, {"", "", ""}, {"", "", ""}, {"", "", ""}, {"关底一非", "Boss Nonspell 1", "ボス 通常1"}}},
    {7, 2, 2, 1, true, false, {{"", "", ""}, {"", "", ""}, {"", "", ""}, {"", "", ""}, {"秘仪「逆向呼神者」", "Secret Ceremony \"Reverse Invoker\"", "秘儀「リバースインヴォーカー」"}}},
    {7, 2, 3, 1, false, false, {{"", "", ""}, {"", "", ""}, {"", "", ""}, {"", "", ""}, {"关底二非", "Boss Nonspell 2", "ボス 通常2"}}},
    {7, 2, 4, 1, true, false, {{"", "", ""}, {"", "", ""}, {"", "", ""}, {"", "", ""}, {"秘仪「背叛的后方射击」", "Secret Ceremony \"Rear Shots of Betrayal\"", "秘儀「裏切りの後方射撃」"}}},
    {7, 2, 5, 1, false, false, {{"", "", ""}, {"", "", ""}, {"", "", ""}, {"", "", ""}, {"关底三非", "Boss Nonspell 3", "ボス 通常3"}}},
    {7, 2, 6, 1, true, false, {{"", "", ""}, {"", "", ""}, {"", "", ""}, {"", "", ""}, {"秘仪「弹幕的玉茧」", "Secret Ceremony \"Danmaku Dupion\"", "秘儀「弾幕の玉繭」"}}},
    {7, 2, 7, 1, false, false, {{"", "", ""}, {"", "", ""}, {"", "", ""}, {"", "", ""}, {"关底四非", "Boss Nonspell 4", "ボス 通常4"}}},
    {7, 2, 8, 1, true, false, {{"", "", ""}, {"", "", ""}, {"", "", ""}, {"", "", ""}, {"秘仪「秽那之火」", "Secret Ceremony \"Fire of Ena\"", "秘儀「穢那の火」"}}},
    {7, 2, 9, 1, false, false, {{"", "", ""}, {"", "", ""}, {"", "", ""}, {"", "", ""}, {"关底五非", "Boss Nonspell 5", "ボス 通常5"}}},
    {7, 2, 10, 1, true, false, {{"", "", ""}, {"", "", ""}, {"", "", ""}, {"", "", ""}, {"秘仪「后户的狂言」", "Secret Ceremony \"Kyōgen of the Back Door\"", "秘儀「後戸の狂言」"}}},
    {7, 2, 11, 1, false, false, {{"", "", ""}, {"", "", ""}, {"", "", ""}, {"", "", ""}, {"关底六非", "Boss Nonspell 6", "ボス 通常6"}}},
    {7, 2, 12, 1, true, false, {{"", "", ""}, {"", "", ""}, {"", "", ""}, {"", "", ""}, {"秘仪「摩多罗苦谛」", "Secret Ceremony \"Matarah Dukkha\"", "秘儀「マターラドゥッカ」"}}},
    {7, 2, 13, 1, false, false, {{"", "", ""}, {"", "", ""}, {"", "", ""}, {"", "", ""}, {"关底七非", "Boss Nonspell 7", "ボス 通常7"}}},
    {7, 2, 14, 1, true, false, {{"", "", ""}, {"", "", ""}, {"", "", ""}, {"", "", ""}, {"秘仪「七星之剑」", "Secret Ceremony \"Sword of the Seven Stars\"", "秘儀「七星の剣」"}}},
    {7, 2, 15, 1, false, false, {{"", "", ""}, {"", "", ""}, {"", "", ""}, {"", "", ""}, {"关底八非", "Boss Nonspell 8", "ボス 通常8"}}},
    {7, 2, 16, 1, true, false, {{"", "", ""}, {"", "", ""}, {"", "", ""}, {"", "", ""}, {"秘仪「无纽带的艺人」", "Secret Ceremony \"Performers Unattached to Society\"", "秘儀「無縁の芸能者」"}}},
    {7, 2, 17, 1, true, false, {{"", "", ""}, {"", "", ""}, {"", "", ""}, {"", "", ""}, {"「背面的暗黑猿乐」", "\"The Back Face's Dark Sarugaku\"", "「背面の暗黒猿楽」"}}},
    {7, 2, 18, 1, true, false, {{"", "", ""}, {"", "", ""}, {"", "", ""}, {"", "", ""}, {"「无秩序弹幕地狱」", "\"Anarchy Bullet Hell\"", "「アナーキーバレットヘル」"}}},
};
inline constexpr const char* practice_version = "2.2.2.7";
inline constexpr const char* practice_TH_MODE_SELECT[][3] = {
    {"原版练习", "Original", "オリジナル"},
    {"自定义练习", "Custom", "カスタム"},
};
inline constexpr const char* practice_TH_STAGE_SELECT[][3] = {
    {"1", "1", "1"},
    {"2", "2", "2"},
    {"3", "3", "3"},
    {"4", "4", "4"},
    {"5", "5", "5"},
    {"6", "6", "6"},
    {"Extra", "Extra", "Extra"},
};
inline constexpr const char* practice_TH_WARP_SELECT[][3] = {
    {"无", "None", "なし"},
    {"道中", "Stage Portion", "道中"},
    {"道中Boss", "Mid Boss", "道中ボス"},
    {"关底Boss", "End Boss", "ボス"},
    {"非符", "Non Spell", "通常"},
    {"符卡", "Spell Card", "スペカ"},
};
inline constexpr const char* practice_TH_SPELL_PHASE2[][3] = {
    {"P1", "P1", "P1"},
    {"P2", "P2", "P2"},
    {"P3", "P3", "P3"},
    {"P4", "P4", "P4"},
};
inline constexpr const char* practice_TH_PHASE_INF_MODE[][3] = {
    {"正常", "Normal", "普通"},
    {"无尽模式", "Inf mode", "Inf mode"},
};
inline constexpr const char* practice_TH16_AUTUMN_SPELL[][3] = {
    {"P1", "P1", "P1"},
    {"P2", "P2", "P2"},
    {"P3", "P3", "P3"},
    {"P4", "P4", "P4"},
    {"允许全避收取", "allow timeout", "allow timeout"},
};
inline constexpr const char* practice_TH16_SUBSEASON_1[][3] = {
    {"春", "Spring", "春"},
    {"夏", "Summer", "夏"},
    {"秋", "Autumn", "秋"},
    {"冬", "Winter", "冬"},
};
inline constexpr const char* practice_TH16_SUBSEASON_2[][3] = {
    {"土用", "Dog Days", "土用"},
};
inline constexpr const char* practice_IGI_DIFF[][3] = {
    {"Easy", "Easy", "Easy"},
    {"Normal", "Normal", "Normal"},
    {"Hard", "Hard", "Hard"},
    {"Lunatic", "Lunatic", "Lunatic"},
    {"Extra", "Extra", "Extra"},
    {"Phantasm", "Phantasm", "Phantasm"},
    {"Overdrive", "Overdrive", "Overdrive"},
    {"Lastword", "Lastword", "Lastword"},
};
inline constexpr const char* practice_IGI_PL_16[][3] = {
    {"灵梦", "Reimu", "Reimu"},
    {"琪露诺", "Cirno", "Cirno"},
    {"文", "Aya", "Aya"},
    {"魔理沙", "Marisa", "Marisa"},
};
inline constexpr const char* practice_IGI_PL_16S[][3] = {
    {"春", "Sp.", "Sp."},
    {"夏", "Su.", "Su."},
    {"秋", "Fa.", "Fa."},
    {"冬", "Wi.", "Wi."},
    {"土", "DD.", "DD."},
};
inline constexpr const char* practice_THPRAC_TOOLS_REACTION_TEST[3] = {"反应力测试", "reaction test", "reaction test"};
inline constexpr const char* practice_THPRAC_TOOLS_REACTION_TEST_DOWN[3] = {"按下反应测试(等待变色后按下方向键)", "keydown test(wait for color changed then press arrow key)", "keydown test(wait for color changed then press arrow key)"};
inline constexpr const char* practice_THPRAC_TOOLS_REACTION_TEST_UP[3] = {"弹起反应测试(按下方向键后,等待变色时弹起)", "keyup test(press arrow key until color changes)", "keyup test(press arrow key until color changes)"};
inline constexpr const char* practice_THPRAC_TOOLS_REACTION_SHOW_PROC_BAR[3] = {"显示等待时间进度条", "show wait time progress bar", "show wait time progress bar"};
inline constexpr const char* practice_THPRAC_TOOLS_REACTION_TEST_TIME[3] = {"测试次数", "times for test", "times for test"};
inline constexpr const char* practice_THPRAC_TOOLS_REACTION_TEST_BEGIN[3] = {"开始测试(快捷键z/shift)", "start(hotkey z/shift)", "start(hotkey z/shift)"};
inline constexpr const char* practice_THPRAC_TOOLS_REACTION_TEST_TOO_EARLY[3] = {"按太快了", "too early", "too early"};
inline constexpr const char* practice_THPRAC_TOOLS_REACTION_TEST_NEXT_TEST[3] = {"再测一次(快捷键z/shift)", "next test(hotkey z/shift)", "next test(hotkey z/shift)"};
inline constexpr const char* practice_THPRAC_TOOLS_REACTION_TEST_RESULT[3] = {"结果", "result", "result"};
inline constexpr const char* practice_THPRAC_TOOLS_REACTION_MODE[3] = {"模式", "mode", "mode"};
inline constexpr const char* practice_THPRAC_TOOLS_REACTION_MODE_DOWN[3] = {"按下测试", "press time test", "press time test"};
inline constexpr const char* practice_THPRAC_TOOLS_REACTION_MODE_UP[3] = {"弹起测试", "release time test", "release time test"};
inline constexpr const char* practice_THPRAC_TOOLS_REACTION_MODE_PROGRESSBAR[3] = {"显示进度条", "with progress bar", "with progress bar"};
inline constexpr const char* practice_THPRAC_TOOLS_REACTION_MODE_NORMAL[3] = {"不显示进度条", "no progress bar", "no progress bar"};
inline constexpr const char* practice_THPRAC_TOOLS_REACTION_TEST_RESULT_AVG[3] = {"结果(平均值)", "result(avg)", "result(avg)"};
inline constexpr const char* practice_TH_MENU[3] = {"练习选项", "Option", "オプション"};
inline constexpr const char* practice_TH_PHASE[3] = {"阶段", "Phase", "段階"};
inline constexpr const char* practice_TH_STAGE_PORTION_N[3] = {"#%d", "#%d", "#%d"};
inline constexpr const char* practice_TH_STAGE_PORTION_1[3] = {"前半 #%d", "First Half #%d", "前半 #%d"};
inline constexpr const char* practice_TH_STAGE_PORTION_2[3] = {"后半 #%d", "Second Half #%d", "後半 #%d"};
inline constexpr const char* practice_TH_MODE[3] = {"模式", "Mode", "モード"};
inline constexpr const char* practice_TH_STAGE[3] = {"关卡", "Stage", "ステージ"};
inline constexpr const char* practice_TH_WARP[3] = {"传送", "Warp", "ワープ"};
inline constexpr const char* practice_TH_DLG[3] = {"对话", "Dialog", "ダイアログ"};
inline constexpr const char* practice_TH_CHAPTER[3] = {"章节", "Chapter", "チャプター"};
inline constexpr const char* practice_TH_SCORE[3] = {"分数", "Score", "スコア"};
inline constexpr const char* practice_TH_LIFE[3] = {"残机", "Life", "残機"};
inline constexpr const char* practice_TH_BOMB[3] = {"Bomb", "Bomb", "ボム"};
inline constexpr const char* practice_TH_BOMB_FRAGMENT[3] = {"Bomb碎片", "Bomb Frag.", "ボムの欠片"};
inline constexpr const char* practice_TH16_SEASON_GAUGE[3] = {"季节槽", "Season \nGauge", "季節ゲージ"};
inline constexpr const char* practice_TH_POWER[3] = {"火力", "Power", "霊力"};
inline constexpr const char* practice_TH_VALUE[3] = {"最大得点", "Value", "最大得点"};
inline constexpr const char* practice_TH_GRAZE[3] = {"擦弹", "Graze", "グレイズ"};
inline constexpr const char* practice_TH16_SEASON_GAUGE_PERCENT[3] = {"季节槽%", "Season \nGauge%", "季節ゲージ%"};
inline constexpr const char* practice_TH_MID_STAGE[3] = {"道中Boss", "Mid Boss", "道中ボス"};
inline constexpr const char* practice_TH_END_STAGE[3] = {"关底Boss", "End Boss", "ボス"};
inline constexpr const char* practice_TH_NONSPELL[3] = {"非符", "Non Spell", "通常"};
inline constexpr const char* practice_TH_SPELL[3] = {"符卡", "Spell Card", "スペカ"};
inline constexpr const char* practice_TH_MUTEKI[3] = {"无敌", "Invincible", "無敵"};
inline constexpr const char* practice_TH_INFBOMBS[3] = {"锁Bomb", "Inf. Bombs", "ボム減らない"};
inline constexpr const char* practice_TH_INFPOWER[3] = {"锁火力", "Inf. Power", "霊力減らない"};
inline constexpr const char* practice_TH_INFSUBP[3] = {"无限季节槽", "inf subP", "inf subP"};
inline constexpr const char* practice_TH_AUTOBOMB[3] = {"自动B", "Auto Bomb", "自動喰らいボム"};
inline constexpr const char* practice_TH_INFLIVES2[3] = {"锁残/不疮", "Inf. Lives/No Continue", "残機減らない/No Continue"};
inline constexpr const char* practice_TH_TIMELOCK[3] = {"锁时", "Time Lock", "残り時間減らない"};
inline constexpr const char* practice_TH_EL_BGM[3] = {"永续BGM", "Everlasting BGM", "永遠に続くBGM"};
inline constexpr const char* practice_THPRAC_INGAMEINFO[3] = {"更多游戏信息", "in game info", "in game info"};
inline constexpr const char* practice_TH_ENEMY_MUTEKI[3] = {"敌人无敌", "Enemy Invincible", "敵無敵"};
inline constexpr const char* practice_THPRAC_INGAMEINFO_MISS_COUNT[3] = {"miss:", "miss:", "miss:"};
inline constexpr const char* practice_THPRAC_INGAMEINFO_BOMB_COUNT[3] = {"bomb:", "bomb:", "bomb:"};
inline constexpr const char* practice_THPRAC_INGAMEINFO_16_RELEASE_COUNT[3] = {"季节解放:", "release:", "release:"};
inline constexpr const char* practice_TH_SPELL_PRAC[3] = {"符卡练习", "Spell Practice", "スペルプラクティス"};
inline constexpr const char* practice_TH16_SUBSEASON[3] = {"子季节", "Sub Season", "サブ季節"};
inline constexpr const char* practice_TH16_SEASON_GAUGE_ALT[3] = {"季节槽", "Season Gauge", "季節ゲージ"};
inline constexpr const char* practice_TH16_BUGFIX[3] = {"Bug修复", "Bug Fix", "不具合修正"};
inline constexpr const char* practice_TH_ADV_OPT[3] = {"高级选项", "Advanced Options", "拡張オプション"};
inline constexpr const char* practice_TH_GAME_SPEED[3] = {"游戏速度", "Game Speed", "ゲームの速度"};
inline constexpr const char* practice_TH_GAMEPLAY[3] = {"游戏进行", "Gameplay", "ゲームプレイ"};
inline constexpr const char* practice_TH_BOSS_FORCE_MOVE_DOWN[3] = {"完全下压", "force boss region to move down", "force boss region to move down"};
inline constexpr const char* practice_TH_BOSS_FORCE_MOVE_DOWN_DESC[3] = {"只给练习用，会对rep造成影响注意，基于原理对部分boss有bug", "for practice, it will affect the rep, buggy for some bosses", "for practice, it will affect the rep, buggy for some bosses"};
inline constexpr const char* practice_TH_BOSS_FORCE_MOVE_DOWN_RANGE[3] = {"下压幅度", "range", "range"};
inline constexpr const char* practice_TH18_UNCAP[3] = {"移除分数限制", "Remove score cap", "スコアキャップ解放"};
inline constexpr const char* practice_THPRAC_INGAMEINFO_TH16_CRASH_BUGFIX[3] = {"天空璋尝试修复消弹崩溃bug", "HSiFS try fix season release crash bug", "HSiFS try fix season release crash bug"};
inline constexpr const char* practice_THPRAC_INGAMEINFO_TH16_CRASH_BUGFIX_DESC[3] = {"不确定能不能用以及rep支持情况...", "not sure about if it able to use or replay support", "not sure about if it able to use or replay support"};
inline constexpr const char* practice_TH_DISABLE_MASTER[3] = {"符卡收率完整显示", "show complete spellcard capture rate", "show complete spellcard capture rate"};
inline constexpr const char* practice_TH_DISABLE_MASTER_DESC[3] = {"不显示master 0/99+等", "no master, 0/99+, etc", "no master, 0/99+, etc"};
inline constexpr const char* practice_TH_ENABLE_LOCK_TIMER[3] = {"启用锁时计时", "enable lock timer", "enable lock timer"};
inline constexpr const char* practice_TH_ADV_FORCE_SHIFT_KEY[3] = {"始终按住Shift键", "force press shift key", "force press shift key"};
inline constexpr const char* practice_THPRAC_AUTO_SHOOT[3] = {"自动射击", "auto shoot", "auto shoot"};
inline constexpr const char* practice_TH_ADV_DISABLE_Z_KEY[3] = {"禁用Z键", "disable Z key", "disable Z key"};
inline constexpr const char* practice_TH_ADV_DISABLE_X_KEY[3] = {"禁用X键", "disable X key", "disable X key"};
inline constexpr const char* practice_TH_ADV_DISABLE_SHIFT_KEY[3] = {"禁用Shift键", "disable shift key", "disable shift key"};
inline constexpr const char* practice_TH_ADV_DISABLE_C_KEY_SAMETIME[3] = {"禁用X同时禁用C键", "disable C key at the same time when disable X", "disable C key at the same time when disable X"};
inline constexpr const char* practice_THPRAC_INFLIVES_MAP[3] = {"将锁残修改为不疮", "map inf.lives to no continue", "map inf.lives to no continue"};
inline constexpr const char* practice_TH_FACTOR_ACB[3] = {"总是计入All Clear Bonus", "Always factor in the \"All Clear Bonus\"", "いつもオールクリアボーナスを加算します"};
inline constexpr const char* practice_THPRAC_BACK[3] = {"返回", "Back", "戻る"};
inline constexpr const char* practice_THPRAC_KB_OPEN[3] = {"打开按键显示", "open key monitor", "open key monitor"};
inline constexpr const char* practice_THPRAC_KB_RECORD_START[3] = {"开始记录APS", "start to record APS", "start to record APS"};
inline constexpr const char* practice_THPRAC_KB_RECORD_STOP[3] = {"停止记录APS", "stop recording", "stop recording"};
inline constexpr const char* practice_THPRAC_FAST_RETRY[3] = {"练习模式快速re", "fast retry for prac mode", "fast retry for prac mode"};
inline constexpr const char* practice_TH_FPS_ADJ[3] = {"FPS调整", "FPS Adjustment", "FPS調整"};
inline constexpr const char* practice_TH_FPS_FREE_ADJ[3] = {"自由调整", "Adjust freely", "自由調整"};
inline constexpr const char* practice_TH_ADV_OPT_APPLY[3] = {"应用", "Apply", "変更を適用"};
inline constexpr const char* practice_TH_ABOUT_THPRAC[3] = {"关于thprac", "About thprac", "thpracのバージョン情報"};
inline constexpr const char* practice_TH_ABOUT_AUTHOR[3] = {"作者：Ack", "Author: Ack", "作者：Ack"};
inline constexpr const char* practice_TH_ABOUT_WEBSITE[3] = {"网站：https://github.com/RUEEE/thprac", "Website: https://github.com/RUEEE/thprac", "ウェブサイト：https://github.com/RUEEE/thprac"};
inline constexpr const char* practice_TH_ABOUT_SHOW_LICENCE[3] = {"显示许可信息", "Show license info", "ライセンス情報を表示"};
inline constexpr const char* practice_TH_ABOUT_HIDE_LICENCE[3] = {"隐藏许可信息", "Hide license info", "ライセンス情報を非表示"};
inline constexpr const char* practice_license = "MIT License\n\nCopyright (c) 2022 Ack\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nof this software and associated documentation files (the \"Software\"), to deal\nin the Software without restriction, including without limitation the rights\nto use, copy, modify, merge, publish, distribute, sublicense, and/or sell\ncopies of the Software, and to permit persons to whom the Software is\nfurnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all\ncopies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR\nIMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,\nFITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE\nAUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER\nLIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,\nOUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE\nSOFTWARE.";
}
