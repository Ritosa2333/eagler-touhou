#include "Localization.hpp"
#include "RuntimeHost.hpp"
#include <cstdio>
#include <cstring>
#include <string>

namespace {
unsigned codepage_reads=0,activation_logs=0;
}
namespace th10::RuntimeHost {
bool ReadFile(const char* path,std::vector<u8>& out){
    if(std::strcmp(path,"/thcrap/th10/localization/options.json")==0){
        const std::string options="{\"fontFile\":\"test.ttf\",\"font\":\"Reference\"}";
        out.assign(options.begin(),options.end());return true;
    }
    if(std::strcmp(path,"/fonts/codepages.bin")==0){
        ++codepage_reads;out.assign(131072,0);
        out[0x8c8e*2]=0x08;out[0x8c8e*2+1]=0x67;return true;
    }
    return false;
}
void Log(const char*,...){++activation_logs;}
}
int main(){
    if(!th10::Localization::Active())return 1;
    const char input[]="\x8c\x8e";
    if(std::strcmp(th10::Localization::Utf8(input),"\xe6\x9c\x88")!=0)return 2;
    if(std::strcmp(th10::Localization::Utf8(input),"\xe6\x9c\x88")!=0)return 3;
    if(codepage_reads!=1||activation_logs!=1)return 4;
    std::puts("core localization | host codepage | UTF-8 month | cached read | one activation");
}
