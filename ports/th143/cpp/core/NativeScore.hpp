// DAT_004e46f8 stores score in ten-point units. Native 004196e0,
// 004515b0 and 004195f0 saturate the stored value, before display scaling.
#pragma once
static int nativeScoreAdd(int score,int units){return int(std::min(999999999u,uint32_t(score)+uint32_t(units)));}
// 0044b5db: LEA/ADD multiply in a 32-bit register; 0040b810 then uses
// unsigned division. Preserve that wrap rather than widening the display.
static uint32_t nativeScoreDisplay(int score){return uint32_t(score)*10u;}
static void nativeNumber(uint32_t n,char*out){char raw[32];std::snprintf(raw,sizeof(raw),"%u",n);int len=std::strlen(raw),j=0;for(int i=0;i<len;i++){out[j++]=raw[i];if((len-i-1)%3==0&&i<len-1)out[j++]=',';}out[j]=0;}
