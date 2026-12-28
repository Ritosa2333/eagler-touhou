#ifdef TH_ENABLE_NETPLAY
#include <eagler/netplay/RoomRestartVote.hpp>
#endif
#include "AsciiManager.hpp"

#include <algorithm>
#include <cstdarg>
#include <cstdio>
#include <string>
#include <unordered_set>
#include <vector>

#include "AnmIdx.hpp"
#include "AnmManager.hpp"
#include "Chain.hpp"
#include "Controller.hpp"
#include "EnemyManager.hpp"
#include "GameManager.hpp"
#include "GameWindow.hpp"
#include "Gui.hpp"
#include "Localization.hpp"
#include "Player.hpp"
#include "PracticeRuntime.hpp"
#include "ResultScreen.hpp"
#include "SoundPlayer.hpp"
#include "Supervisor.hpp"
#include "ZunResult.hpp"
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
#include "multiplayer/GameplaySession.hpp"
#endif

ChainElem g_AsciiManagerOnDrawMenusChain;

AsciiManager g_AsciiManager;

ChainElem g_AsciiManagerCalcChain;

ChainElem g_AsciiManagerOnDrawPopupsChain;

namespace
{
bool IsSingleByteSpriteTranslation(const char *text)
{
    if (text == nullptr)
        return false;
    for (const unsigned char *cursor = reinterpret_cast<const unsigned char *>(text); *cursor; ++cursor)
    {
        if (*cursor >= 0x80)
            return false;
    }
    return true;
}

template <typename T>
bool AppendPrintfPiece(std::string &output, const std::string &specifier, T value)
{
    const int length = std::snprintf(nullptr, 0, specifier.c_str(), value);
    if (length < 0 || length > 4096)
        return false;
    std::vector<char> buffer(static_cast<std::size_t>(length) + 1);
    if (std::snprintf(buffer.data(), buffer.size(), specifier.c_str(), value) != length)
        return false;
    output.append(buffer.data(), static_cast<std::size_t>(length));
    return true;
}

bool FormatLegacyAscii(std::string &output, const char *format, va_list args, bool translateStrings)
{
    if (format == nullptr)
        return false;
    output.clear();
    for (std::size_t index = 0; format[index] != '\0'; ++index)
    {
        if (format[index] != '%')
        {
            output.push_back(format[index]);
            continue;
        }

        const std::size_t start = index++;
        if (format[index] == '\0')
            return false;
        if (format[index] == '%')
        {
            output.push_back('%');
            continue;
        }
        while (std::strchr("-+ #0'", format[index]) != nullptr)
            ++index;
        if (format[index] == '*')
            return false;
        while (format[index] >= '0' && format[index] <= '9')
            ++index;
        if (format[index] == '$')
            return false;
        if (format[index] == '.')
        {
            ++index;
            if (format[index] == '*')
                return false;
            while (format[index] >= '0' && format[index] <= '9')
                ++index;
        }
        if (format[index] == '\0' || std::strchr("hljztLI", format[index]) != nullptr)
            return false;

        const char conversion = format[index];
        const std::string specifier(format + start, index - start + 1);
        if (conversion == 'd' || conversion == 'i' || conversion == 'c')
        {
            if (!AppendPrintfPiece(output, specifier, va_arg(args, int)))
                return false;
        }
        else if (std::strchr("uoxX", conversion) != nullptr)
        {
            if (!AppendPrintfPiece(output, specifier, va_arg(args, unsigned int)))
                return false;
        }
        else if (std::strchr("fFeEgGaA", conversion) != nullptr)
        {
            if (!AppendPrintfPiece(output, specifier, va_arg(args, double)))
                return false;
        }
        else if (conversion == 's')
        {
            const char *value = va_arg(args, const char *);
            if (value == nullptr)
                value = "(null)";
            const char *translated = translateStrings ? Localization::AsciiString(value) : value;
            if (translated != value && !IsSingleByteSpriteTranslation(translated))
                translated = value;
            if (!AppendPrintfPiece(output, specifier, translated))
                return false;
        }
        else if (conversion == 'p')
        {
            if (!AppendPrintfPiece(output, specifier, va_arg(args, void *)))
                return false;
        }
        else
        {
            return false;
        }
    }
    return true;
}

bool FormatLocalizedAscii(AsciiManager *manager, const ZunVec3 &sourcePos, ZunVec3 &outputPos,
                          char *output, std::size_t outputSize, const char *format, va_list args)
{
    outputPos = sourcePos;
    Localization::AsciiEntryView entry{};
    const bool active = Localization::Active();
    const bool known = active && Localization::LookupAscii(format, entry);
    const char *selectedFormat = known && entry.hasTranslation &&
                                         IsSingleByteSpriteTranslation(entry.text)
                                     ? entry.text
                                     : format;

    std::string formatted;
    va_list localizedArgs;
    va_copy(localizedArgs, args);
    const bool formattedOk = FormatLegacyAscii(formatted, selectedFormat, localizedArgs, active);
    va_end(localizedArgs);
    if (!formattedOk || formatted.size() >= outputSize)
    {
        va_list fallbackArgs;
        va_copy(fallbackArgs, args);
        const int written = std::vsnprintf(output, outputSize, format, fallbackArgs);
        va_end(fallbackArgs);
        return written >= 0 && static_cast<std::size_t>(written) < outputSize;
    }

    std::memcpy(output, formatted.c_str(), formatted.size() + 1);
    if (known && entry.hasAlignment && manager != nullptr)
    {
        const float charWidth = static_cast<float>(manager->fontSpacing) * manager->scale.x;
        const float baselineExtent = std::strlen(entry.baseline) * charWidth;
        const float outputExtent = formatted.size() * charWidth;
        const float center = sourcePos.x + baselineExtent * 0.5f + entry.extraX;
        outputPos.x = center - outputExtent * 0.5f;
    }
#ifdef TH_DEV_TOOLS
    if (known)
    {
        static std::unordered_set<std::string> loggedIds;
        if (loggedIds.emplace(entry.id).second)
        {
            Supervisor::DebugPrint(
                "th07 thcrap ASCII display: id=%s fmt=%s text=%s x=%.3f->%.3f align=%d\n",
                entry.id, format, output, sourcePos.x, outputPos.x, entry.hasAlignment ? 1 : 0);
        }
    }
#endif
    return true;
}

#if defined(TH_DEV_TOOLS) && defined(TH_ENABLE_THCRAP)
bool DebugFormatLocalizedAscii(AsciiManager *manager, const ZunVec3 &sourcePos, ZunVec3 &outputPos,
                               char *output, std::size_t outputSize, const char *format, ...)
{
    va_list args;
    va_start(args, format);
    const bool result = FormatLocalizedAscii(manager, sourcePos, outputPos, output, outputSize,
                                             format, args);
    va_end(args);
    return result;
}
#endif
} // namespace

void AsciiManager::UpdateScripts()
{
    g_AnmManager->ExecuteScript(&this->cherryGauge);
    g_AnmManager->ExecuteScript(&this->cherryDigit);
    g_AnmManager->ExecuteScript(&this->bossMarkers[0]);
    g_AnmManager->ExecuteScript(&this->bossMarkers[1]);
    g_AnmManager->ExecuteScript(&this->bossMarkers[2]);
    g_AnmManager->ExecuteScript(&this->bossMarkers[3]);
    g_AnmManager->ExecuteScript(&this->cherryBorderActive);
}

AsciiManager::AsciiManager()
{
}

PauseMenu::PauseMenu()
{
}

RetryMenu::RetryMenu()
{
}

void IncrementCapped(u32 *param, u32 cap)
{
    if (*param < cap)
    {
        (*param)++;
    }
}

