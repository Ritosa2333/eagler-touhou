// Source-extracted RUEEE/thprac UI (MIT). Windows hooks/input are host adapters.
    void HelpMarker(const char* desc)
    {
        ImGui::TextDisabled("(?)");
        if (ImGui::IsItemHovered()) {
            ImGui::BeginTooltip();
            ImGui::PushTextWrapPos(ImGui::GetFontSize() * 35.0f);
            ImGui::TextUnformatted(desc);
            ImGui::PopTextWrapPos();
            ImGui::EndTooltip();
        }
    }


namespace Gui {
    class GameGuiWnd {
    public:
        struct Viewport {
            DWORD X;
            DWORD Y;
            DWORD Width;
            DWORD Height;
        };
        struct StyleValue {
            ImGuiStyleVar style;
            ImVec2 value;
        };
        GameGuiWnd() noexcept
        {
            ImGuiIO& io = ImGui::GetIO();
            io.ConfigFlags |= ImGuiConfigFlags_NavEnableGamepad;

            mLocale = (locale_t)-1;
        }

        static constexpr ImGuiWindowFlags STYLE_DEFAULT = ImGuiWindowFlags_NoResize | ImGuiWindowFlags_NoCollapse | ImGuiWindowFlags_NoTitleBar | ImGuiWindowFlags_NoMove | ImGuiWindowFlags_NoBringToFrontOnFocus | 0;

        void Update();

        void Open();
        void Close();

        bool IsOpen();
        bool IsClosed();

        void SetViewport(void* ptr);
        void SetSize(float width, float height);
        void SetPos(float x, float y);
        void SetItemWidth(float item_width);
        void SetSizeRel(float width_prop, float height_prop);
        void SetPosRel(float x_prop, float y_prop);
        void SetItemWidthRel(float item_width_prop);
        void SetItemSpacing(float x, float y);
        void SetItemSpacingRel(float x_prop, float y_prop);
        void SetAutoSpacing(bool toggle);
        void AutoSize(ImVec2 size,
            const char* content_1 = nullptr, const char* content_2 = nullptr, const char* label_1 = nullptr, const char* label_2 = nullptr,
            float widiget_counts = 0.0f, ImVec2 size_max = { -1.0f, -1.0f }, ImVec2 size_min = { -1.0f, -1.0f });
        void AutoSize(float x, float y, const char* content = nullptr, const char* label = nullptr, float widigit_counts = 0.0f, float max_y = 0.0f);
        void AutoPos(float x, float y);
        void AutoItemWidth(const char* label);

        void SetStyle(ImGuiStyleVar style, float param1, float param2 = 0.0f);
        void SetWndFlag(ImGuiWindowFlags flags);
        void SetFade(float transparency, float step);
        void SetTitle(const char* title);
        void SetWndFoucs(bool toggle);

        void WndDebugOutput();

    protected:
        std::vector<StyleValue>::iterator GetStyleIt(ImGuiStyleVar style);

        virtual void OnLocaleChange() {};
        virtual void OnContentUpdate() {};
        virtual void OnPreUpdate() {};
        virtual void OnPostUpdate() {};

        int mStatus = 0;
        std::vector<StyleValue> mStyle;
        std::string mTitle;
        ImVec2 mSize;
        ImVec2 mPos;
        ImGuiWindowFlags mWndFlag = STYLE_DEFAULT;
        float mItemWidth = -100.0f;
        float mAlpha = 0.0f;
        float mAlphaMax = 0.0f;
        float mAlphaStep = 0.0f;
        bool mSizeFlag = true;
        bool mPosFlag = true;
        bool mFocus = false;
        Viewport* mViewport = nullptr;

    private:
        locale_t mLocale;
    };

    class GuiHotKey {
        // private:
    protected:
        // Moved from private to protected to give access to GuiHotKeyChord
        th_glossary_t mTextRef = A0000ERROR_C;
        const char* mText = nullptr;
        const char* mKeyText = nullptr;
        int mKey;
        bool mStatus = false;
        HookSlice mHooks;
        float mXOffset1 = 0.0f;
        float mXOffset2 = 0.0f;

    protected:
        bool OnWidgetUpdate();
    public:
        GuiHotKey(th_glossary_t text_ref, const char* key_text, int vkey, HookSlice hooks)
            : mTextRef(text_ref)
            , mKeyText(key_text)
            , mKey(vkey)
            , mHooks(hooks)
        {
            for (size_t i = 0; i < hooks.len; i++) {
                hooks.ptr[i].Setup();
            }
        }

        GuiHotKey(const char* text, const char* key_text, int vkey, HookSlice hooks)
            : mText(text)
            , mKeyText(key_text)
            , mKey(vkey)
            , mHooks(hooks)
        {
            for (size_t i = 0; i < hooks.len; i++) {
                hooks.ptr[i].Setup();
            }
        }

        GuiHotKey(th_glossary_t text_ref, const char* key_text, int vkey,
            float x_offset_1, float x_offset_2, bool use_rel_offset,
            HookSlice hooks)
            : mTextRef(text_ref)
            , mKeyText(key_text)
            , mKey(vkey)
            , mHooks(hooks)
        {
            if (use_rel_offset)
                SetTextOffsetRel(x_offset_1, x_offset_2);
            else
                SetTextOffset(x_offset_1, x_offset_2);

            for (size_t i = 0; i < hooks.len; i++) {
                hooks.ptr[i].Setup();
            }
        }

