// Shared purple source extraction. Game-specific generators must not own these files.
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
const root=resolve(import.meta.dirname,'..'),upstream=process.argv[2];
if(!upstream)throw Error('Usage: node tools/generate-purple-thprac.mjs <purple-source> --check|--write');
const read=p=>readFileSync(resolve(upstream,'thprac/src/thprac',p),'utf8').replace(/^\uFEFF/,'').replaceAll('\r\n','\n');
const region=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);if(i<0||j<=i)throw Error('Purple source boundary drift: '+a);return s.slice(i,j);};
const key=read('thprac_igi_key_render.cpp'),kh=read('thprac_igi_key_render.h'),tools=read('thprac_launcher_tools.cpp'),th=read('thprac_launcher_tools.h'),hooks=read('thprac_games_hooks.cpp'),games=read('thprac_games.cpp');
const preamble='// Generated from purple shared tools (MIT). Algorithm and drawing order remain source-owned.\n';
const keyEnum=region(key,'enum THKey','const std::string THKeyNames');
const record=`struct KeyLayout {
    uint32_t shift, ctrl, c=0, d=0, x=0x2;
};
void record(KeyLayout layout, uint32_t cur_key)
{
    g_key_mask[Key_Up] = 0x10;
    g_key_mask[Key_Down] = 0x20;
    g_key_mask[Key_Left] = 0x40;
    g_key_mask[Key_Right] = 0x80;
    g_key_mask[Key_Z] = 0x1;
    g_key_mask[Key_X] = layout.x;
    g_key_mask[Key_C] = layout.c;
    g_key_mask[Key_D] = layout.d;
    g_key_mask[Key_Shift] = layout.shift;
    g_key_mask[Key_Ctrl] = layout.ctrl;
    for (int i = 0; i < END; i++)
        g_keys_down[i] = g_key_mask[i] && (cur_key & g_key_mask[i]) == g_key_mask[i];
`+region(key,'    uint32_t key_cur = 0;','void KeysHUD(').replace('    static std::deque<uint32_t> keys_per_sec; // 60 f','');
let hud=region(key,'void static KeysRect','void RecordKey(')+region(key,'void KeysHUD(','void SaveKeyRecorded()');
hud=hud.replace('    ImGuiIO& io = ImGui::GetIO();','    const auto& g_keys_down = key_monitor.g_keys_down;\n    const auto& g_key_mask = key_monitor.g_key_mask;\n    const auto g_aps_cur = key_monitor.g_aps_cur;\n    ImGuiIO& io = ImGui::GetIO();').replace('std::string aps_text = std::format("aps: {:>3}/(60frame)", g_aps_cur);','char aps_buffer[64]; std::snprintf(aps_buffer,sizeof aps_buffer,"aps: %3d/(60frame)",g_aps_cur);\n        std::string aps_text = aps_buffer;').replace(/\bKey_\w+/g,m=>'eagler::thprac::'+m);
const style=region(kh,'struct KeyRectStyle','void RecordKey');
const reactionClass=th.match(/class THGuiTestReactionTest[\s\S]*?\n};/)?.[0];
if(!reactionClass)throw Error('Purple reaction class drift');
let reaction=region(tools,'THGuiTestReactionTest::THGuiTestReactionTest()','class THGuiRollPlayer');
reaction=reaction.replaceAll('LARGE_INTEGER','PracticeCounter').replaceAll('QueryPerformanceFrequency','practice_counter_frequency').replaceAll('QueryPerformanceCounter','practice_counter_now').replaceAll('GetRndGenerator','practice_random_generator').replaceAll('DWORD','unsigned').replaceAll('std::fabsf','std::fabs').replace(/    Gui::KeyboardInputUpdate\([^\n]+\);\n/g,'').replace(/\n        \|\| \(GetAsyncKeyState\(VK_DOWN\)[^;]+;/,';').replaceAll('VK_SHIFT','16').replaceAll('GuiCenteredText(S(THPRAC_TOOLS_REACTION_TEST));','ImGui::TextUnformatted(S(THPRAC_TOOLS_REACTION_TEST));').replaceAll('std::format("{}(framecount)", S(THPRAC_TOOLS_REACTION_TEST_RESULT)).c_str()','(std::string(S(THPRAC_TOOLS_REACTION_TEST_RESULT))+"(framecount)").c_str()').replace(/S\((TH\w+)\)/g,(_,k)=>'label(practice_'+k+')');
if(/GetAsyncKeyState|\bGui::|VK_|std::format|QueryPerformance|GetRndGenerator/.test(reaction.replace(/\/\/[^\n]*/g,'')))throw Error('Unmapped reaction dependency');
let input=region(hooks,'    if (g_input_opt.enable_auto_shoot) {','    if (g_input_opt.disable_f10_11_13) {');
const scans={Z:90,X:88,C:67,D:68,ESCAPE:27,R:82,Q:81,LSHIFT:160,RSHIFT:161};
input=input.replaceAll('g_input_opt.','').replaceAll('((BYTE*)state)','state').replace(/DIK_([A-Z]+)/g,(_,k)=>{if(!(k in scans))throw Error('Unknown input scan '+k);return scans[k];}).replaceAll('IS_KEY_DOWN','is_key_down');
input=input.replace('if (enable_auto_shoot) {','if (enable_auto_shoot && shoot_key_DIK >= 0 && shoot_key_DIK < 256) {')
 .replace(/if \(is_th128\) \{\s*state\[67\] = 0x80;\s*\} else \{\s*state\[90\] = 0x80;\s*\}/,'state[auto_shoot_key] = 0x80;');
if (!input.includes('state[auto_shoot_key]')) throw Error('Unsupported auto shoot mapping');
let speed=region(games,'bool GameFPSOpt(','void DisableKeyOpt(').replace('adv_opt_ctx& ctx','eagler::thprac::PracticeSpeed& ctx').replace('bool replay)','bool replay, bool* reset_ui=nullptr, int min_fps=60)').replaceAll('GetRelWidth(0.23f)','ImGui::GetIO().DisplaySize.x*.23f').replaceAll('HelpMarker("Blah");','ImGui::TextDisabled("(?)");').replace('ChangeBGMSpeed(ctx.fps / 60.0f, -1.0f);','').replace('BGMPitchChanger();','').replace(/S\((TH\w+)\)/g,(_,k)=>'label(practice_'+k+')');
speed=speed.replace('    bool clickedApply = false;','    if (reset_ui && *reset_ui) {\n        fps = 0; fpsStatic = 60; fpsSlowStatic = fpsFastStatic = 0;\n        fpsDebugAcc = fpsMultiplier = 0; canFpsChangeFreely = false;\n        *reset_ui = false;\n    }\n    bool clickedApply = false;');
speed=speed
 .replace('            if (fps <= 60)','            if (fps < 60 && min_fps < 60)\n                canFpsChangeFreely = true;\n            else if (fps <= 60)')
 .replace('&fps, 1.0f, 60, 6000','&fps, 1.0f, min_fps, 6000')
 .replace('std::clamp(fps, 60, 6000)','std::clamp(fps, min_fps, 6000)')
 .replace('fpsMultiplier = --i;','fpsMultiplier = std::max(0, i - 1);');
const files={
 'PracticeInput.hpp':`${preamble}#pragma once\n#include <cstdint>\nnamespace eagler::thprac {\nstruct PracticeInput {\n bool enable_auto_shoot=false;int shoot_key_DIK=-1;bool last_is_auto_shoot_key_down=false,is_auto_shooting=false;std::uint8_t auto_shoot_key=90;\n bool disable_xkey=false,disable_Ckey_at_same_time=true,disable_shiftkey=false,force_shiftkey=false,disable_zkey=false;\n bool enable_fast_retry=false;int fast_retry_count_down=0;static constexpr int fast_retry_cout_down_max=15;\n static bool is_key_down(std::uint8_t b){return (b&0x80)!=0;}\n void apply(std::uint8_t* state){\n${input}\n if(fast_retry_count_down){if(fast_retry_count_down<=fast_retry_cout_down_max)state[27]=0x80;if(fast_retry_count_down<=1)state[82]=0x80;}\n }\n void begin_retry(int mode){if(mode&&enable_fast_retry)fast_retry_count_down=fast_retry_cout_down_max;}\n void gui_tick(){if(fast_retry_count_down)fast_retry_count_down--;}\n void reset(){last_is_auto_shoot_key_down=is_auto_shooting=false;fast_retry_count_down=0;}\n};\n}\n`,
 'PracticeKeyMonitor.hpp':`${preamble}#pragma once\n#include <cstdint>\n#include <deque>\n#include <vector>\n#include <string>\nnamespace eagler::thprac {\n${keyEnum}\nstruct PracticeKeyMonitor {\n std::vector<int> g_recorded_aps;\n std::vector<uint16_t> g_recorded_keys;\n bool g_keys_down[END]{};uint32_t g_key_mask[END]{};int g_aps_cur=0;bool g_record_key_aps=false;std::deque<uint32_t> keys_per_sec;\n${record}\n void clear_record(){g_recorded_aps.clear();g_recorded_keys.clear();}\n std::string csv()const{std::string out="frame,aps,up,down,left,right,Z,X,C,D,Ctrl,Shift\\n";for(size_t j=0;j<g_recorded_aps.size();j++){out+=std::to_string(j+1)+","+std::to_string(g_recorded_aps[j]);for(int i=0;i<END;i++)out+=(g_recorded_keys[j]&(1<<i))?",O":",-";out+="\\n";}return out;}\n};\n}\n`,
 'PracticeKeyHud.inc':preamble+style+hud,
 'PracticeReaction.inc':preamble+reactionClass.replaceAll('LARGE_INTEGER','PracticeCounter')+'\n'+reaction,
 'PracticeSpeed.inc':preamble+speed,
};
for(const [name,value]of Object.entries(files)){
 const path=resolve(root,'include/eagler/thprac',name);
 if(process.argv.includes('--check')){if(readFileSync(path,'utf8').replaceAll('\r\n','\n').trimEnd()!==value.trimEnd())throw Error('Stale common purple authority: '+name);}
 else if(process.argv.includes('--write'))writeFileSync(path,value);
 else throw Error('Use --check or --write');
}
console.log('Shared purple extraction verified');