u32 AsciiManager::OnUpdate(AsciiManager *arg)
{
    i32 i;
    AsciiManagerPopup *curPopup;

    arg->UpdatePrev();

    if (!g_GameManager.isInPauseMenu && !g_GameManager.isInRetryMenu)
    {
        curPopup = arg->popups;
        for (i = 0; i < ARRAY_SIZE_SIGNED(arg->popups); i++, curPopup++)
        {
            if (!curPopup->isInUse)
            {
                continue;
            }

            curPopup->prevPos = curPopup->pos;
            curPopup->pos.y -= 0.5f * g_Supervisor.effectiveFramerateMultiplier;
            curPopup->timer++;
            if (curPopup->timer > 60)
            {
                curPopup->isInUse = 0;
            }
        }
    }
    else if (g_GameManager.isInPauseMenu)
    {
        arg->pauseMenu.OnUpdate();
    }
    if (g_GameManager.isInRetryMenu)
    {
        arg->retryMenu.OnUpdate();
    }
    arg->UpdateScripts();
    if (g_GameManager.demo)
    {
        if (arg->vm.anmFileIdx == 0)
        {
            g_AnmManager->SetAnmIdxAndExecuteScript(&arg->vm, ANM_SCRIPT_ASCII_DEMO_MARKER);
        }
        g_AnmManager->ExecuteScript(&arg->vm);
    }
    else
    {
        arg->vm.anmFileIdx = 0;
    }
    return CHAIN_CALLBACK_RESULT_CONTINUE;
}

u32 AsciiManager::OnDrawMenus(AsciiManager *arg)
{
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    if(MultiplayerGameplay::GetState().spectator){arg->DrawStrings();arg->numStrings=0;return CHAIN_CALLBACK_RESULT_CONTINUE;}
#endif
    arg->DrawStrings();
    arg->numStrings = 0;
    arg->pauseMenu.OnDraw();
    arg->retryMenu.OnDraw();
    if (arg->vm.anmFileIdx != 0)
    {
        g_AnmManager->DrawNoRotation(&arg->vm);
    }
    if (g_GameManager.isInPauseMenu || g_GameManager.isInRetryMenu)
    {
        // Pause/Retry draw in the playfield viewport. Flush their queued
        // sprites before restoring the full portable framebuffer, otherwise
        // the right-side HUD and later screen effects inherit the clip.
        g_AnmManager->Flush();
        g_Supervisor.viewport.x = 0;
        g_Supervisor.viewport.y = 0;
        g_Supervisor.viewport.width = 640;
        g_Supervisor.viewport.height = 480;
        g_Supervisor.gfxDevice->SetViewport(g_Supervisor.viewport);
    }
    return CHAIN_CALLBACK_RESULT_CONTINUE;
}

u32 AsciiManager::OnDrawPopups(AsciiManager *arg)
{
    arg->DrawPopups();
    return CHAIN_CALLBACK_RESULT_CONTINUE;
}

void AsciiManager::InitializeVms()
{
    memset(&this->largeTextVm, 0, sizeof(AnmVm));
    memset(&this->smallScorePopupVm, 0, sizeof(AnmVm));
    memset(&this->strings, 0, sizeof(this->strings));
    memset(&this->pauseMenu, 0, sizeof(PauseMenu));
    memset(&this->retryMenu, 0, sizeof(RetryMenu));
    memset(&this->popups, 0, sizeof(this->popups));
    this->numStrings = 0;
    this->isGui = FALSE;
    this->isSelected = FALSE;
    this->nextPopupIndex1 = 0;
    this->nextPopupIndex2 = 0;
    this->unused_74e4 = 0;
    this->color = 0xffffffff;
    this->scale.x = 1.0f;
    this->scale.y = 1.0f;
    this->largeTextVm.anchor = 3;
    g_AnmManager->InitializeAndSetActiveSprite(&this->largeTextVm, ANM_SPRITE_ASCII_LARGE_FONT);
    g_AnmManager->InitializeAndSetActiveSprite(&this->smallScorePopupVm,
                                               ANM_SPRITE_ASCII_SMALL_SCORE);
    this->largeTextVm.pos.z = 0.1f;
    this->isSelected = FALSE;
    this->fontSpacing = 14;
    this->SetFadeState(this->uiFadeState);
}

void AsciiManager::InitializeOtherVms()
{
    g_AnmManager->SetAnmIdxAndExecuteScript(&this->cherryGauge, ANM_SCRIPT_ASCII_CHERRY_GAUGE);
    g_AnmManager->SetAnmIdxAndExecuteScript(&this->cherryDigit, ANM_SCRIPT_ASCII_DIGIT);
    g_AnmManager->SetAnmIdxAndExecuteScript(&this->cherryBorderActive,
                                            ANM_SCRIPT_ASCII_CHERRY_BORDER);
    g_AnmManager->SetAnmIdxAndExecuteScript(&this->bossMarkers[0], ANM_SCRIPT_ASCII_BOSS_MARKER);
    g_AnmManager->SetAnmIdxAndExecuteScript(&this->bossMarkers[1], ANM_SCRIPT_ASCII_BOSS_MARKER);
    g_AnmManager->SetAnmIdxAndExecuteScript(&this->bossMarkers[2], ANM_SCRIPT_ASCII_BOSS_MARKER);
    g_AnmManager->SetAnmIdxAndExecuteScript(&this->bossMarkers[3], ANM_SCRIPT_ASCII_BOSS_MARKER);
}

ZunResult AsciiManager::AddedCallback(AsciiManager *arg)
{
    memset(arg, 0, sizeof(AsciiManager));
    if (g_AnmManager->LoadAnms(ANM_FILE_ASCII, "data/ascii.anm", ANM_OFFSET_ASCII) != ZUN_SUCCESS)
    {
        return ZUN_ERROR;
    }

    if (g_AnmManager->LoadAnms(ANM_FILE_CAPTURE, "data/capture.anm", ANM_OFFSET_CAPTURE) !=
        ZUN_SUCCESS)
    {
        return ZUN_ERROR;
    }

    arg->InitializeVms();
    arg->InitializeOtherVms();
    return ZUN_SUCCESS;
}

ZunResult AsciiManager::DeletedCallback(AsciiManager *arg)
{
    (void)arg;

    g_AnmManager->ReleaseAnm(ANM_FILE_ASCII_0);
    g_AnmManager->ReleaseAnm(ANM_FILE_ASCII_1);
    g_AnmManager->ReleaseAnm(ANM_FILE_CAPTURE);
    g_AnmManager->ReleaseAnm(ANM_FILE_ASCII_2);
    return ZUN_SUCCESS;
}

ZunResult AsciiManager::RegisterChain()
{
    AsciiManager *mgr = &g_AsciiManager;
    g_AsciiManagerCalcChain.callback = (ChainCallback)OnUpdate;
    g_AsciiManagerCalcChain.addedCallback = NULL;
    g_AsciiManagerCalcChain.deletedCallback = NULL;
    g_AsciiManagerCalcChain.addedCallback = (ChainLifecycleCallback)AddedCallback;
    g_AsciiManagerCalcChain.deletedCallback = (ChainLifecycleCallback)DeletedCallback;
    g_AsciiManagerCalcChain.arg = mgr;

    if (g_Chain.AddToCalcChain(&g_AsciiManagerCalcChain, 1))
    {
        return ZUN_ERROR;
    }

    g_AsciiManagerOnDrawMenusChain.callback = (ChainCallback)OnDrawMenus;
    g_AsciiManagerOnDrawMenusChain.addedCallback = NULL;
    g_AsciiManagerOnDrawMenusChain.deletedCallback = NULL;
    g_AsciiManagerOnDrawMenusChain.arg = mgr;
    g_Chain.AddToDrawChain(&g_AsciiManagerOnDrawMenusChain, 16);
    g_AsciiManagerOnDrawPopupsChain.callback = (ChainCallback)OnDrawPopups;
    g_AsciiManagerOnDrawPopupsChain.addedCallback = NULL;
    g_AsciiManagerOnDrawPopupsChain.deletedCallback = NULL;
    g_AsciiManagerOnDrawPopupsChain.arg = mgr;
    g_Chain.AddToDrawChain(&g_AsciiManagerOnDrawPopupsChain, 11);
    return ZUN_SUCCESS;
}

void AsciiManager::CutChain()
{
    g_Chain.Cut(&g_AsciiManagerCalcChain);
    g_Chain.Cut(&g_AsciiManagerOnDrawMenusChain);
    g_Chain.Cut(&g_AsciiManagerOnDrawPopupsChain);
}