        GuiHotKey(th_glossary_t text_ref, const char* key_text, int vkey)
            : mTextRef(text_ref)
            , mKeyText(key_text)
            , mKey(vkey)
            , mHooks({})
        {
        }

        GuiHotKey(const char* text, const char* key_text, int vkey)
            : mText(text)
            , mKeyText(key_text)
            , mKey(vkey)
            , mHooks({})
        {
        }

        inline void SetText(th_glossary_t ref)
        {
            mTextRef = ref;
            mText = nullptr;
        }
        inline void SetText(const char* label)
        {
            mTextRef = A0000ERROR_C;
            mText = label;
        }
        inline void SetKey(const char* key_text, int vkey)
        {
            mKeyText = key_text;
            mKey = vkey;
        }
        inline void SetTextOffset(float x_offset_1, float x_offset_2)
        {
            mXOffset1 = x_offset_1;
            mXOffset2 = x_offset_2;
        }
        inline void SetTextOffsetRel(float x_offset_prop_1, float x_offset_prop_2)
        {
            auto disp_x = ImGui::GetIO().DisplaySize.x;
            mXOffset1 = x_offset_prop_1 * disp_x;
            mXOffset2 = x_offset_prop_2 * disp_x;
        }
        inline void Toggle(bool status)
        {
            mStatus = status;
            if (status) {
                for (size_t i = 0; i < mHooks.len; i++) {
                    mHooks.ptr[i].Enable();
                }
            } else {
                for (size_t i = 0; i < mHooks.len; i++) {
                    mHooks.ptr[i].Disable();
                }
            }
        }
        inline bool& operator*()
        {
            return mStatus;
        }
        bool operator()(bool use_widget = true);
    };


    class GuiHotKeyChord : GuiHotKey {
    public:
        // Copy over constructors and inlines
        using GuiHotKey::GuiHotKey;
        using GuiHotKey::SetKey;
        using GuiHotKey::SetText;
        using GuiHotKey::SetTextOffset;
        using GuiHotKey::SetTextOffsetRel;
        using GuiHotKey::Toggle;
        using GuiHotKey::operator*;
        bool operator()(bool use_widget = true);
    };

        void GameGuiWnd::Update()
            {
                OnPreUpdate();

                if (mLocale != LocaleGet()) {
                    mLocale = LocaleGet();
                    OnLocaleChange();
                }

                ImGuiIO& io = ImGui::GetIO();
                size_t styleCount = 0;

                if (mStatus == 1) {
                    mAlpha += mAlphaStep;
                    if (mAlpha >= mAlphaMax) {
                        mAlpha = mAlphaMax;
                        mStatus = 2;
                    }
                } else if (mStatus == 3) {
                    io.MouseDrawCursor = false;
                    mAlpha -= mAlphaStep;
                    if (mAlpha <= 0.0f) {
                        mAlpha = 0.0f;
                        mStatus = 0;
                    }
                }

                io.NavInputs[ImGuiNavInput_DpadUp] = InGameInputGet(VK_UP);
                io.NavInputs[ImGuiNavInput_DpadDown] = InGameInputGet(VK_DOWN);
                io.NavInputs[ImGuiNavInput_DpadLeft] = InGameInputGet(VK_LEFT);
                io.NavInputs[ImGuiNavInput_DpadRight] = InGameInputGet(VK_RIGHT);

                if (mStatus) {
                    for (auto& style : mStyle) {
                        ImGui::PushStyleVarAlt(style.style, style.value);
                        styleCount++;
                    }
                    if (mSizeFlag) {
                        ImGui::SetNextWindowSize(mSize, ImGuiCond_Always); // ImGuiCond_FirstUseEver
                        mSizeFlag = false;
                    }
                    if (mPosFlag) {

                        ImGui::SetNextWindowPos(mPos, ImGuiCond_Always);
                        mPosFlag = false;
                    }
                    if (mFocus)
                        ImGui::SetNextWindowFocus();

                    ImGui::SetNextWindowBgAlpha(mAlpha);
                    ImGui::Begin(mTitle.c_str(), nullptr, mWndFlag);
                    ImGui::PushItemWidth(mItemWidth);

                    if (mStatus == 2) {
                        OnContentUpdate();
                    }

                    ImGui::PopItemWidth();
                    ImGui::End();
                    for (size_t i = 0; i < styleCount; i++)
                        ImGui::PopStyleVar();
                }

                OnPostUpdate();
            }
        void GameGuiWnd::Open()
        {
            if (mStatus != 2)
                mStatus = 1;
        }
        void GameGuiWnd::Close()
        {
            if (mStatus)
                mStatus = 3;
        }

        bool GameGuiWnd::IsOpen()
        {
            return mStatus == 2;
        }
        bool GameGuiWnd::IsClosed()
        {
            return mStatus == 0;
        }

