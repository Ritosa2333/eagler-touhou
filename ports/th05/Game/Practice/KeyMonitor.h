// Ported from purple thprac thprac_igi_key_render.h, revision 17780056107a014e88d35fceb3ad86c121d94287.
#pragma once
#include <cstdint>
#include <vector>
namespace th5w { namespace practice {
void DrawKeys(unsigned short input);
void RecordKey(int, uint32_t cur_key);
bool SaveKeyRecorded();
extern bool g_record_key_aps;
int CurrentKeyAPS();
void ClearKeyRecord();
std::vector<int>& GetKeyAPS();
} }