void AsciiManager::AddString(ZunVec3 *pos, const char *text)
{
    if (this->numStrings >= ARRAY_SIZE_SIGNED(this->strings))
    {
        return;
    }

    AsciiManagerString *curString = &this->strings[this->numStrings];
    if (strlen(text) >= sizeof(curString->text))
    {
        return;
    }

    this->numStrings++;

    strcpy(curString->text, text);
    curString->pos = *pos;
    curString->color = this->color;
    curString->scale.x = this->scale.x;
    curString->scale.y = this->scale.y;
    curString->isGui = this->isGui;

    if (g_Supervisor.IsSoftwareTexturing())
    {
        curString->isSelected = this->isSelected;
    }
    else
    {
        curString->isSelected = FALSE;
    }
}

void AsciiManager::AddFormatText(AsciiManager *manager, ZunVec3 *pos, const char *fmt, ...)
{
    char str[508];
    va_list args;

    va_start(args, fmt);
    ZunVec3 localizedPos = *pos;
    if (FormatLocalizedAscii(manager, *pos, localizedPos, str, sizeof(str), fmt, args))
        manager->AddString(&localizedPos, str);
    va_end(args);
}

#if defined(TH_DEV_TOOLS) && defined(TH_ENABLE_THCRAP)
bool AsciiManager::DebugLocalizedFormatSelfTest()
{
    if (!Localization::Active())
        return false;
    AsciiManager manager;
    manager.fontSpacing = 14;
    manager.scale.x = 1.0f;
    manager.scale.y = 1.0f;
    ZunVec3 sourcePos{};
    sourcePos.x = 100.0f;
    sourcePos.y = 40.0f;
    ZunVec3 outputPos{};
    char output[508];

    Localization::AsciiEntryView fullPower{};
    if (!Localization::LookupAscii("Full Power Mode!", fullPower))
        return false;
    const char *expectedFullPower =
        fullPower.hasTranslation && IsSingleByteSpriteTranslation(fullPower.text)
            ? fullPower.text
            : "Full Power Mode!";

    if (!DebugFormatLocalizedAscii(&manager, sourcePos, outputPos, output, sizeof(output),
                                   "Full Power Mode!") ||
        std::strcmp(output, expectedFullPower) != 0)
        return false;
    const float expectedFullPowerX =
        sourcePos.x + std::strlen("Full Power Mode!") * 14.0f * 0.5f + 8.5f -
        std::strlen(expectedFullPower) * 14.0f * 0.5f;
    if (outputPos.x != expectedFullPowerX || outputPos.y != sourcePos.y)
        return false;

    const char *stage1Source = "Stage1  ";
    const char *expectedStage1 = Localization::AsciiString(stage1Source);
    if (!IsSingleByteSpriteTranslation(expectedStage1))
        expectedStage1 = stage1Source;
    if (!DebugFormatLocalizedAscii(&manager, sourcePos, outputPos, output, sizeof(output),
                                   "%s %8s  %6s %7s  %8s",
                                   "Stage1  ", "NAME", "DATE", "PLAYER", "RANK") ||
        std::strstr(output, expectedStage1) == nullptr ||
        outputPos.x != sourcePos.x)
        return false;

    const char *expectedMax = Localization::AsciiString("MAX");
    if (!IsSingleByteSpriteTranslation(expectedMax))
        expectedMax = "MAX";
    if (!DebugFormatLocalizedAscii(&manager, sourcePos, outputPos, output, sizeof(output), "MAX") ||
        std::strcmp(output, expectedMax) != 0 || outputPos.x != sourcePos.x)
        return false;

    if (!DebugFormatLocalizedAscii(&manager, sourcePos, outputPos, output, sizeof(output),
                                   "Unknown %d", 42) ||
        std::strcmp(output, "Unknown 42") != 0 || outputPos.x != sourcePos.x)
        return false;
    return true;
}
#endif

void AsciiManager::DrawStrings()
{
    f32 charWidth;
    ZunBool guiString;
    char *text;
    AsciiManagerString *string;
    i32 i;

    std::stable_sort(
        this->strings, this->strings + this->numStrings,
        [](const AsciiManagerString &a, const AsciiManagerString &b) { return a.isGui < b.isGui; });
    guiString = TRUE;
    string = this->strings;
    this->smallScorePopupVm.visible = 1;
    this->smallScorePopupVm.anchor = 3;
    for (i = 0; i < this->numStrings; i++, string++)
    {
        this->smallScorePopupVm.pos = string->pos;
        text = string->text;
        this->smallScorePopupVm.scale.x = string->scale.x;
        this->smallScorePopupVm.scale.y = string->scale.y;
        this->smallScorePopupVm.prevScale = this->smallScorePopupVm.scale;
        charWidth = (f32)this->fontSpacing * string->scale.x;
        if (guiString != string->isGui)
        {
            guiString = string->isGui;
            g_AnmManager->Flush();
            if (guiString)
            {
                g_Supervisor.viewport.x = g_GameManager.arcadeRegionTopLeftPos.x;
                g_Supervisor.viewport.y = g_GameManager.arcadeRegionTopLeftPos.y;
                g_Supervisor.viewport.width = g_GameManager.arcadeRegionSize.x;
                g_Supervisor.viewport.height = g_GameManager.arcadeRegionSize.y;
                g_Supervisor.gfxDevice->SetViewport(g_Supervisor.viewport);
            }
            else
            {
                g_Supervisor.viewport.x = 0;
                g_Supervisor.viewport.y = 0;
                g_Supervisor.viewport.width = GAME_WINDOW_WIDTH;
                g_Supervisor.viewport.height = GAME_WINDOW_HEIGHT;
                g_Supervisor.gfxDevice->SetViewport(g_Supervisor.viewport);
            }
        }
        while (*(u8 *)text != 0)
        {
            if (*(u8 *)text == '\n')
            {
                this->smallScorePopupVm.pos.y += 16.0f * string->scale.y;
                this->smallScorePopupVm.pos.x = string->pos.x;
            }
            else if (*(u8 *)text == ' ')
            {
                this->smallScorePopupVm.pos.x += charWidth;
            }
            else
            {
                if (!string->isSelected)
                {
                    this->smallScorePopupVm.sprite = &g_AnmManager->sprites[(u8)*text - 1];
                    this->smallScorePopupVm.color.color = string->color;
                }
                else
                {
                    this->smallScorePopupVm.sprite = &g_AnmManager->sprites[(u8)*text + 124];
                    this->smallScorePopupVm.color.color = 0xffffffff;
                }
                this->smallScorePopupVm.prevColor = this->smallScorePopupVm.color;
                g_AnmManager->DrawNoRotation(&this->smallScorePopupVm);
                this->smallScorePopupVm.pos.x += charWidth;
            }
            text++;
        }
    }

    g_AnmManager->Flush();
    g_Supervisor.viewport.x = 0;
    g_Supervisor.viewport.y = 0;
    g_Supervisor.viewport.width = 640;
    g_Supervisor.viewport.height = 480;
    g_Supervisor.gfxDevice->SetViewport(g_Supervisor.viewport);
    f32 interpPlayerX = utils::Lerp(g_Player.prevPos.x, g_Player.pos.x, g_RenderAlpha);
    for (i = 0; i < ARRAY_SIZE_SIGNED(this->bossMarkers); i++)
    {
        Enemy *boss = g_EnemyManager.bosses[i];
        if (boss && !boss->hasNoCollision)
        {
            f32 interpBossX = utils::Lerp(boss->prevPos.x, boss->pos.x, g_RenderAlpha);
            this->bossMarkers[i].pos.x = interpBossX + 32.0f;
            this->bossMarkers[i].pos.y = 472.0f;
            this->bossMarkers[i].pos.z = 0.0f;
        }
        else
        {
            this->bossMarkers[i].pos.x = -999.0f;
        }

        if (this->bossMarkers[i].pos.x >= 56.0f && this->bossMarkers[i].pos.x <= 392.0f)
        {
            charWidth = fabsf(this->bossMarkers[i].pos.x - 32.0f - interpPlayerX);
            if (charWidth < 64.0f)
            {
                this->bossMarkers[i].color.bytes.a = charWidth * 128.0f / 64.0f + 48.0f;
            }
            else
            {
                this->bossMarkers[i].color.bytes.a = 176;
            }
            if (this->bossDamageTint[i] != 0)
            {
                this->bossMarkers[i].color.bytes.a = 128;
                this->bossMarkers[i].color.bytes.r = 64;
                this->bossMarkers[i].color.bytes.g = 64;
                this->bossMarkers[i].color.bytes.b = 255;
            }
            else
            {
                this->bossMarkers[i].color.bytes.r = 255;
                this->bossMarkers[i].color.bytes.g = 255;
                this->bossMarkers[i].color.bytes.b = 255;
            }
            this->bossMarkers[i].prevColor = this->bossMarkers[i].color;
            g_AnmManager->DrawNoRotation(&this->bossMarkers[i]);
        }
    }
}