        void GameGuiWnd::SetViewport(void* ptr)
        {
            mViewport = (Viewport*)ptr;
        }
        void GameGuiWnd::SetSize(float width, float height)
        {
            mSizeFlag = true;
            mSize.x = width;
            mSize.y = height;
        }
        void GameGuiWnd::SetPos(float x, float y)
        {
            mPosFlag = true;
            mPos.x = x;
            mPos.y = y;
        }
        void GameGuiWnd::SetItemWidth(float item_width)
        {
            mItemWidth = item_width;
        }
        void GameGuiWnd::SetSizeRel(float width_prop, float height_prop)
        {
            ImGuiIO& io = ImGui::GetIO();
            mSizeFlag = true;
            if (mViewport) {
                mSize.x = width_prop * (float)mViewport->Width;
                mSize.y = height_prop * (float)mViewport->Height;
            } else {
                mSize.x = width_prop * io.DisplaySize.x;
                mSize.y = height_prop * io.DisplaySize.y;
            }
        }
        void GameGuiWnd::SetPosRel(float x_prop, float y_prop)
        {
            ImGuiIO& io = ImGui::GetIO();
            mPosFlag = true;
            if (mViewport) {
                mPos.x = x_prop * (float)mViewport->Width + (float)mViewport->X;
                mPos.y = y_prop * (float)mViewport->Height + (float)mViewport->Y;
            } else {
                mPos.x = x_prop * io.DisplaySize.x;
                mPos.y = y_prop * io.DisplaySize.y;
            }
        }
        void GameGuiWnd::SetItemWidthRel(float item_width_prop)
        {
            ImGuiIO& io = ImGui::GetIO();
            if (mViewport) {
                mItemWidth = item_width_prop * (float)mViewport->Width;
            } else {
                mItemWidth = item_width_prop * io.DisplaySize.x;
            }
        }
        void GameGuiWnd::SetItemSpacing(float x, float y)
        {
            auto itemSpacing = GetStyleIt(ImGuiStyleVar_ItemSpacing);
            itemSpacing->value = ImVec2(x, y);
        }
        void GameGuiWnd::SetItemSpacingRel(float x_prop, float y_prop)
        {
            ImGuiIO& io = ImGui::GetIO();
            auto itemSpacing = GetStyleIt(ImGuiStyleVar_ItemSpacing);
            if (mViewport) {
                itemSpacing->value = ImVec2(x_prop * (float)mViewport->Width, y_prop * (float)mViewport->Height);
            } else {
                itemSpacing->value = ImVec2(x_prop * io.DisplaySize.x, y_prop * io.DisplaySize.y);
            }
        }
        void GameGuiWnd::SetAutoSpacing(bool toggle)
        {
            if (toggle) {
                ImGuiIO& io = ImGui::GetIO();
                if (mViewport) {
                    auto framePadding = GetStyleIt(ImGuiStyleVar_FramePadding);
                    framePadding->value = ImVec2(
                        0.00625f * (float)mViewport->Width, 0.00625f * (float)mViewport->Height);
                    auto itemSpacing = GetStyleIt(ImGuiStyleVar_ItemSpacing);
                    itemSpacing->value = ImVec2(
                        0.0125f * (float)mViewport->Width, 0.00833f * (float)mViewport->Height);
                } else {
                    auto framePadding = GetStyleIt(ImGuiStyleVar_FramePadding);
                    framePadding->value = ImVec2(
                        0.00625f * io.DisplaySize.x, 0.00625f * io.DisplaySize.y);
                    auto itemSpacing = GetStyleIt(ImGuiStyleVar_ItemSpacing);
                    itemSpacing->value = ImVec2(
                        0.0125f * io.DisplaySize.x, 0.00833f * io.DisplaySize.y);
                }
            } else {
                auto framePadding = GetStyleIt(ImGuiStyleVar_FramePadding);
                mStyle.erase(framePadding);
                auto itemSpacing = GetStyleIt(ImGuiStyleVar_ItemSpacing);
                mStyle.erase(itemSpacing);
            }
        }
        void GameGuiWnd::AutoSize(ImVec2 size,
            const char* content_1, const char* content_2, const char* label_1, const char* label_2,
            float widiget_counts, ImVec2 size_max, ImVec2 size_min)
        {
            auto& io = ImGui::GetIO();
            auto& style = ImGui::GetStyle();

            ImVec2 label_size = { -1.0f, -1.0f };
            if (label_1) {
                auto label_size_1 = ImGui::CalcTextSize(label_1);
                if (label_2) {
                    auto label_size_2 = ImGui::CalcTextSize(label_2);
                    label_size = label_size_1.x > label_size_2.x ? label_size_1 : label_size_2;
                } else
                    label_size = label_size_1;
            }
            bool label_valid = label_size.x >= 0.0f && label_size.y >= 0.0f;

            ImVec2 content_size = { -1.0f, -1.0f };
            if (content_1) {
                auto content_size_1 = ImGui::CalcTextSize(content_1);
                if (content_2) {
                    auto content_size_2 = ImGui::CalcTextSize(content_2);
                    content_size = content_size_1.x > content_size_2.x ? content_size_1 : content_size_2;
                } else
                    content_size = content_size_1;
            }
            bool content_valid = content_size.x >= 0.0f && content_size.y >= 0.0f;

            if (size.x >= 1.0f) {
                mSize.x = size.x;
            } else if (size.x > 0.0f) {
                mSize.x = io.DisplaySize.x * size.x;
            } else if (size.x == 0.0f && content_valid && label_valid) {
                mSize.x = content_size.x + label_size.x + ImGui::GetFrameHeight() * 3;
            }
            if (size_max.x >= 0.0f && mSize.x > size_max.x)
                mSize.x = size_max.x;
            else if (size_min.x >= 0.0f && mSize.x < size_min.x)
                mSize.x = size_min.x;

            if (size.y > 1.0f) {
                mSize.y = size.y;
            } else if (size.y > 0.0f) {
                mSize.y = io.DisplaySize.y * size.y;
            } else if (size.y == 0.0f) {
                float font_y = 0.0f;
                if (label_valid)
                    font_y = label_size.y;
                else
                    font_y = ImGui::GetFont()->FontSize;

                mSize.y = (font_y + style.FramePadding.y * 2.0f + style.ItemSpacing.y) * widiget_counts;
            }
            if (size_max.y >= 0.0f && mSize.y > size_max.y)
                mSize.y = size_max.y;
            else if (size_min.y >= 0.0f && mSize.y < size_min.y)
                mSize.y = size_min.y;

            if (label_valid)
                mItemWidth = label_size.x * -1.0f;

            mSizeFlag = true;
        }
        void GameGuiWnd::AutoSize(float x, float y, const char* content, const char* label, float widigit_counts, float max_y)
        {
            auto& io = ImGui::GetIO();
            auto& style = ImGui::GetStyle();

            if (x >= 1.0001f) {
                mSize.x = x;
            } else if (x > 0.0f) {
                mSize.x = io.DisplaySize.x * x;
            } else if (x == 0.0f && content && label) {
                mSize.x = ImGui::CalcTextSize(content).x + ImGui::CalcTextSize(label).x + ImGui::GetFrameHeight() * 3;
            }

            if (y > 1.0001f) {
                mSize.y = y;
            } else if (y > 0.0f) {
                mSize.y = io.DisplaySize.y * y;
            } else if (y == 0.0f) {
                float font_y = 0.0f;
                if (content || label)
                    font_y = ImGui::CalcTextSize(content ? content : label).y;
                else
                    font_y = ImGui::GetFont()->FontSize;

                mSize.y = (font_y + style.FramePadding.y * 2.0f + style.ItemSpacing.y) * widigit_counts;
                if (mSize.y > max_y)
                    mSize.y = max_y;
            }

            if (label)
                mItemWidth = ImGui::CalcTextSize(label).x * -1.0f;

            mSizeFlag = true;
        }
        void GameGuiWnd::AutoPos(float x, float y)
        {
            auto& io = ImGui::GetIO();

            if (x > 1.0001f) {
                mPos.x = x;
            } else if (x >= 0.0f) {
                mPos.x = (io.DisplaySize.x - mSize.x) * x;
            }

            if (y > 1.0001f) {
                mPos.y = y;
            } else if (y >= 0.0f) {
                mPos.y = (io.DisplaySize.y - mSize.y) * y;
            }

            mPosFlag = true;
        }
        void GameGuiWnd::AutoItemWidth(const char* label)
        {
            mItemWidth = ImGui::CalcTextSize(label).x * -1.0f;
        }

