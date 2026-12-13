#pragma once

#include "../Game.h"
#include "../../portable/GameText.hpp"
#include "../../gameLib/CommonFunction/CommonFunctionGraphic.h"
#include "../../gameLib/CommonFunction/CommonFunctionInput.h"
#include "../../gameLib/CommonFunction/CommonFunctionMusicSE.h"
#include "../../gameLib/Graphic/PC98Font.h"
#include <algorithm>
#include <array>
#include <cstring>
#include <string>
#include <vector>

namespace th5w::op {

// Native 640x400 coordinates, centered in the port's 640x480 surface.
constexpr int ScreenY(int y) { return y + 40; }
using Palette = std::array<unsigned char, 48>;
using Input = CCommonFunctionInput;

// TH04 input_s.asm keeps Shift separate from key_det and ignores Ctrl.
inline unsigned short MenuKeys() { return Input::GetAllKeyState() & ~0xc0u; }
inline bool Confirm(unsigned short key) { return Input::ZKey(key) || Input::EnterKey(key); }
inline bool Cancel(unsigned short key) { return Input::ESCKey(key); }

inline void Sound(int id)
{
    if (CGame::GVar().m_activeSeMode != 0)
        CGame::s_pCurGame->m_soundEffect.PlaySound(id);
}

// NAME fades across the high-score black-out, OP1 black-in and key release.
// Approximate KAJA fade speed 1 with the same 56 Hz clock as the ending.
constexpr int ScoreFadeFrames = 17;
inline void FadeNameMusic(int age)
{
    CPMDPlayer::SetVolume((std::max)(0.f, 100.f - age * 100.f / 263.f));
}

inline void PlayCue(std::string stem)
{
    if (CCommonFunctionMusicSE::LoadMusicToPMDFromDat(&CGame::s_pCurGame->m_th5Dat1, stem.data())) {
        if (CGame::GVar().m_bgmMode != 0)
            CPMDPlayer::Play();
    } else {
        CPMDPlayer::Pause();
    }
}

// master.lib palette_show(): quantize to the PC-98 DAC before applying tone.
inline Palette TonedPalette(const Palette& source, int tone)
{
    Palette result{};
    tone = std::clamp(tone, 0, 200);
    for (std::size_t i = 0; i < result.size(); ++i) {
        const int c = source[i] >> 4;
        result[i] = static_cast<unsigned char>(17 * (tone <= 100
            ? c * tone / 100 : 15 - (15 - c) * (200 - tone) / 100));
    }
    return result;
}

// The native polar() uses this integer table, not floating-point sin/cos.
inline int Sine8(int angle)
{
    static constexpr int quarter[] = {
        0,6,13,19,25,31,38,44,50,56,62,68,74,80,86,92,
        98,104,109,115,121,126,132,137,142,147,152,157,162,167,172,177,
        181,185,190,194,198,202,206,209,213,216,220,223,226,229,231,234,
        237,239,241,243,245,247,248,250,251,252,253,254,255,255,256,256,256
    };
    angle &= 255;
    const int offset = angle & 63;
    const int value = quarter[(angle & 64) ? 64 - offset : offset];
    return (angle & 128) ? -value : value;
}

inline void Text(std::string text, int x, int y, const Palette& palette, int color, float alpha = 1, bool bold = false)
{
    const auto* rgb = palette.data() + color * 3;
    const float r=rgb[0]/255.f, g=rgb[1]/255.f, b=rgb[2]/255.f;
    if (auto* translated=locale::Line(text))
        locale::Print(translated,x,ScreenY(y),r,g,b,bold?2:0);
    else locale::Original(text,x,ScreenY(y),r,g,b,bold?2:0);
}

inline void CenteredText(const std::string& text, int center, int y, const Palette& palette, int color, bool bold = true)
{
    const auto* translation = locale::Line(text);
    const int width = translation ? locale::Pixels(translation) : int(text.size()) * 8;
    Text(text, center - width / 2, y, palette, color, 1, bold);
}

inline void BoldText(std::string text, int x, int y, const Palette& palette, int color)
{
    Text(text, x, y, palette, color, 1, true);
}

inline void Box(int x, int y, int width, int height, const Palette& palette, int color)
{
    const auto* rgb = palette.data() + color * 3;
    CCommonFunctionGraphic::DrawRectangle(float(x), float(ScreenY(y)),
        float(x + width - 1), float(ScreenY(y + height - 1)),
        rgb[0] / 255.f, rgb[1] / 255.f, rgb[2] / 255.f);
}

// Keep the decoded indices for palette effects without changing the shared Pi
// decoder. Decode with an identity palette on a private copy (CPIFile expands
// the file's embedded palette in place).
class IndexedPI {
    class Decoder : public CPIFile {
    public:
        using CPIFile::CPIFile;
        bool DecodeIndices(unsigned char* pixels, Palette& palette)
        {
            if (!m_bValidFormat) return false;
            if (m_bHasPalette) std::copy_n(m_palette, palette.size(), palette.begin());
            m_bHasPalette = false;
            Palette identity{};
            for (int i = 0; i < 16; ++i) identity[i * 3] = static_cast<unsigned char>(i);
            return ExtractImageAndPalette(pixels, nullptr, identity.data());
        }
    };