void AsciiManager::CreatePopup1(ZunVec3 *pos, i32 value, u32 color)
{
    i32 characterCount;
    AsciiManagerPopup *popup;

    if (this->nextPopupIndex1 >= MAX_POPUP1)
    {
        this->nextPopupIndex1 = 0;
    }
    popup = this->popups + this->nextPopupIndex1;
    popup->isInUse = 1;
    characterCount = 0;
    if (value >= 0)
    {
        while (value != 0)
        {
            popup->digits[characterCount++] = (char)(value % 10);
            value /= 10;
        }
    }
    else
    {
        popup->digits[characterCount++] = '\n';
    }
    if (characterCount == 0)
    {
        popup->digits[characterCount++] = 0;
    }
    popup->characterCount = (u8)characterCount;
    popup->color = color;
    popup->timer = 0;
    popup->pos = *pos;
    popup->pos.x += g_GameManager.arcadeRegionTopLeftPos.x;
    popup->pos.y += g_GameManager.arcadeRegionTopLeftPos.y;
    popup->prevPos = popup->pos;
    this->nextPopupIndex1++;
}

void AsciiManager::CreatePopup2(ZunVec3 *pos, i32 value, u32 color)
{
    i32 characterCount;
    AsciiManagerPopup *popup;

    if (this->nextPopupIndex2 >= MAX_POPUP2)
    {
        this->nextPopupIndex2 = 0;
    }
    popup = &this->popups[this->nextPopupIndex2 + MAX_POPUP1];
    popup->isInUse = 1;
    characterCount = 0;
    if (value >= 0)
    {
        while (value != 0)
        {
            popup->digits[characterCount++] = (char)(value % 10);
            value /= 10;
        }
    }
    else
    {
        popup->digits[characterCount++] = '\n';
    }
    if (characterCount == 0)
    {
        popup->digits[characterCount++] = 0;
    }
    popup->characterCount = (u8)characterCount;
    popup->color = color;
    popup->timer = 0;
    popup->pos = *pos;
    popup->pos.x += g_GameManager.arcadeRegionTopLeftPos.x;
    popup->pos.y += g_GameManager.arcadeRegionTopLeftPos.y;
    popup->prevPos = popup->pos;
    this->nextPopupIndex2++;
}

bool PauseMenu::NeedsConfirmedInput() const
{
    return curState == PAUSE_MENU_STATE_INIT ||
        (numFrames >= 20 && (curState == PAUSE_MENU_STATE_UNPAUSING ||
         curState == PAUSE_MENU_STATE_RETURN_TO_MENU || curState == PAUSE_MENU_STATE_RESTART_STAGE));
}