        void GameGuiWnd::SetStyle(ImGuiStyleVar style, float param1, float param2)
        {
            auto s = GetStyleIt(style);
            s->value = ImVec2(param1, param2);
        }
        void GameGuiWnd::SetWndFlag(ImGuiWindowFlags flags)
        {
            mWndFlag = flags;
        }
        void GameGuiWnd::SetFade(float transparency, float step)
        {
            mAlphaMax = transparency;
            mAlphaStep = step;
        }
        void GameGuiWnd::SetTitle(const char* title)
        {
            mTitle = title;
        }
        void GameGuiWnd::SetWndFoucs(bool toggle)
        {
            mFocus = toggle;
        }

        void GameGuiWnd::WndDebugOutput()
        {
            SetWndFlag(ImGuiWindowFlags_NoCollapse | ImGuiWindowFlags_NoTitleBar);
            auto pos = ImGui::GetWindowPos();
            auto size = ImGui::GetWindowSize();
            auto& io = ImGui::GetIO();

            ImGui::Text("Size: %f (%f), %f (%f)", size.x, size.x / io.DisplaySize.x, size.y, size.y / io.DisplaySize.y);
            ImGui::Text("Pos X: %f (%f)", pos.x, pos.x / (io.DisplaySize.x - size.x));
            ImGui::Text("Pos Y: %f (%f)", pos.y, pos.y / (io.DisplaySize.y - size.y));
        }
        std::vector<GameGuiWnd::StyleValue>::iterator GameGuiWnd::GetStyleIt(ImGuiStyleVar style)
        {
            for (auto it = mStyle.begin(); it != mStyle.end(); ++it) {
                if (it->style == style) {
                    return it;
                }
            }
            mStyle.emplace_back();
            auto it = std::prev(mStyle.end());
            it->style = style;
            return it;
        }

        bool GuiHotKey::OnWidgetUpdate()
        {
            const char* text = mText ? mText : LocaleGetStr(mTextRef);
            std::string realText;
            if (mStatus) {
                realText = std::string("[") + mKeyText + ": " + text + "]";
                ImGui::PushStyleColor(ImGuiCol_Text, { 0.0f, 1.0f, 0.0f, 1.0f });
            } else {
                realText = std::string(mKeyText) + ": " + text;
            }

            auto cursor = ImGui::GetCursorPos();
            ImGui::TextUnformatted(realText.c_str());
            ImGui::SetCursorPos(cursor);

            if (mStatus)
                ImGui::PopStyleColor();

            if (ImGui::InvisibleButton(mKeyText, ImGui::CalcTextSize(realText.c_str())))
                return true;
            else
                return false;
        }
        bool GuiHotKey::operator()(bool use_widget)
        {
            bool flag = Gui::KeyboardInputUpdate(mKey) == 1;
            if (use_widget)
                flag |= OnWidgetUpdate();

            if (flag) {
                mStatus = !mStatus;
                if (mStatus) {
                    for (size_t i = 0; i < mHooks.len; i++) {
                        mHooks.ptr[i].Enable();
                    }
                } else {
                    for (size_t i = 0; i < mHooks.len; i++) {
                        mHooks.ptr[i].Disable();
                    }
                }
            }

            return flag;
        }

