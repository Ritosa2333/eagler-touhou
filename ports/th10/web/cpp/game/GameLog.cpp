#include "GameLog.hpp"
namespace th10 {
const char* GameLog::append(const char* format,const TextArgument* arguments,bool error,GameLogEnvironment& env){
    env.enter();++*env.lock_depth;
    char formatted[8192];env.format(formatted,error?512:8192,format,arguments);const u32 length=std::strlen(formatted);
    const auto used=static_cast<std::size_t>(cursor-text);
    if(length<sizeof(text)-1-used){char* output=cursor;const char* input=formatted;char value;do{value=*input++;*output++=value;}while(value);cursor+=length;*cursor=0;}
    if(error)has_error=1;env.leave();--*env.lock_depth;return format;
}
}