i32 PauseMenu::OnUpdate()
{
    u32 i;

    this->UpdatePrev();

    // The same synchronized Escape edge that opens the shared pause menu can
    // reach PauseMenu on its first initialization tick.  State 0 has not built
    // its sprites yet, so treating that edge as an immediate close skips menu
    // setup on whichever peer happened to enter first.
    if (WAS_PRESSED_RAW(TH_BUTTON_MENU) && this->curState != 0 &&
        this->curState != 4)
    {
        g_SoundPlayer.PlaySoundByIdx(SOUND_SELECT, 0);
        this->curState = 4;
        for (i = 0; i < 10; i++)
        {
            if (this->menuSprites[i].visible)
            {
                this->menuSprites[i].pendingInterrupt = 2;
            }
        }
        this->numFrames = 0;
        this->menuBackground.pendingInterrupt = 1;
    }
    if (WAS_PRESSED_RAW(TH_BUTTON_Q) && this->curState != PAUSE_MENU_STATE_RETURN_TO_MENU)
    {
        g_SoundPlayer.PlaySoundByIdx(SOUND_SELECT, 0);
        this->curState = PAUSE_MENU_STATE_RETURN_TO_MENU;
        for (i = 0; i < ARRAY_SIZE(this->menuSprites); i++)
        {
            if (this->menuSprites[i].visible)
            {
                this->menuSprites[i].pendingInterrupt = 2;
            }
        }
        this->numFrames = 0;
    }
    if (!g_GameManager.replay && WAS_PRESSED_RAW(TH_BUTTON_RESET) &&
        this->curState != PAUSE_MENU_STATE_RETURN_TO_MENU
#ifdef TH_ENABLE_NETPLAY
        && !Netplay::RequestRoomRestart()
#endif
    )
    {
        g_SoundPlayer.PlaySoundByIdx(SOUND_SELECT, 0);
        this->curState = PAUSE_MENU_STATE_RESTART_STAGE;
        for (i = 0; i < ARRAY_SIZE(this->menuSprites); i++)
        {
            if (this->menuSprites[i].visible)
            {
                this->menuSprites[i].pendingInterrupt = 2;
            }
        }
        this->numFrames = 0;
    }
    switch (this->curState)
    {
    case PAUSE_MENU_STATE_INIT:
        for (i = 0; i < ARRAY_SIZE(this->menuSprites); i++)
        {
            g_AnmManager->SetAnmIdxAndExecuteScript(&this->menuSprites[i],
                                                    i + ANM_SCRIPT_ASCII_PAUSE_MENU);
        }
        for (i = 0; i < 4; i++)
        {
            this->menuSprites[i].pendingInterrupt = 1;
        }
        g_AnmManager->SetActiveSprite(&this->menuSprites[7],
                                      g_GameManager.difficulty +
                                          ANM_SPRITE_ASCII_PAUSE_MENU_DIFFICULTY);
        if (!g_GameManager.practice)
        {
            this->menuSprites[8].SetInvisible();
        }
        if (g_GameManager.defaultCfg->slowMode == 0)
        {
            this->menuSprites[9].SetInvisible();
        }
        if (g_GameManager.replay)
        {
            this->menuSprites[3].currentInstruction = NULL;
        }
        this->curState++;
        this->numFrames = 0;
        if (g_Supervisor.hasLockableBackbuffer)
        {
            g_AnmManager->SetAnmIdxAndExecuteScript(&this->menuBackground, ANM_OFFSET_MENU_BG);
            if (g_AnmManager->CreateScreenshotTexture(
                    this->menuBackground.sprite->startPixelInclusive.x,
                    this->menuBackground.sprite->startPixelInclusive.y,
                    this->menuBackground.sprite->heightPx, this->menuBackground.sprite->widthPx))
            {
                this->curState = PAUSE_MENU_STATE_INIT;
                return 0;
            }
            g_AnmManager->TakeScreenshotIfRequested();
            this->menuBackground.pos.x = 32.0f;
            this->menuBackground.pos.y = 16.0f;
            this->menuBackground.pos.z = 0.0f;
        }
    case PAUSE_MENU_STATE_SELECTING_UNPAUSE:
        this->menuSprites[1].color.color = 0xffffffff;
        this->menuSprites[3].color.color = 0x80303030;
        this->menuSprites[2].color.color = 0x80303030;
        this->menuSprites[1].offset = ZunVec3(-4.0f, -4.0f, 0.0f);
        this->menuSprites[3].offset = ZunVec3(0.0f, 0.0f, 0.0f);
        this->menuSprites[2].offset = this->menuSprites[3].offset;
        if (this->numFrames >= 4)
        {
            if (!g_GameManager.replay)
            {
                if (WAS_PRESSED_RAW(TH_BUTTON_UP))
                {
                    this->curState = PAUSE_MENU_STATE_SELECTING_RESTART;
                    g_SoundPlayer.PlaySoundByIdx(SOUND_SHOOTING, 0);
                }
            }
            else if (WAS_PRESSED_RAW(TH_BUTTON_UP))
            {
                this->curState = PAUSE_MENU_STATE_SELECTING_RETURN;
                g_SoundPlayer.PlaySoundByIdx(SOUND_SHOOTING, 0);
            }
            if (WAS_PRESSED_RAW(TH_BUTTON_DOWN))
            {
                this->curState = PAUSE_MENU_STATE_SELECTING_RETURN;
                g_SoundPlayer.PlaySoundByIdx(SOUND_SHOOTING, 0);
            }
            if (WAS_PRESSED_RAW(TH_BUTTON_SELECTMENU))
            {
                g_SoundPlayer.PlaySoundByIdx(SOUND_SELECT, 0);
                for (i = 0; i < 4; i++)
                {
                    this->menuSprites[i].pendingInterrupt = 2;
                }
                this->curState = PAUSE_MENU_STATE_UNPAUSING;
                this->numFrames = 0;
                this->menuBackground.pendingInterrupt = 1;
            }
        }
        break;
    case PAUSE_MENU_STATE_SELECTING_RETURN:
        this->menuSprites[3].color.color = 0x80303030;
        this->menuSprites[1].color.color = 0x80303030;
        this->menuSprites[2].color.color = 0xffffffff;
        this->menuSprites[3].offset = ZunVec3(0.0f, 0.0f, 0.0f);
        this->menuSprites[1].offset = this->menuSprites[3].offset;
        this->menuSprites[2].offset = ZunVec3(-4.0f, -4.0f, 0.0f);
        if (this->numFrames >= 4)
        {
            if (WAS_PRESSED_RAW(TH_BUTTON_UP))
            {
                this->curState = PAUSE_MENU_STATE_SELECTING_UNPAUSE;
                g_SoundPlayer.PlaySoundByIdx(SOUND_SHOOTING, 0);
            }
            if (g_GameManager.replay)
            {
                if (WAS_PRESSED_RAW(TH_BUTTON_DOWN))
                {
                    this->curState = PAUSE_MENU_STATE_SELECTING_UNPAUSE;
                    g_SoundPlayer.PlaySoundByIdx(SOUND_SHOOTING, 0);
                }
            }
            else
            {
                if (WAS_PRESSED_RAW(TH_BUTTON_DOWN))
                {
                    this->curState = PAUSE_MENU_STATE_SELECTING_RESTART;
                    g_SoundPlayer.PlaySoundByIdx(SOUND_SHOOTING, 0);
                }
            }
            if (WAS_PRESSED_RAW(TH_BUTTON_SELECTMENU))
            {
                g_SoundPlayer.PlaySoundByIdx(SOUND_SELECT, 0);
                for (i = 0; i < 4; i++)
                {
                    this->menuSprites[i].pendingInterrupt = 2;
                }
                for (; i < 7; i++)
                {
                    this->menuSprites[i].pendingInterrupt = 1;
                }
                this->curState = PAUSE_MENU_STATE_CONFIRM_RETURN_SELECTING_NO;
                this->numFrames = 0;
            }
        }
        break;
    case PAUSE_MENU_STATE_SELECTING_RESTART:
        this->menuSprites[2].color.color = 0x80303030;
        this->menuSprites[1].color.color = 0x80303030;
        this->menuSprites[3].color.color = 0xffffffff;
        this->menuSprites[2].offset = ZunVec3(0.0f, 0.0f, 0.0f);
        this->menuSprites[1].offset = this->menuSprites[2].offset;
        this->menuSprites[3].offset = ZunVec3(-4.0f, -4.0f, 0.0f);
        if (this->numFrames >= 4)
        {
            if (WAS_PRESSED_RAW(TH_BUTTON_UP))
            {
                this->curState = 2;
                g_SoundPlayer.PlaySoundByIdx(SOUND_SHOOTING, 0);
            }
            if (WAS_PRESSED_RAW(TH_BUTTON_DOWN))
            {
                this->curState = 1;
                g_SoundPlayer.PlaySoundByIdx(SOUND_SHOOTING, 0);
            }
            if (WAS_PRESSED_RAW(TH_BUTTON_SELECTMENU)
#ifdef TH_ENABLE_NETPLAY
                && !Netplay::RequestRoomRestart()
#endif
            )
            {
                g_SoundPlayer.PlaySoundByIdx(SOUND_SELECT, 0);
                for (i = 0; (i32)i < 4; i++)
                {
                    this->menuSprites[i].pendingInterrupt = 2;
                }
                for (; (i32)i < 7; i++)
                {
                    this->menuSprites[i].pendingInterrupt = 1;
                }
                this->curState = 8;
                this->numFrames = 0;
            }
        }
        break;
    case 4:
        if (this->numFrames >= 20)
        {
            PracticeRuntime::FilterUnpauseInput();
            this->curState = 0;
            g_GameManager.isInPauseMenu = 0;
            for (i = 0; i < 10; i++)
            {
                this->menuSprites[i].SetInvisible();
            }
            // th07_bgm_st6_3: direct advanced-section starts already have a
            // live BGM, so unlike vanilla Stage6's 300-frame intro delay they
            // must always receive AUDIO_UNPAUSE here.
            if (PracticeRuntime::AdvancedSectionActive() ||
                g_GameManager.currentStage != 6 || g_Gui.frameCounter >= 300)
            {
                g_SoundPlayer.PushCommand(AUDIO_UNPAUSE, 0, (char *)"UnPause");
            }
            g_Supervisor.currentTime = SDL_GetTicks();
            g_GameWindow.ResetAccumulator();
        }
        break;
    case PAUSE_MENU_STATE_CONFIRM_RETURN_SELECTING_YES:
    case PAUSE_MENU_STATE_CONFIRM_RESTART_SELECTING_YES:
        this->menuSprites[5].color.color = 0xffff8080;
        this->menuSprites[6].color.color = 0x80808080;
        this->menuSprites[5].offset = ZunVec3(-4.0f, -4.0f, 0.0f);
        this->menuSprites[6].offset = ZunVec3(0.0f, 0.0f, 0.0f);
        if (this->numFrames >= 4)
        {
            if (WAS_PRESSED_RAW(TH_BUTTON_UP) || WAS_PRESSED_RAW(TH_BUTTON_DOWN))
            {
                if (this->curState == PAUSE_MENU_STATE_CONFIRM_RETURN_SELECTING_YES)
                {
                    this->curState = PAUSE_MENU_STATE_CONFIRM_RETURN_SELECTING_NO;
                }
                else
                {
                    this->curState = PAUSE_MENU_STATE_CONFIRM_RESTART_SELECTING_NO;
                }
                g_SoundPlayer.PlaySoundByIdx(SOUND_SHOOTING, 0);
            }
            if (WAS_PRESSED_RAW(TH_BUTTON_SELECTMENU))
            {
                g_SoundPlayer.PlaySoundByIdx(SOUND_SELECT, 0);
                for (i = 4; i < 7; i++)
                {
                    this->menuSprites[i].pendingInterrupt = 2;
                }
                if (this->curState == PAUSE_MENU_STATE_CONFIRM_RETURN_SELECTING_YES)
                {
                    this->curState = PAUSE_MENU_STATE_RETURN_TO_MENU;
                }
                else
                {
                    this->curState = PAUSE_MENU_STATE_RESTART_STAGE;
                }
                this->numFrames = 0;
            }
        }
        break;
    case PAUSE_MENU_STATE_CONFIRM_RETURN_SELECTING_NO:
    case PAUSE_MENU_STATE_CONFIRM_RESTART_SELECTING_NO:
        this->menuSprites[5].color.color = 0x80808080;
        this->menuSprites[6].color.color = 0xffff8080;
        this->menuSprites[5].offset = ZunVec3(0.0f, 0.0f, 0.0f);
        this->menuSprites[6].offset = ZunVec3(-4.0f, -4.0f, 0.0f);
        if (this->numFrames >= 4)
        {
            if (WAS_PRESSED_RAW(TH_BUTTON_UP) || WAS_PRESSED_RAW(TH_BUTTON_DOWN))
            {
                if (this->curState == PAUSE_MENU_STATE_CONFIRM_RETURN_SELECTING_NO)
                {
                    this->curState = PAUSE_MENU_STATE_CONFIRM_RETURN_SELECTING_YES;
                }
                else
                {
                    this->curState = PAUSE_MENU_STATE_CONFIRM_RESTART_SELECTING_YES;
                }
                g_SoundPlayer.PlaySoundByIdx(SOUND_SHOOTING, 0);
            }
            if (WAS_PRESSED_RAW(TH_BUTTON_SELECTMENU))
            {
                g_SoundPlayer.PlaySoundByIdx(SOUND_SELECT, 0);
                for (i = 0; i < 4; i++)
                {
                    this->menuSprites[i].pendingInterrupt = 1;
                }
                for (; i < 7; i++)
                {
                    this->menuSprites[i].pendingInterrupt = 2;
                }
                if (this->curState == PAUSE_MENU_STATE_CONFIRM_RETURN_SELECTING_NO)
                {
                    this->curState = PAUSE_MENU_STATE_SELECTING_RETURN;
                }
                else
                {
                    this->curState = PAUSE_MENU_STATE_SELECTING_RESTART;
                }
                this->numFrames = 0;
            }
        }
        break;
    case PAUSE_MENU_STATE_RETURN_TO_MENU:
        if (this->numFrames >= 20)
        {
            ResultScreen::SavePracticePauseExit();
            this->curState = PAUSE_MENU_STATE_INIT;
            g_GameManager.isInPauseMenu = 0;
            g_Supervisor.curState = SUPERVISOR_STATE_MAINMENU;
            for (i = 0; i < ARRAY_SIZE(this->menuSprites); i++)
            {
                this->menuSprites[i].SetInvisible();
            }
            g_Supervisor.currentTime = SDL_GetTicks();
        }
        break;
    case PAUSE_MENU_STATE_RESTART_STAGE:
        if (this->numFrames >= 20)
        {
            ResultScreen::SavePracticePauseExit();
            this->curState = PAUSE_MENU_STATE_INIT;
            g_GameManager.isInPauseMenu = 0;
            g_Supervisor.curState = SUPERVISOR_STATE_RESTART_FROM_BEGINNING;
            for (i = 0; i < ARRAY_SIZE(this->menuSprites); i++)
            {
                this->menuSprites[i].SetInvisible();
            }
            g_Supervisor.currentTime = SDL_GetTicks();
        }
    }
    for (i = 0; i < ARRAY_SIZE(this->menuSprites); i++)
    {
        g_AnmManager->ExecuteScript(&this->menuSprites[i]);
    }
    if (g_Supervisor.hasLockableBackbuffer)
    {
        g_AnmManager->ExecuteScript(&this->menuBackground);
    }
    this->numFrames++;
    return 0;
}