         // Almost the same as normal but checks for chord pressed instead of the key itself.
        bool GuiHotKeyChord::operator()(bool use_widget)
        {
            bool flag = Gui::GetChordPressed(mKey);
            if (use_widget)
                flag |= OnWidgetUpdate();

            if (flag) {
                mStatus = !mStatus;
                if (mStatus) {
                    for (size_t i = 0; i < mHooks.len; i++) {
                        mHooks.ptr[i].Enable();
                    }
                } else {
                    for (size_t i = 0; i < mHooks.len; i++) {
                        mHooks.ptr[i].Disable();
                    }
                }
            }

            return flag;
        }


}
#pragma region License Info
namespace Gui {
    void ShowLicenceInfo();
}

static constexpr const char COPYING_distorm[] = R"COPYING(:[diStorm3}:
The ultimate disassembler library.
Copyright (c) 2003-2018, Gil Dabah
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:
    * Redistributions of source code must retain the above copyright
      notice, this list of conditions and the following disclaimer.
    * Redistributions in binary form must reproduce the above copyright
      notice, this list of conditions and the following disclaimer in the
      documentation and/or other materials provided with the distribution.
    * Neither the name of the Gil Dabah nor the
      names of its contributors may be used to endorse or promote products
      derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL GIL DABAH BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.)COPYING";
static constexpr const char COPYING_FreeType[] = R"COPYING(                    The FreeType Project LICENSE
                    ----------------------------

                            2006-Jan-27

                    Copyright 1996-2002, 2006 by
          David Turner, Robert Wilhelm, and Werner Lemberg



Introduction
============

  The FreeType  Project is distributed in  several archive packages;
  some of them may contain, in addition to the FreeType font engine,
  various tools and  contributions which rely on, or  relate to, the
  FreeType Project.

  This  license applies  to all  files found  in such  packages, and
  which do not  fall under their own explicit  license.  The license
  affects  thus  the  FreeType   font  engine,  the  test  programs,
  documentation and makefiles, at the very least.

  This  license   was  inspired  by  the  BSD,   Artistic,  and  IJG
  (Independent JPEG  Group) licenses, which  all encourage inclusion
  and  use of  free  software in  commercial  and freeware  products
  alike.  As a consequence, its main points are that:

    o We don't promise that this software works. However, we will be
      interested in any kind of bug reports. (`as is' distribution)

    o You can  use this software for whatever you  want, in parts or
      full form, without having to pay us. (`royalty-free' usage)

    o You may not pretend that  you wrote this software.  If you use
      it, or  only parts of it,  in a program,  you must acknowledge
      somewhere  in  your  documentation  that  you  have  used  the
      FreeType code. (`credits')

  We  specifically  permit  and  encourage  the  inclusion  of  this
  software, with  or without modifications,  in commercial products.
  We  disclaim  all warranties  covering  The  FreeType Project  and
  assume no liability related to The FreeType Project.


  Finally,  many  people  asked  us  for  a  preferred  form  for  a
  credit/disclaimer to use in compliance with this license.  We thus
  encourage you to use the following text:

   """
    Portions of this software are copyright © <year> The FreeType
    Project (www.freetype.org).  All rights reserved.
   """

  Please replace <year> with the value from the FreeType version you
  actually use.


Legal Terms
===========

0. Definitions
--------------

  Throughout this license,  the terms `package', `FreeType Project',
  and  `FreeType  archive' refer  to  the  set  of files  originally
  distributed  by the  authors  (David Turner,  Robert Wilhelm,  and
  Werner Lemberg) as the `FreeType Project', be they named as alpha,
  beta or final release.

  `You' refers to  the licensee, or person using  the project, where
  `using' is a generic term including compiling the project's source
  code as  well as linking it  to form a  `program' or `executable'.
  This  program is  referred to  as  `a program  using the  FreeType
  engine'.

  This  license applies  to all  files distributed  in  the original
  FreeType  Project,   including  all  source   code,  binaries  and
  documentation,  unless  otherwise  stated   in  the  file  in  its
  original, unmodified form as  distributed in the original archive.
  If you are  unsure whether or not a particular  file is covered by
  this license, you must contact us to verify this.

  The FreeType  Project is copyright (C) 1996-2000  by David Turner,
  Robert Wilhelm, and Werner Lemberg.  All rights reserved except as
  specified below.

1. No Warranty
--------------

  THE FREETYPE PROJECT  IS PROVIDED `AS IS' WITHOUT  WARRANTY OF ANY
  KIND, EITHER  EXPRESS OR IMPLIED,  INCLUDING, BUT NOT  LIMITED TO,
  WARRANTIES  OF  MERCHANTABILITY   AND  FITNESS  FOR  A  PARTICULAR
  PURPOSE.  IN NO EVENT WILL ANY OF THE AUTHORS OR COPYRIGHT HOLDERS
  BE LIABLE  FOR ANY DAMAGES CAUSED  BY THE USE OR  THE INABILITY TO
  USE, OF THE FREETYPE PROJECT.

2. Redistribution
-----------------

  This  license  grants  a  worldwide, royalty-free,  perpetual  and
  irrevocable right  and license to use,  execute, perform, compile,
  display,  copy,   create  derivative  works   of,  distribute  and
  sublicense the  FreeType Project (in  both source and  object code
  forms)  and  derivative works  thereof  for  any  purpose; and  to
  authorize others  to exercise  some or all  of the  rights granted
  herein, subject to the following conditions:

    o Redistribution of  source code  must retain this  license file
      (`FTL.TXT') unaltered; any  additions, deletions or changes to
      the original  files must be clearly  indicated in accompanying
      documentation.   The  copyright   notices  of  the  unaltered,
      original  files must  be  preserved in  all  copies of  source
      files.

    o Redistribution in binary form must provide a  disclaimer  that
      states  that  the software is based in part of the work of the
      FreeType Team,  in  the  distribution  documentation.  We also
      encourage you to put an URL to the FreeType web page  in  your
      documentation, though this isn't mandatory.

  These conditions  apply to any  software derived from or  based on
  the FreeType Project,  not just the unmodified files.   If you use
  our work, you  must acknowledge us.  However, no  fee need be paid
  to us.

3. Advertising
--------------

  Neither the  FreeType authors and  contributors nor you  shall use
  the name of the  other for commercial, advertising, or promotional
  purposes without specific prior written permission.

  We suggest,  but do not require, that  you use one or  more of the
  following phrases to refer  to this software in your documentation
  or advertising  materials: `FreeType Project',  `FreeType Engine',
  `FreeType library', or `FreeType Distribution'.

  As  you have  not signed  this license,  you are  not  required to
  accept  it.   However,  as  the FreeType  Project  is  copyrighted
  material, only  this license, or  another one contracted  with the
  authors, grants you  the right to use, distribute,  and modify it.
  Therefore,  by  using,  distributing,  or modifying  the  FreeType
  Project, you indicate that you understand and accept all the terms
  of this license.

4. Contacts
-----------

  There are two mailing lists related to FreeType:

    o freetype@nongnu.org

      Discusses general use and applications of FreeType, as well as
      future and  wanted additions to the  library and distribution.
      If  you are looking  for support,  start in  this list  if you
      haven't found anything to help you in the documentation.

    o freetype-devel@nongnu.org

      Discusses bugs,  as well  as engine internals,  design issues,
      specific licenses, porting, etc.

  Our home page can be found at

    https://www.freetype.org


--- end of FTL.TXT ---
)COPYING";
static constexpr const char COPYING_imgui[] = R"COPYING(The MIT License (MIT)

Copyright (c) 2014-2019 Omar Cornut

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.)COPYING";
static constexpr const char COPYING_MetroHash[] = R"COPYING(                                 Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "[]"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright [yyyy] [name of copyright owner]

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
)COPYING";
static constexpr const char COPYING_rapidjson[] = R"COPYING(Copyright (C) 2015 THL A29 Limited, a Tencent company, and Milo Yip.  All rights reserved.