    std::vector<unsigned char> m_indices;
    std::vector<unsigned char> m_rgba;
    int m_width = 0, m_height = 0;
    Palette m_filePalette{};

    void Colorize(unsigned char* out, const Palette& colors, unsigned indexOr) const
    {
        for (std::size_t i = 0; i < m_indices.size(); ++i) {
            std::copy_n(colors.data() + (m_indices[i] | indexOr) * 3, 3, out + i * 4);
            out[i * 4 + 3] = 255;
        }
    }

public:
    bool Load(Cth5DatFile& dat, const char* name, Palette& palette)
    {
        const int id = dat.GetChildFileIndex(name);
        if (id < 0 || dat.GetChildFileLength(id) < 2) return false;
        const auto* data = dat.GetChildFileContentPointer(id);
        const auto* end = data + dat.GetChildFileLength(id);
        const auto* commentEnd = std::find(data + 2, end, 0x1a);
        const auto* terminator = std::find(commentEnd, end, 0);
        if (end - terminator < 16) return false;
        const auto* mode = terminator + 1;
        const int extension = mode[8] * 256 + mode[9];
        const int paletteSize = (*mode & 0x80) ? 0 : 48;
        if (end - mode <= 14 + extension + paletteSize) return false;
        const auto* dimensions = mode + 10 + extension;
        const int width = dimensions[0] * 256 + dimensions[1];
        const int height = dimensions[2] * 256 + dimensions[3];
        if (width < 2 || width > 640 || (width & 1) || height < 1 || height > 400) return false;
        // Keep the unexpanded bytes for zunsoft's multiply-then-DAC-shift fade.
        if (paletteSize) std::copy_n(dimensions + 4, 48, m_filePalette.begin());
        else m_filePalette = palette;

        std::vector<unsigned char> copy(data, end);
        Decoder pi(copy.data(), int(copy.size()));
        m_rgba.resize(width * height * 4);
        if (!pi.DecodeIndices(m_rgba.data(), palette)) return false;
        m_width = width;
        m_height = height;
        m_indices.resize(width * height);
        for (std::size_t i = 0; i < m_indices.size(); ++i) m_indices[i] = m_rgba[i * 4];
        return true;
    }

    unsigned char TopLeft() const { return m_indices[(m_height-1)*m_width]; }

    const Palette& FilePalette() const { return m_filePalette; }

    C2DImage* Image(const Palette& colors, unsigned indexOr = 0) const
    {
        if (m_indices.empty()) return nullptr;
        auto* image = C2DImage::Create2DImage(m_width, m_height);
        if (!image) return nullptr;
        Colorize(image->GetDataPointer(), colors, indexOr);
        if (image->UploadToTexture()) return image;
        image->Destroy();
        return nullptr;
    }

    void Recolor(C2DImage& image, const Palette& colors)
    {
        Colorize(m_rgba.data(), colors, 0);
        glBindTexture(GL_TEXTURE_2D, image.GetTexID());
        glTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, m_width, m_height,
                        GL_RGBA, GL_UNSIGNED_BYTE, m_rgba.data());
    }
};

}