void PauseMenu::OnDraw()
{
    u32 i;

    if (g_GameManager.isInPauseMenu)
    {
        g_AnmManager->Flush();
        g_Supervisor.viewport.x = (u32)g_GameManager.arcadeRegionTopLeftPos.x;
        g_Supervisor.viewport.y = (u32)g_GameManager.arcadeRegionTopLeftPos.y;
        g_Supervisor.viewport.width = (u32)g_GameManager.arcadeRegionSize.x;
        g_Supervisor.viewport.height = (u32)g_GameManager.arcadeRegionSize.y;
        g_Supervisor.gfxDevice->SetViewport(g_Supervisor.viewport);
        if (g_Supervisor.hasLockableBackbuffer && this->curState != PAUSE_MENU_STATE_INIT)
        {
            AnmVm local_25c = this->menuBackground;
            local_25c.zWriteDisable = 1;
            g_AnmManager->DrawNoRotation(&local_25c);
        }
        for (i = 0; i < ARRAY_SIZE_SIGNED(this->menuSprites); i++)
        {
            if (this->menuSprites[i].visible)
            {
                g_AnmManager->DrawNoRotation(this->menuSprites + i);
            }
        }
    }
}

i32 RetryMenu::OnUpdate()
{
    i32 i;

    this->UpdatePrev();

    if (g_GameManager.practice)
    {
        g_GameManager.isInRetryMenu = 0;
        g_GameManager.globals->guiScore = g_GameManager.globals->score;
        g_Supervisor.curState = SUPERVISOR_STATE_RESULTSCREEN_FROM_GAME;
        return 1;
    }
    if (g_GameManager.replay)
    {
        g_GameManager.isInRetryMenu = 0;
        g_Supervisor.curState = SUPERVISOR_STATE_REPLAY_END;
        g_GameManager.globals->guiScore = g_GameManager.globals->score;
        return 1;
    }
    if ((i32)(u32)g_GameManager.globals->numRetries >= g_GameManager.maxRetries ||
        g_GameManager.difficulty >= 4)
    {
        g_GameManager.isInRetryMenu = 0;
        g_Supervisor.curState = SUPERVISOR_STATE_RESULTSCREEN_FROM_GAME;
        g_GameManager.globals->guiScore = g_GameManager.globals->score;
        return 1;
    }
    switch (this->curState)
    {
    case RETRY_MENU_STATE_INIT:
        if (this->numFrames == 0)
        {
            g_SoundPlayer.PushCommand(AUDIO_PAUSE, 0, "Pause");
            for (i = 0; i < RETRY_MENU_SPRITES - 1; i++)
            {
                g_AnmManager->SetAnmIdxAndExecuteScript(&this->menuSprites[i],
                                                        i + ANM_SCRIPT_ASCII_RETRY_MENU);
                this->menuSprites[i].pendingInterrupt = 1;
            }
            g_AnmManager->SetAnmIdxAndExecuteScript(&this->menuSprites[RETRY_MENU_SPRITES - 1],
                                                    ANM_SCRIPT_ASCII_RETRY_MENU_LIVES);
            g_AnmManager->SetActiveSprite(&this->menuSprites[RETRY_MENU_SPRITES - 1],
                                          g_GameManager.maxRetries +
                                              ANM_SPRITE_ASCII_RETRY_MENU_LIVES -
                                              (u32)g_GameManager.globals->numRetries);
            this->menuSprites[RETRY_MENU_SPRITES - 1].pendingInterrupt = 1;
            if (g_Supervisor.hasLockableBackbuffer)
            {
                g_AnmManager->SetAnmIdxAndExecuteScript(&this->menuBackground, ANM_OFFSET_MENU_BG);
                if (g_AnmManager->CreateScreenshotTexture(
                        this->menuBackground.sprite->startPixelInclusive.x,
                        this->menuBackground.sprite->startPixelInclusive.y,
                        this->menuBackground.sprite->heightPx,
                        this->menuBackground.sprite->widthPx))
                {
                    this->curState = RETRY_MENU_STATE_INIT;
                    return 0;
                }
                g_AnmManager->TakeScreenshotIfRequested();
                this->menuBackground.pos.x = 32.0f;
                this->menuBackground.pos.y = 16.0f;
                this->menuBackground.pos.z = 0.0f;
            }
            g_Supervisor.UpdateTime();
        }
        if (this->numFrames > 8)
        {
            break;
        }
        // why +=?
        this->curState += RETRY_MENU_STATE_SELECTING_RETURN;
        this->numFrames = 0;
    case RETRY_MENU_STATE_SELECTING_CONTINUE:
        this->menuSprites[2].color.color = 0xffff8080;
        this->menuSprites[3].color.color = 0x80808080;
        this->menuSprites[2].offset = ZunVec3(-4.0f, -4.0f, 0.0f);
        this->menuSprites[3].offset = ZunVec3(0.0f, 0.0f, 0.0f);
        if (this->numFrames >= 4)
        {
            if (WAS_PRESSED_RAW(TH_BUTTON_UP) || WAS_PRESSED_RAW(TH_BUTTON_DOWN))
            {
                this->curState = RETRY_MENU_STATE_SELECTING_RETURN;
                g_SoundPlayer.PlaySoundByIdx(SOUND_SHOOTING, 0);
            }
            if (WAS_PRESSED_RAW(TH_BUTTON_SELECTMENU))
            {
                g_SoundPlayer.PlaySoundByIdx(SOUND_SELECT, 0);
                for (i = 0; i < RETRY_MENU_SPRITES; i++)
                {
                    this->menuSprites[i].pendingInterrupt = 2;
                }
                this->curState = RETRY_MENU_STATE_CONTINUE_GAME;
                this->menuBackground.pendingInterrupt = 1;
                this->numFrames = 0;
            }
        }
        break;
    case RETRY_MENU_STATE_SELECTING_RETURN:
        this->menuSprites[3].color.color = 0xffff8080;
        this->menuSprites[2].color.color = 0x80808080;
        this->menuSprites[3].offset = ZunVec3(-4.0f, -4.0f, 0.0f);
        this->menuSprites[2].offset = ZunVec3(0.0f, 0.0f, 0.0f);
        if (this->numFrames >= 30)
        {
            if (WAS_PRESSED_RAW(TH_BUTTON_UP) || WAS_PRESSED_RAW(TH_BUTTON_DOWN))
            {
                this->curState = RETRY_MENU_STATE_SELECTING_CONTINUE;
                g_SoundPlayer.PlaySoundByIdx(SOUND_SHOOTING, 0);
            }
            if (WAS_PRESSED_RAW(TH_BUTTON_SELECTMENU))
            {
                g_SoundPlayer.PlaySoundByIdx(SOUND_SELECT, 0);
                for (i = 0; i < RETRY_MENU_SPRITES; i++)
                {
                    this->menuSprites[i].pendingInterrupt = 2;
                }
                this->curState = RETRY_MENU_STATE_RETURN_TO_MENU;
                this->numFrames = 0;
            }
        }
        break;
    case RETRY_MENU_STATE_RETURN_TO_MENU:
        if (this->numFrames >= 20)
        {
            this->curState = RETRY_MENU_STATE_INIT;
            this->numFrames = 0;
            g_GameManager.isInRetryMenu = 0;
            g_Supervisor.curState = SUPERVISOR_STATE_RESULTSCREEN_FROM_GAME;
            for (i = 0; i < RETRY_MENU_SPRITES; i++)
            {
                this->menuSprites[i].SetInvisible();
            }
            g_GameManager.globals->guiScore = g_GameManager.globals->score;
            g_Supervisor.currentTime = SDL_GetTicks();
            return 0;
        }
        break;
    case RETRY_MENU_STATE_CONTINUE_GAME:
        if (this->numFrames >= 30)
        {
            this->curState = RETRY_MENU_STATE_INIT;
            this->numFrames = 0;
            g_GameManager.isInRetryMenu = 0;
            for (i = 0; i < RETRY_MENU_SPRITES; i++)
            {
                this->menuSprites[i].SetInvisible();
            }
            g_GameManager.globals->numRetries++;
            g_GameManager.globals->guiScore = (u32)g_GameManager.globals->numRetries;
            g_GameManager.globals->guiScoreDifference = 0;
            g_GameManager.globals->score = g_GameManager.globals->guiScore;
            g_GameManager.SetLivesRemaining(g_GameManager.defaultCfg->lifeCount);
            g_GameManager.RegenerateGameIntegrityCsum();
            g_GameManager.SetBombsRemainingAndComputeCsum(
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
                MultiplayerGameplay::IsMultiplayer() ? 2 :
#endif
                g_Player.shooterData->initialBombs);
            g_GameManager.globals->grazeInStage = 0;
            g_GameManager.globals->pointItemsCollectedThisStage = 0;
            g_GameManager.globals->pointItemsCollectedForExtend = 0;
            g_GameManager.globals->currentPower = 0.0f;
            g_GameManager.RegenerateGameIntegrityCsum();
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
            if (GetActivePlayerCount() > 1)
            {
                for (i = 1; i < TH07_MULTI_MAX_PLAYERS; ++i)
                {
                    if (IsPlayerSlotActive((u8)i))
                        ResetMultiplayerPlayerResources((u8)i);
                }
            }
#endif
            g_GameManager.globals->extendsFromPointItems = 0;
            g_GameManager.globals->nextNeededPointItemsForExtend = 50;
            g_GameManager.cherry = g_GameManager.globals->cherryStart;
            g_Gui.lifeDisplayUpdateFrames = 2;
            g_Gui.bombDisplayUpdateFrames = 2;
            g_Gui.grazeDisplayUpdateFrames = 2;
            g_Gui.pointDisplayUpdateFrames = 2;
            g_Gui.powerDisplayUpdateFrames = 2;
            IncrementCapped(
                &g_GameManager.plst.playDataByDifficulty[g_GameManager.difficulty].playCount,
                999999);
            IncrementCapped(&g_GameManager.plst.playDataByDifficulty[6].playCount, 999999);
            IncrementCapped(&g_GameManager.plst.playDataByDifficulty[g_GameManager.difficulty]
                                 .playCountPerShotType[g_GameManager.shotTypeAndCharacter],
                            999999);
            IncrementCapped(&g_GameManager.plst.playDataByDifficulty[6]
                                 .playCountPerShotType[g_GameManager.shotTypeAndCharacter],
                            999999);
            IncrementCapped(&g_GameManager.plst.playDataByDifficulty[g_GameManager.difficulty]
                                 .playCountPerShotType[g_GameManager.shotTypeAndCharacter],
                            999999);
            IncrementCapped(&g_GameManager.plst.playDataByDifficulty[6]
                                 .playCountPerShotType[g_GameManager.shotTypeAndCharacter],
                            999999);
            IncrementCapped(
                &g_GameManager.plst.playDataByDifficulty[g_GameManager.difficulty].continueCount,
                999999);
            IncrementCapped(&g_GameManager.plst.playDataByDifficulty[6].continueCount, 999999);
            g_SoundPlayer.PushCommand(AUDIO_UNPAUSE, 0, "UnPause");
            g_Supervisor.currentTime = SDL_GetTicks();
            g_GameWindow.ResetAccumulator();
            return 0;
        }
        break;
    }
    for (i = 0; i < RETRY_MENU_SPRITES; i++)
    {
        g_AnmManager->ExecuteScript(&this->menuSprites[i]);
    }
    if (g_Supervisor.hasLockableBackbuffer)
    {
        g_AnmManager->ExecuteScript(&this->menuBackground);
    }
    this->numFrames++;
    return 0;
}

