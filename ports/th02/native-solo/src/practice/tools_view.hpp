#pragma once
#include "practice_tools_panel.hpp"
#include <string>
#include <vector>

namespace soew {
inline constexpr std::array<std::wstring_view,soew::PracticeAssist::rows> practice_tool_keys={L"F1",L"F2",L"F3",L"F4",L"F5",L"F6",L"F7",L"U",L"Tab"};
inline std::wstring practice_tool_label(int row,bool on,soew::Language lang){
    std::wstring label=on?L"[":L" ";label+=practice_tool_keys[row];label+=L": ";
    label+=soew::practice_tool_labels[row](lang);if(on)label+=L"]";
    return label;
}

template<class Draw,class Measure,class SettingValue>
void draw_practice_tools_panel(std::vector<std::uint32_t> &pixels,int stride,
    const PracticeToolsPanel &panel,const PracticeAssist &assist,Language lang,
    std::uint32_t active,std::uint32_t normal,std::wstring_view language_title,
    const std::array<const wchar_t*,4> &language_names,Draw draw,Measure measure,SettingValue setting_value){
    using P=soew::PracticeToolsPanel;using K=P::Kind;
    const auto &options=panel.options;
    const auto &reaction=panel.reaction;
    const auto tr=[&](const wchar_t *ja,const wchar_t *en,const wchar_t *hans,const wchar_t *hant){return soew::localized(lang,ja,en,hans,hant);};
    const auto rect=[&](int l,int t,int r,int bottom,std::uint32_t color){
        const auto box=panel.window.bounds({l,t,r,bottom});
        for(int y=box.top;y<box.bottom;++y)std::fill_n(pixels.begin()+y*stride+box.left,box.right-box.left,color);
    };
    const auto print=[&](std::wstring_view label,int x,int y,std::uint32_t color,soew::Language language,int width=250){
        draw(label,x+panel.window.offset.x,y+panel.window.offset.y,color,language,width);
    };
    const auto heading=[&](std::wstring_view label,int x,int y){print(label,x,y,active,lang);};
    const auto slider=[&](int i,int y,int value,int limit,bool selected){
        const auto track=panel.track(i);
        const int x=track.position(value,1,limit);
        const auto color=selected?active:normal;
        rect(track.left-2,y+8,track.right+3,y+11,0x4c4653);
        rect(track.left-2,y+8,x+1,y+11,0x797180);
        rect(x-2,y+5,x+3,y+14,color);
    };
    heading(P::title(lang),29,21);
    heading(tr(L"ゲーム速度",L"Game speed",L"游戏速度",L"遊戲速度"),340,28);
    heading(language_title,340,111);
    heading(tr(L"反応速度テスト",L"Reaction test",L"反应测试",L"反應測試"),340,227);
    for(int i=0;i<P::count;++i){
        if(!panel.available_row(i))continue;
        const auto row=panel.row(i);
        const auto [x,y,right,bottom]=row.bounds;
        const bool selected=i==panel.focus;
        if(selected)rect(x-8,y+4,x-6,y+13,active);
        std::wstring label;
        auto color=0xffffffu;
        auto row_lang=lang;
        int text_x=x;
        const auto mark=[&](bool on){if(on)color=0x66ff88;return on?L"[+] ":L"[ ] ";};
        switch(row.kind){
        case K::Tool:{
            const bool on=assist.active_row(row.index);
            label=practice_tool_label(row.index,on,lang);
            if(on)color=0x66ff88;
            break;
        }
        case K::Option:
            label=mark(options.enabled(soew::PracticeAdvanced::Option(row.index)));
            label+=soew::practice_advanced_labels[row.index](lang);break;
        case K::Retry:
            label=L"R: ";label+=soew::text::restart(lang);
            break;
        case K::Speed:{
            slider(i,y,panel.speed_draft,panel.speed_max(),selected);text_x=506;
            const auto fps=options.free_fps?unsigned(panel.speed_draft):options.preset_to_fps(unsigned(panel.speed_draft));
            constexpr std::array fractions={L".00",L".25",L".50",L".75"};
            if(!options.free_fps)label=L"x"+std::to_wstring(panel.speed_draft/4)+fractions[panel.speed_draft%4]+L" ";
            label+=std::to_wstring(fps)+L" fps";break;
        }
        case K::FreeSpeed:
            label=mark(options.free_fps);label+=tr(L"フレームレート指定",L"Custom FPS",L"自定义帧率",L"自訂幀率");break;
        case K::Apply:
            label=tr(L"適用",L"Apply",L"应用",L"套用");
            color=panel.speed_dirty()?active:normal;break;
        case K::Language:{
            const auto choice=P::choices[row.index];
            label=language_names[unsigned(choice)];
            row_lang=choice;
            if(choice==lang)color=0x66ff88;
            break;
        }
        case K::Setting:{
            const auto value=setting_value(row.index);
            const int value_width=measure(value,lang);
            print(value,right-value_width,y+1,selected?active:color,lang,value_width);
            label=row.index==0?tr(L"判定表示",L"Show Hitboxes",L"显示判定区",L"顯示判定區"):
                tr(L"連射速度",L"Autofire Rate",L"连射速度",L"連射速度");
            break;
        }
        case K::ReactionMode:
            label=reaction.release?tr(L"方向キーを離す",L"Release an arrow key",L"松开方向键",L"放開方向鍵"):
                tr(L"方向キーを押す",L"Press an arrow key",L"按下方向键",L"按下方向鍵");break;
        case K::ReactionProgress:
            label=mark(reaction.progress);label+=tr(L"待ち時間を表示",L"Show wait progress",L"显示等待进度",L"顯示等待進度");break;
        case K::Trials:
            slider(i,y,reaction.trials,20,selected);
            print(std::to_wstring(reaction.trials),568,y+1,color,lang);
            label=tr(L"試行回数",L"Trials",L"测试次数",L"測試次數");break;
        case K::ReactionStart:
            label=tr(L"テスト開始",L"Start test",L"开始测试",L"開始測試");break;
        }
        print(label,text_x,y+1,color,row_lang,right-text_x);
    }
    using R=soew::PracticeReaction;
    if(reaction.active()){
        const bool ready=reaction.state==R::Ready,hold=reaction.state==R::WaitHold;
        rect(340,258,606,310,ready?0x268044:hold?0x8c712e:0x993333);
        print(hold?tr(L"方向キーを押し続ける",L"Hold an arrow key",L"按住方向键",L"按住方向鍵"):
            ready?(reaction.release?tr(L"離す",L"Release",L"松开",L"放開"):tr(L"押す",L"Press",L"按下",L"按下")):
            tr(L"緑になるまで待つ",L"Wait for green",L"等待变绿",L"等待變綠"),352,276,0xffffff,lang);
        if(reaction.progress&&!hold){
            const auto elapsed=std::min(panel.reaction_now-reaction.start,reaction.delay);
            rect(340,314,606,318,0x4c4653);
            rect(340,314,340+int(266*elapsed/reaction.delay),318,active);
        }
    }else if(reaction.state==R::Early){
        print(tr(L"早すぎます",L"Too early",L"太早了",L"太早了"),340,323,0xff9999,lang);
    }else if(reaction.count){
        const auto milliseconds=[](std::int64_t us){
            const auto ms=us/1000;
            return std::wstring(us<0&&ms==0?L"-":L"")+std::to_wstring(ms)+L" ms";
        };
        print(std::to_wstring(reaction.count)+L"/"+std::to_wstring(reaction.trials)+L"  "+milliseconds(reaction.last),340,323,0xffffff,lang);
        if(reaction.count>=reaction.trials)
            print(tr(L"平均 ",L"Average ",L"平均 ",L"平均 ")+milliseconds(reaction.total/reaction.count),340,342,0xffffff,lang);
    }
}
}
