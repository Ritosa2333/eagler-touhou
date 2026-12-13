// Included from DOSBox-X core_normal.cpp, only in the stand-alone audit build.
// Real-mode conventional RAM, SHA-pinned MAIN.EXE. No writes to guest memory.
#include <cstdio>
#include <cstdlib>
#include <cstring>
extern void TH04_TramMark(unsigned event, unsigned frame);
static FILE *th04_state, *th04_video;
static bool th04_enabled = std::getenv("TH04_AUDIT") != nullptr;
static unsigned th04_demo, th04_key, th04_shift, th04_pending, th04_body;
static void th04_write(FILE *f, const void *p, size_t n) {
    if (!f || std::fwrite(p,1,n,f)!=n) std::abort();
}
static void th04_hook(unsigned ip, unsigned dsbase) {
    if (!th04_enabled || dsbase < 0x21340 || dsbase > 0x90000) return;
    const auto *m = MemBase + dsbase - 0x21340;
    if (std::memcmp(m+0xaba3,"\xff\x16\x50\x2a\xf6\x06\x75\x39",8) ||
        std::memcmp(m+0xacf4,"\xe8\xcd\x69\x80\x3e\x92\x53\x00",8)) return;
    const auto *d = MemBase+dsbase;
    const unsigned res = host_readw(d+0xba86)+16u*host_readw(d+0xba88);
    if (res > 0x9ff00 || std::memcmp(MemBase+res,"HUMAConfig",11)) return;
    const auto *r = MemBase+res;
    const unsigned demo = r[62];
    if (!demo || demo>4) return;
    const unsigned frame = host_readw(d+0x538a);
    if (ip == 0xaba7) {
        th04_key=host_readw(d+0x3974);
        th04_shift=d[0x3976];
        return;
    }
    if (ip==0xac8b) {
        th04_pending=demo;
        th04_body=frame;
        return;
    }
    if (ip==0xab9e && frame!=0) return;
    if (!th04_state) th04_state=std::fopen("oracle.bin","wb");
    const unsigned header[]={demo, frame, ip, th04_key, th04_shift, dsbase};
    th04_write(th04_state,header,sizeof(header));
    th04_write(th04_state,d,65536);
    th04_write(th04_state,r,256);
    if (frame==3996) std::fflush(th04_state);
}
void TH04_Scanout(unsigned w,unsigned h,unsigned bpp,unsigned pitch,const unsigned char *src,const unsigned char *pal) {
    if (!th04_pending || !th04_enabled || w!=640 || h!=400) return;
    TH04_TramMark(0xffff,th04_body);
    if (!th04_video) {
        th04_video=std::fopen("oracle.t4fr","wb");
        const unsigned head[]={0x52463454,1,640,400,1,0};
        th04_write(th04_video,head,sizeof(head));
    }
    static unsigned char bytes[640*400*4];
    unsigned used=0;
    for (unsigned y=0;y<h;y++) for (unsigned x=0;x<w;x++) {
        const auto *p = src+y*pitch + x*(bpp/8);
        unsigned char red,green,blue;
        if (bpp==32) {red=p[2]; green=p[1]; blue=p[0];}
        else if (bpp==8) {red=pal[4**p];green=pal[4**p+1];blue=pal[4**p+2];}
        else std::abort();
        if (used && bytes[used-4]<255 && bytes[used-3]==red && bytes[used-2]==green && bytes[used-1]==blue)
            ++bytes[used-4];
        else {
            bytes[used++]=1; bytes[used++]=red; bytes[used++]=green; bytes[used++]=blue;
        }
    }
    const unsigned header[]={th04_pending,th04_body,used,0};
    th04_write(th04_video,header,sizeof(header));
    th04_write(th04_video,bytes,used);
    if (th04_body==3995) std::fflush(th04_video);
    th04_pending=0;
}