void RetryMenu::OnDraw()
{
    i32 i;

    if (g_GameManager.isInRetryMenu)
    {
        g_AnmManager->Flush();
        g_Supervisor.viewport.x = g_GameManager.arcadeRegionTopLeftPos.x;
        g_Supervisor.viewport.y = g_GameManager.arcadeRegionTopLeftPos.y;
        g_Supervisor.viewport.width = g_GameManager.arcadeRegionSize.x;
        g_Supervisor.viewport.height = g_GameManager.arcadeRegionSize.y;
        g_Supervisor.gfxDevice->SetViewport(g_Supervisor.viewport);
        if (g_Supervisor.hasLockableBackbuffer &&
            (this->curState != RETRY_MENU_STATE_INIT || this->numFrames > 2))
        {
            g_AnmManager->DrawNoRotation(&this->menuBackground);
        }
        if (this->curState == RETRY_MENU_STATE_SELECTING_CONTINUE ||
            this->curState == RETRY_MENU_STATE_SELECTING_RETURN)
        {
            g_AnmManager->DrawNoRotation(&this->menuSprites[4]);
        }
        for (i = 0; i < RETRY_MENU_SPRITES; i++)
        {
            if (this->menuSprites[i].visible)
            {
                g_AnmManager->DrawNoRotation(&this->menuSprites[i]);
            }
        }
    }
}

