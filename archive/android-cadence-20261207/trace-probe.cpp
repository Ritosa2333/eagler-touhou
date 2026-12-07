#define __ANDROID__ 1
#define SDL_STATIC_LIB
#include <eagler/presentation/AndroidPresentTrace.hpp>
#include <cassert>
#include <cstdarg>
#include <fstream>
#include <iterator>
#include <map>

namespace {
bool available=true,query_fails=false,collecting=false;
EGLuint64KHR next_id=static_cast<EGLuint64KHR>(-1);
std::map<EGLuint64KHR,EGLnsecsANDROID> origins;
EGLnsecsANDROID clock_ns(){timespec t{};clock_gettime(CLOCK_MONOTONIC,&t);return EGLnsecsANDROID(t.tv_sec)*1000000000LL+t.tv_nsec;}
const char* EGLAPIENTRY query_string(EGLDisplay,EGLint){return available?"EGL_ANDROID_get_frame_timestamps":"";}
EGLBoolean EGLAPIENTRY attrib(EGLDisplay,EGLSurface,EGLint,EGLint value){collecting=value==EGL_TRUE;return EGL_TRUE;}
EGLBoolean EGLAPIENTRY supported(EGLDisplay,EGLSurface,EGLint){return EGL_TRUE;}
EGLBoolean EGLAPIENTRY next_frame(EGLDisplay,EGLSurface,EGLuint64KHR* id){*id=++next_id;origins[*id]=clock_ns();return EGL_TRUE;}
EGLBoolean EGLAPIENTRY timestamps(EGLDisplay,EGLSurface,EGLuint64KHR id,EGLint count,const EGLint*,EGLnsecsANDROID* values){if(query_fails)return EGL_FALSE;for(int i=0;i<count;++i)values[i]=origins.at(id)+2000;return EGL_TRUE;}
std::string read(const std::string& path){std::ifstream file(path);return {std::istreambuf_iterator<char>(file),{}};}
}
extern "C" SDL_EGLDisplay SDL_EGL_GetCurrentDisplay(){return reinterpret_cast<SDL_EGLDisplay>(1);}
extern "C" SDL_EGLSurface SDL_EGL_GetWindowSurface(SDL_Window*){return reinterpret_cast<SDL_EGLSurface>(1);}
extern "C" SDL_FunctionPointer SDL_EGL_GetProcAddress(const char* name){
    if(!std::strcmp(name,"eglQueryString"))return reinterpret_cast<SDL_FunctionPointer>(query_string);
    if(!std::strcmp(name,"eglSurfaceAttrib"))return reinterpret_cast<SDL_FunctionPointer>(attrib);
    if(!std::strcmp(name,"eglGetFrameTimestampSupportedANDROID"))return reinterpret_cast<SDL_FunctionPointer>(supported);
    if(!std::strcmp(name,"eglGetNextFrameIdANDROID"))return reinterpret_cast<SDL_FunctionPointer>(next_frame);
    if(!std::strcmp(name,"eglGetFrameTimestampsANDROID"))return reinterpret_cast<SDL_FunctionPointer>(timestamps);
    return nullptr;
}
extern "C" void SDL_Log(const char*,...){}
extern "C" void SDL_LogError(int,const char*,...){}
int main(int argc,char** argv){
    assert(argc==2);
    const std::string root=argv[1];
    {
        eagler::presentation::AndroidPresentTrace trace(reinterpret_cast<SDL_Window*>(1),root+"/trace-supported.csv");
        trace.before_swap();trace.after_swap(true);trace.context(1,101,true);
        trace.context(9,999,false); // An empty callback cannot relabel a prior swap.
        trace.before_swap();trace.after_swap(true);trace.context(1,102,true);
        trace.finish();trace.finish();
        assert(!collecting);
        trace.before_swap();trace.after_swap(true);trace.context(9,999,false);
    }
    auto text=read(root+"/trace-supported.csv");
    assert(text.find("present_timestamp_supported")!=std::string::npos);
    assert(text.find("1,0,1,101,1,")!=std::string::npos);
    assert(text.find("2,1,1,102,1,")!=std::string::npos);
    assert(text.find("999")==std::string::npos);
    available=false;
    {
        eagler::presentation::AndroidPresentTrace trace(reinterpret_cast<SDL_Window*>(1),root+"/trace-unsupported.csv");
        trace.before_swap();trace.after_swap(true);trace.context(1,103,true);
    }
    text=read(root+"/trace-unsupported.csv");
    assert(text.find("extension_unavailable")!=std::string::npos);
    assert(text.find(",-1,-1,-1,1,0")!=std::string::npos);
    available=true;query_fails=true;
    {
        eagler::presentation::AndroidPresentTrace trace(reinterpret_cast<SDL_Window*>(1),root+"/trace-query-error.csv");
        trace.before_swap();trace.after_swap(true);trace.context(1,104,true);
    }
    text=read(root+"/trace-query-error.csv");
    assert(text.find(",-1,-1,-1,1,-1")!=std::string::npos);
    std::puts("Trace ownership, empty callbacks, unavailable timestamps and query failures passed");
}
