#pragma once
namespace item_data {
constexpr int idToCell[]={0,6,3,1,7,4,2,5,8};
constexpr int cellToId[]={0,3,6,2,5,7,1,4,8};
constexpr int left[]={6,6,6,6,6,6,6,6,6,7,0,7,4,6,6,6,7,7,8,0,7,4,5,6,7,7,7};
constexpr int right[]={3,3,3,3,3,3,3,3,3,1,1,1,3,3,4,4,0,0,1,2,2,2,3,4,5,2,0};
constexpr int up[]={0,0,0,0,0,0,0,0,0,0,0,1,1,0,6,7,0,0,0,0,1,2,0,0,7,8,0};
constexpr int down[]={6,3,3,3,3,3,6,6,6,4,3,3,4,4,4,4,6,7,5,2,3,4,5,5,5,6,7};
constexpr int baseCount[]={5,4,7,1,5,3,3,2,3};
constexpr int baseParameter[]={60,100,30,480,60,128,60,720,400};
constexpr int statScripts[][3]={{43,45,44},{50,53,51},{57,60,58},{64,67,65},{73,75,74},{82,85,83},{91,94,92},{98,101,99},{105,107,106}};
constexpr float offsetX=400,offsetY=528;
}