Terms of the MIT License:
--------------------------------------------------------------------

Permission is hereby granted, free of charge, to any person obtaining a copy of this software
and associated documentation files (the "Software"), to deal in the Software without restriction,
including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense,
and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial
portions of the Software.
)COPYING";
static constexpr const char COPYING_rapidcsv[] = R"COPYING(Copyright (C) 2015 THL A29 Limited, a Tencent company, and Milo Yip.  All rights reserved.

BSD 3-Clause License

Copyright (c) 2017, Kristofer Berggren
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

* Redistributions of source code must retain the above copyright notice, this
  list of conditions and the following disclaimer.

* Redistributions in binary form must reproduce the above copyright notice,
  this list of conditions and the following disclaimer in the documentation
  and/or other materials provided with the distribution.

* Neither the name of the copyright holder nor the names of its
  contributors may be used to endorse or promote products derived from
  this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.)COPYING";

static constexpr const char COPYING_minizip[] = R"COPYING(Condition of use and distribution are the same as zlib:

This software is provided 'as-is', without any express or implied
warranty.  In no event will the authors be held liable for any damages
arising from the use of this software.

Permission is granted to anyone to use this software for any purpose,
including commercial applications, and to alter it and redistribute it
freely, subject to the following restrictions:

1. The origin of this software must not be misrepresented; you must not
   claim that you wrote the original software. If you use this software
   in a product, an acknowledgement in the product documentation would be
   appreciated but is not required.
2. Altered source versions must be plainly marked as such, and must not be
   misrepresented as being the original software.
3. This notice may not be removed or altered from any source distribution.)COPYING";


static constexpr const char COPYING_smbPitchShift[] = R"COPYING( * NAME: smbPitchShift.cpp
 * VERSION: 1.2
 * HOME URL: http://blogs.zynaptiq.com/bernsee
 * KNOWN BUGS: none
 *
 * SYNOPSIS: Routine for doing pitch shifting while maintaining
 * duration using the Short Time Fourier Transform.
 *
 * DESCRIPTION: The routine takes a pitchShift factor value which is between 0.5
 * (one octave down) and 2. (one octave up). A value of exactly 1 does not change
 * the pitch. numSampsToProcess tells the routine how many samples in indata[0...
 * numSampsToProcess-1] should be pitch shifted and moved to outdata[0 ...
 * numSampsToProcess-1]. The two buffers can be identical (ie. it can process the
 * data in-place). fftFrameSize defines the FFT frame size used for the
 * processing. Typical values are 1024, 2048 and 4096. It may be any value <=
 * MAX_FRAME_LENGTH but it MUST be a power of 2. osamp is the STFT
 * oversampling factor which also determines the overlap between adjacent STFT
 * frames. It should at least be 4 for moderate scaling ratios. A value of 32 is
 * recommended for best quality. sampleRate takes the sample rate for the signal
 * in unit Hz, ie. 44100 for 44.1 kHz audio. The data passed to the routine in
 * indata[] should be in the range [-1.0, 1.0), which is also the output range
 * for the data, make sure you scale the data accordingly (for 16bit signed integers
 * you would have to divide (and multiply) by 32768).
 *
 * COPYRIGHT 1999-2015 Stephan M. Bernsee <s.bernsee [AT] zynaptiq [DOT] com>
 *
 * 						The Wide Open License (WOL)
 *
 * Permission to use, copy, modify, distribute and sell this software and its
 * documentation for any purpose is hereby granted without fee, provided that
 * the above copyright notice and this license appear in all source copies.
 * THIS SOFTWARE IS PROVIDED "AS IS" WITHOUT EXPRESS OR IMPLIED WARRANTY OF
 * ANY KIND. See http://www.dspguru.com/wol.htm for more information.)COPYING";


