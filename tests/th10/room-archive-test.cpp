#include "../../ports/th10-mp/desktop/RoomArchive.hpp"
#include <cassert>
#include <cstring>
#include <vector>

namespace {
using namespace th10;
using desktop::room_archive_digest;
struct Files final : browser::FileHost {
    std::vector<u8> data=std::vector<u8>(2*65536+17,42);
    u32 pos=34567;
    bool failTell=false,failRewind=false,shortRead=false,failRestore=false,resizeOnRead=false;
    u32 open(const char*,bool) override{return 7;}
    void close(u32) override{}
    u32 size(u32) override{return data.size();}
    u32 seek(u32 id,i32 offset,u32 origin) override{
        assert(id==7);
        if(origin==1)return failTell?~0u:pos;
        if(offset==0?failRewind:failRestore)return ~0u;
        return pos=offset;
    }
    u32 read(u32,u8* bytes,u32 length) override{
        assert(pos+length<=data.size());
        if(shortRead&&pos)length--;
        std::memcpy(bytes,data.data()+pos,length);
        pos+=length;
        if(resizeOnRead)data.push_back(42);
        return length;
    }
    u32 write(u32,const u8*,u32) override{assert(false);return 0;}
    u32 list(const char*,const char*,u32,char*,u32) override{return 0;}
};
}

int main(){
    Files host;
    browser::FileSystem files(host);
    assert(!room_archive_digest(files));
    files.resources.stream=files.archives.create_stream(false);
    assert(files.archives.open_stream(files.resources.stream,"sample","rb"));
    const auto initial=room_archive_digest(files);
    assert(initial&&host.pos==34567);
    files.depth=1;
    assert(!room_archive_digest(files));
    files.depth=0;
    host.data[65537]++;
    const auto changed=room_archive_digest(files);
    assert(changed&&changed!=initial&&host.pos==34567);
    host.data[65537]--;
    assert(room_archive_digest(files)==initial&&host.pos==34567);
    for(bool* flag:{&host.failTell,&host.failRewind,&host.shortRead,&host.resizeOnRead}){
        *flag=true;
        assert(!room_archive_digest(files)&&host.pos==34567);
        *flag=false;
    }
    host.failRestore=true;
    assert(!room_archive_digest(files));
    host.failRestore=false;
    host.data.clear();
    assert(!room_archive_digest(files));
}
