#include "../../portable/Localization.hpp"
#include "Stage.h"
#include "../Game.h"
#include "../Practice/Practice.h"
#include "../../third_party/imgui/imgui.h"
#include <cstdio>

namespace th5w {
void CStage::DrawPracticeInfo(){
 const char* difficulty[]={"Easy","Normal","Hard","Lunatic","Extra"};
 const char* character[]={th5w::locale::Text(u8"\u7075\u68a6"),th5w::locale::Text(u8"\u9b54\u7406\u6c99"),th5w::locale::Text(u8"\u9b45\u9b54"),th5w::locale::Text(u8"\u5e7d\u9999")};
 char heading[80];sprintf_s(heading,"%s (%s)",difficulty[practice::Config::Bound(CGame::GVar().m_playDifficulty,0,4)],character[practice::Config::Bound(CGame::GVar().m_playChara,0,3)]);
 auto* draw=ImGui::GetForegroundDrawList();
 const float x=512-ImGui::CalcTextSize(heading).x/2;
 draw->AddRectFilled({432,411},{624,459},IM_COL32(0,0,0,245));
 draw->AddText({x,414},IM_COL32(255,255,0,255),heading);
 char counts[48];
 sprintf_s(counts,"MISS %d   BOMB %d",original::Stats().misses,original::Stats().bombs);
 draw->AddText({512-ImGui::CalcTextSize(counts).x/2,435},IM_COL32_WHITE,counts);
}
}