static constexpr const char COPYING_thprac[] = R"COPYING(MIT License
Copyright (c) All thprac contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.)COPYING";

#pragma endregion


namespace Gui {
    void ShowLicenceInfo()
    {
        if (ImGui::BeginTabBar("COPYING_TABS", ImGuiTabBarFlags_None)) {
            if (ImGui::BeginTabItem("distorm")) {
                ImGui::BeginChild("COPYING.distorm");
                ImGui::TextUnformatted(COPYING_distorm);
                ImGui::EndChild();
                ImGui::EndTabItem();
            }
            if (ImGui::BeginTabItem("Freetype")) {
                ImGui::BeginChild("COPYING.Freetype");
                ImGui::TextUnformatted(COPYING_FreeType);
                ImGui::EndChild();
                ImGui::EndTabItem();
            }
            if (ImGui::BeginTabItem("imgui")) {
                ImGui::BeginChild("COPYING.imgui");
                ImGui::TextUnformatted(COPYING_imgui);
                ImGui::EndChild();
                ImGui::EndTabItem();
            }
            if (ImGui::BeginTabItem("MetroHash")) {
                ImGui::BeginChild("COPYING.MetroHash");
                ImGui::TextUnformatted(COPYING_MetroHash);
                ImGui::EndChild();
                ImGui::EndTabItem();
            }
            if (ImGui::BeginTabItem("rapidjson")) {
                ImGui::BeginChild("COPYING.rapidjson");
                ImGui::TextUnformatted(COPYING_rapidjson);
                ImGui::EndChild();
                ImGui::EndTabItem();
            }
            if (ImGui::BeginTabItem("rapidcsv")) {
                ImGui::BeginChild("COPYING.rapidcsv");
                ImGui::TextUnformatted(COPYING_rapidcsv);
                ImGui::EndChild();
                ImGui::EndTabItem();
            }
            if (ImGui::BeginTabItem("minizip")) {
                ImGui::BeginChild("COPYING.minizip");
                ImGui::TextUnformatted(COPYING_minizip);
                ImGui::EndChild();
                ImGui::EndTabItem();
            }
            if (ImGui::BeginTabItem("smbPitchShift")) {
                ImGui::BeginChild("COPYING.smbPitchShift");
                ImGui::TextUnformatted(COPYING_smbPitchShift);
                ImGui::EndChild();
                ImGui::EndTabItem();
            }
            if (ImGui::BeginTabItem("thprac")) {
                ImGui::BeginChild("COPYING.thprac");
                ImGui::TextUnformatted(COPYING_thprac);
                ImGui::EndChild();
                ImGui::EndTabItem();
            }
            ImGui::EndTabBar();
        }
    }
}

template <th_glossary_t name, bool default_expand = true>
static bool BeginOptGroup()
{
    static bool group_status = default_expand;
    ImGui::SetNextItemOpen(group_status);
    group_status = ImGui::CollapsingHeader(Gui::LocaleGetStr(name), ImGuiTreeNodeFlags_None);
    if (group_status)
        ImGui::Indent();
    return group_status;
}
inline void EndOptGroup()
{
    ImGui::Unindent();
}

