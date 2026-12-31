#pragma once

#include <cstddef>
#include <cstdint>

namespace th04_desktop {

double NowMs() noexcept;

bool CreateWindowAndGL(const char* title, int width, int height);
void DestroyWindowAndGL() noexcept;
void SwapWindowBuffers() noexcept;
void GetDrawableSize(int* out_w, int* out_h) noexcept;
void* GetGLProcAddress(const char* name) noexcept;
void ToggleFullscreen() noexcept;

bool InitAudio();
void ShutdownAudio() noexcept;
bool LoadEfsBank(const unsigned char* data, int size);
bool LoadEfcBank(const unsigned char* data, int size);
bool AkyuAvailable();
bool LoadPmdSong(const unsigned char* data, int size, int album, float gain);
void AudioPlay() noexcept;
void AudioPause() noexcept;
void AudioResume() noexcept;
void AudioStop() noexcept;
int AudioMeasure() noexcept;
void AudioSetVolume(float vol_0_1) noexcept;
void AudioFadeOut(int speed) noexcept;
void AudioPlaySe(int id, bool beep) noexcept;
void AudioSetEffectVolume(float volume) noexcept;

// Dynamic on-demand Win32 GDI text rasterization (bottom-up RGBA8888, 16px tall).
// No prebaked glyph bitmaps; handles CP932 (Shift-JIS), CP936 (GBK), UTF-8, and UTF-32 (12000).
void RasterTextRgba(const void* ptr, int size, int codepage, unsigned char* out_rgba, int width, bool chinese, bool ui, int fontSize=16);

void ReportError(const char* message) noexcept;

// Resolves relative filenames against the configured TH04 GENSO directory (UTF-8 path).
// Supports reading Unicode archive filenames on Windows ("東方幻想.郷", "幻想郷ED.DAT").
bool OpenAssetPath(const char* name, char* out_utf8_path, std::size_t out_cap) noexcept;
void* OpenAssetFile(const char* name, const char* mode) noexcept; // returns FILE*

} // namespace th04_desktop