void AsciiManager::DrawPopups()
{
    i32 divisor;
    bool hasNonZeroDigit;
    i32 xInc;
    i32 cherry;
    u8 *digits;
    i32 i;
    i32 j;
    f32 dx;
    f32 dy;
    i32 alpha;
    AsciiManagerPopup *popup;

    popup = this->popups;
    if (!g_Supervisor.cfg.disableFog)
    {
        g_Supervisor.DisableFog();
    }
    g_Supervisor.gfxDevice->SetDepthFunc(DEPTH_FUNC_ALWAYS);

    for (i = 0; i < ARRAY_SIZE_SIGNED(this->popups); i++, popup++)
    {
        if (!popup->isInUse)
        {
            continue;
        }

        ZunVec3 drawPos = popup->prevPos.Lerp(popup->pos, g_RenderAlpha);
        this->largeTextVm.pos.x = drawPos.x - (f32)(popup->characterCount << 2);
        this->largeTextVm.pos.y = drawPos.y;
        this->largeTextVm.color.color = popup->color;
        this->largeTextVm.prevColor = this->largeTextVm.color;

        dx = g_Player.pos.x - popup->pos.x;
        dy = g_Player.pos.y - popup->pos.y;
        alpha = (i32)(dx * dx + dy * dy);

        if (alpha > 4096)
        {
            alpha = 208;
        }
        else
        {
            if (alpha > 1024)
            {
                alpha = (alpha - 1024) * 128 / 3072 + 80;
            }
            else
            {
                alpha = 80;
            }
        }

        digits = &popup->digits[popup->characterCount - 1];

        for (j = popup->characterCount; j > 0; j--)
        {
            if (popup->timer < 52 || *digits == 10)
            {
                this->largeTextVm.sprite = &g_AnmManager->sprites[*digits];
                this->largeTextVm.color.bytes.a = alpha;
            }
            else if (popup->timer < 56)
            {
                this->largeTextVm.sprite = &g_AnmManager->sprites[*digits + 11];
                this->largeTextVm.color.bytes.a = alpha;
            }
            else
            {
                this->largeTextVm.sprite = &g_AnmManager->sprites[*digits + 21];
                this->largeTextVm.color.bytes.a = alpha;
            }
            this->largeTextVm.prevColor = this->largeTextVm.color;

            g_AnmManager->DrawNoRotation(&this->largeTextVm);
            this->largeTextVm.pos.x += 8.0f;
            digits--;
        }
    }

    if (this->cherryGauge.visible)
    {
        divisor = 100000;
        hasNonZeroDigit = false;
        cherry = g_GameManager.cherry - g_GameManager.globals->cherryStart;

        g_AnmManager->DrawNoRotation(&this->cherryGauge);

        this->cherryDigit.pos.x = this->cherryGauge.pos.x + 40.0f + 6.0f;
        this->cherryDigit.pos.y = this->cherryGauge.pos.y + 11.0f;
        this->cherryDigit.pos.z = this->cherryGauge.pos.z;
        this->cherryDigit.color.bytes.a = this->cherryGauge.color.bytes.a;
        this->cherryDigit.prevColor = this->cherryDigit.color;

        if (g_GameManager.IsCherryAtMax())
        {
            this->cherryDigit.color.bytes.r = 255;
            this->cherryDigit.color.bytes.g = 208;
            this->cherryDigit.color.bytes.b = 128;
        }
        else
        {
            if (cherry >= 50000)
            {
                this->cherryDigit.color.bytes.r = 255;
                this->cherryDigit.color.bytes.g = 255;
                this->cherryDigit.color.bytes.b = 128;
            }
            else
            {
                this->cherryDigit.color.bytes.r = 255;
                this->cherryDigit.color.bytes.g = 255;
                this->cherryDigit.color.bytes.b = 255;
            }
        }

        // ZUN bug: When Cherry exceeds 1 million, it'll result in overflowing
        // the display, causing it to no longer display correctly. Strangely,
        // ZUN actually did fix this bug for displaying CherryMax, and he
        // totally could have just done the same thing for Cherry, but he
        // didn't. Weird...
        for (i = 0; i < 6; i++, divisor /= 10)
        {
            j = cherry / divisor;
            cherry %= divisor;
            if (j != 0)
            {
                hasNonZeroDigit = true;
            }
            if (hasNonZeroDigit || divisor == 1)
            {
                g_AnmManager->SetActiveSprite(&this->cherryDigit, j + ANM_SPRITE_ASCII_DIGITS);
                this->cherryDigit.prevColor = this->cherryDigit.color;
                g_AnmManager->DrawNoRotation(&this->cherryDigit);
            }
            this->cherryDigit.pos.x += 7.0f;
        }

        hasNonZeroDigit = false;
        cherry = g_GameManager.cherryMax - g_GameManager.globals->cherryStart;

        this->cherryDigit.color.bytes.r = 240;
        this->cherryDigit.color.bytes.g = 208;
        this->cherryDigit.color.bytes.b = 224;
        this->cherryDigit.pos.x += 9.0f;

        if (cherry < 1000000)
        {
            divisor = 100000;
            i = 6;
        }
        else
        {
            divisor = 1000000;
            i = 7;
        }

        for (; i > 0; i--, divisor /= 10)
        {
            j = cherry / divisor;
            cherry %= divisor;
            if (j != 0)
            {
                hasNonZeroDigit = true;
            }
            if (hasNonZeroDigit || divisor == 1)
            {
                g_AnmManager->SetActiveSprite(&this->cherryDigit, j + ANM_SPRITE_ASCII_DIGITS);
                this->cherryDigit.prevColor = this->cherryDigit.color;
                g_AnmManager->DrawNoRotation(&this->cherryDigit);
            }
            this->cherryDigit.pos.x += 7.0f;
        }

        this->cherryDigit.scale.x = 1.0f;
        this->cherryDigit.scale.y = 1.0f;
        this->cherryDigit.prevScale = this->cherryDigit.scale;
        hasNonZeroDigit = false;
        this->cherryDigit.pos.x = this->cherryGauge.pos.x + 40.0f + 6.0f + 7.0f;
        this->cherryDigit.pos.y = this->cherryGauge.pos.y + 2.0f;

        cherry = g_GameManager.cherryPlus - g_GameManager.globals->cherryStart;

#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
        const bool borderActiveForHud =
            GetActivePlayerCount() > 1 ? IsSharedBorderActive()
                                       : g_Player.hasBorder != BORDER_NONE;
        const i32 borderThresholdForHud =
            GetActivePlayerCount() > 1 ? GetSharedBorderThreshold() : 50000;
#else
        const bool borderActiveForHud = g_Player.hasBorder != BORDER_NONE;
        const i32 borderThresholdForHud = 50000;
#endif
        if (borderActiveForHud)
        {
            this->cherryDigit.color.bytes.r = 255;
            divisor = cherry % 4000;
            if (divisor >= 2000)
            {
                divisor = 4000 - divisor;
            }
            this->cherryDigit.color.bytes.g =
                cherry * 192 / borderThresholdForHud + divisor * 64 / 2000;
            this->cherryDigit.color.bytes.b =
                cherry * 192 / borderThresholdForHud + divisor * 64 / 2000;
            this->cherryDigit.scale.x = 1.41f;
            this->cherryDigit.scale.y = 1.41f;
            this->cherryDigit.prevScale = this->cherryDigit.scale;
            xInc = 10;
            this->cherryDigit.pos.x += 2.0f;
            this->cherryDigit.pos.y -= 2.0f;
        }
        else
        {
            this->cherryDigit.color.bytes.r = 192;
            this->cherryDigit.color.bytes.g = 128;
            this->cherryDigit.color.bytes.b = 0xb0;
            xInc = 7;
        }

        for (divisor = 10000, i = 0; i < 5; i++, divisor /= 10)
        {
            j = cherry / divisor;
            cherry %= divisor;
            if (j != 0)
            {
                hasNonZeroDigit = true;
            }
            if (hasNonZeroDigit || divisor == 1)
            {
                g_AnmManager->SetActiveSprite(&this->cherryDigit, j + ANM_SPRITE_ASCII_DIGITS);
                this->cherryDigit.prevColor = this->cherryDigit.color;
                g_AnmManager->DrawNoRotation(&this->cherryDigit);
            }
            this->cherryDigit.pos.x += (f32)xInc;
        }

        this->cherryDigit.scale.x = 1.0f;
        this->cherryDigit.scale.y = 1.0f;
        this->cherryDigit.prevScale = this->cherryDigit.scale;

        if (borderActiveForHud)
        {
            this->cherryBorderActive.pos = this->cherryGauge.pos;
            this->cherryBorderActive.pos.x += 24.0f;
            this->cherryBorderActive.pos.y += 8.0f;
            this->cherryBorderActive.color.color = this->cherryGauge.color.color;
            this->cherryBorderActive.prevColor.color = this->cherryGauge.prevColor.color;
            g_AnmManager->DrawNoRotation(&this->cherryBorderActive);
        }
    }
}