void AboutOpt(const char* thanks_text = nullptr)
{
    static bool showLicense = false;
    if (BeginOptGroup<TH_ABOUT_THPRAC>()) {
        ImGui::Text(S(TH_ABOUT_VERSION), GetVersionStr());
        ImGui::TextUnformatted(S(TH_ABOUT_AUTHOR));
        ImGui::TextUnformatted(S(TH_ABOUT_WEBSITE));

        ImGui::NewLine();
        ImGui::Text(S(TH_ABOUT_THANKS), thanks_text ? thanks_text : "You!");

        ImGui::NewLine();
        if (showLicense) {
            if (ImGui::Button(S(TH_ABOUT_HIDE_LICENCE)))
                showLicense = false;
        } else {
            if (ImGui::Button(S(TH_ABOUT_SHOW_LICENCE)))
                showLicense = true;
        }
        if (showLicense) {
            ImGui::BeginChild("COPYING", ImVec2(0.0f, GetRelHeight(0.8f)), true);

            Gui::ShowLicenceInfo();

            ImGui::EndChild();
        }

        EndOptGroup();
    }
}


    class THOverlay : public Gui::GameGuiWnd {
        THOverlay() noexcept
        {
            SetTitle("Mod Menu");
            SetFade(0.5f, 0.5f);
            SetPos(10.0f, 10.0f);
            SetSize(0.0f, 0.0f);
            SetWndFlag(
                ImGuiWindowFlags_NoTitleBar | ImGuiWindowFlags_NoResize | ImGuiWindowFlags_NoMove | ImGuiWindowFlags_AlwaysAutoResize | ImGuiWindowFlags_NoSavedSettings | ImGuiWindowFlags_NoFocusOnAppearing | ImGuiWindowFlags_NoNav | 0);
            OnLocaleChange();
        }
        public: static THOverlay& singleton(){static THOverlay value;return value;}
        void SetHostFlags(unsigned value){mMuteki.Toggle(value&1);mInfItems.Toggle(value&2);mTimeLock.Toggle(value&4);}
        void ResetHost(){mMenu.Toggle(false);mStatus=0;mAlpha=0;SetHostFlags(0);}
    protected:
        virtual void OnLocaleChange() override
        {
            float x_offset_1 = 0.0f;
            float x_offset_2 = 0.0f;
            switch (Gui::LocaleGet()) {
            case Gui::LOCALE_ZH_CN:
                x_offset_1 = 0.1f;
                x_offset_2 = 0.14f;
                break;
            case Gui::LOCALE_EN_US:
                x_offset_1 = 0.1f;
                x_offset_2 = 0.14f;
                break;
            case Gui::LOCALE_JA_JP:
                x_offset_1 = 0.1f;
                x_offset_2 = 0.14f;
                break;
            default:
                break;
            }

            mMenu.SetTextOffsetRel(x_offset_1, x_offset_2);
            mMuteki.SetTextOffsetRel(x_offset_1, x_offset_2);
            mInfItems.SetTextOffsetRel(x_offset_1, x_offset_2);
            mTimeLock.SetTextOffsetRel(x_offset_1, x_offset_2);
            mElBgm.SetTextOffsetRel(x_offset_1, x_offset_2);
        }
        virtual void OnContentUpdate() override
        {
            mMuteki();
            mInfItems();
            mTimeLock();
        }
        virtual void OnPreUpdate() override
        {
            if (mMenu(false) && !ImGui::IsAnyItemActive()) {
                if (*mMenu) {
                    Open();
                } else {
                    Close();
                }
            }
        }

        Gui::GuiHotKeyChord mMenu { "ModMenuToggle", "BACKSPACE", Gui::GetBackspaceMenuChord() };
        Gui::GuiHotKey mMuteki{TH_MUTEKI,"F1",VK_F1,HookSlice{hostHooks+0,1}};

        Gui::GuiHotKey mInfItems{TH_INFITEMS,"F2",VK_F2,HookSlice{hostHooks+1,1}};

        Gui::GuiHotKey mTimeLock{TH_TIMELOCK,"F3",VK_F3,HookSlice{hostHooks+2,1}};
    public:
        Gui::GuiHotKey mElBgm { TH_EL_BGM, "F7", VK_F7 };
    };

    class THAdvOptWnd : public Gui::GameGuiWnd {
        // Option Related Functions
    private:
        void FpsInit()
        {mOptCtx.fps_status=2;}
        void FpsSet()
        {mOptCtx.fps_dbl=1.0/double(mOptCtx.fps);}
        void GameplayInit()
        {
        }
        void GameplaySet()
        {
        }

    public:
        THAdvOptWnd() noexcept
        {
            SetWndFlag(ImGuiWindowFlags_NoResize | ImGuiWindowFlags_NoCollapse | ImGuiWindowFlags_NoTitleBar | ImGuiWindowFlags_NoMove);
            SetFade(0.8f, 0.8f);
            SetStyle(ImGuiStyleVar_WindowRounding, 0.0f);
            SetStyle(ImGuiStyleVar_WindowBorderSize, 0.0f);
            OnLocaleChange();

            FpsInit();
            GameplayInit();
        }

    protected:
        virtual void OnLocaleChange() override
        {
            SetTitle(S(TH_SPELL_PRAC));
            switch (Gui::LocaleGet()) {
            case Gui::LOCALE_ZH_CN:
                SetSizeRel(1.0f, 1.0f);
                SetPosRel(0.0f, 0.0f);
                SetItemWidthRel(-0.075f);
                SetAutoSpacing(true);
                break;
            case Gui::LOCALE_EN_US:
                SetSizeRel(1.0f, 1.0f);
                SetPosRel(0.0f, 0.0f);
                SetItemWidthRel(-0.075f);
                SetAutoSpacing(true);
                break;
            case Gui::LOCALE_JA_JP:
                SetSizeRel(1.0f, 1.0f);
                SetPosRel(0.0f, 0.0f);
                SetItemWidthRel(-0.075f);
                SetAutoSpacing(true);
                break;
            default:
                break;
            }
        }
        virtual void OnContentUpdate() override
        {
            ImGui::TextUnformatted(S(TH_ADV_OPT));
            ImGui::Separator();
            ImGui::BeginChild("Adv. Options", ImVec2(0.0f, 0.0f));

            if (BeginOptGroup<TH_GAME_SPEED>()) {
                if (GameFPSOpt(mOptCtx))
                    FpsSet();
                EndOptGroup();
            }

            AboutOpt();
            ImGui::EndChild();
            ImGui::SetWindowFocus();
        }

        Speed& mOptCtx = speed;
    };
    static THAdvOptWnd* advOptWnd = nullptr;
    bool UpdateAdvOptWindow()
    {

        if (!advOptWnd)
            advOptWnd = new THAdvOptWnd();
        if (Gui::GetChordPressed(Gui::GetAdvancedMenuChord())) {
            if (advOptWnd->IsOpen())
                advOptWnd->Close();
            else
                advOptWnd->Open();
        }
        advOptWnd->Update();

        return advOptWnd->IsOpen();
    }
