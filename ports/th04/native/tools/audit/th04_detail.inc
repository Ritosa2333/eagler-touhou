// Included after th04_stage.inc. Read-only observations of the pinned MAIN.
// Each record has a little-endian uint32 body, uint16 event, uint16 size.
extern uint8_t pc98_pal_analog[256*3]; // DOSBox-X pc98_dac.h: G,R,B
static const bool th04_detail_on=std::getenv("TH04_DETAIL")!=nullptr;
static FILE *th04_detail_file;
static bool th04_in_body;
static void th04_event(unsigned short event, const void* data, unsigned short size) {
    if (!th04_detail_file) th04_detail_file=std::fopen("detail.bin","wb");
    const unsigned header[]={th04_count,unsigned(event)+(unsigned(size)<<16)};
    th04_write(th04_detail_file,header,sizeof(header));
    th04_write(th04_detail_file,data,size);
}
static inline void th04_observe(unsigned ip) {
    // Fast path: avoid reading memory or registers except at observed PCs.
    switch(ip) {
        case 0xaba7: case 0xabf5: case 0xabf9: case 0xac07: case 0xac0a:
        case 0xac0e: case 0xac67: case 0xac8b: case 0x1f04:
        case 0x2f54: case 0x2838: case 0x31a2: case 0x3fd0:
        case 0x1774: case 0x12866: case 0xbf16: case 0xe2c3: break;
        default: return;
    }
    if (!th04_started || th04_stopped || unsigned(SegBase(ds))!=th04_ds) return;
    if (ip==0xaba7) th04_in_body=true;
    if (!th04_in_body) return;
    const auto *d=MemBase+th04_ds;
    // MAIN: boss_update, stage_render, bomb_update_and_render, boss_fg_render,
    // before palette_show, then the palette in effect at presentation.
    unsigned phase=0;
    switch (ip) {
        case 0xaba7: phase=1; break;
        case 0xabf5: phase=2; break;
        case 0xabf9: phase=3; break;
        case 0xac07: phase=4; break;
        case 0xac0a: phase=5; break;
        case 0xac0e: phase=6; break;
        case 0xac67: phase=7; break;
        case 0xac8b: phase=8; break;
        case 0x1f04: phase=9; break;
    }
    if (phase) {
        unsigned char snap[100]={d[0x3a4],d[0x3a5],d[0x5393],d[0x4369]};
        std::memcpy(snap+4,d+0x2a82,48);
        std::memcpy(snap+52,pc98_pal_analog,48);
        th04_event((unsigned short)phase,snap,sizeof(snap));
        if (phase==8) th04_in_body=false;
        return;
    }
    if (ip==0xe2c3) {
        th04_event(20,d+0x42f0,48); // Both 24-byte slots at thicklaser_render.
        return;
    }
    const unsigned stack=unsigned(SegBase(ss))+reg_sp;
    if (stack>0x9ffe0u) std::abort();
    const auto *s=MemBase+stack;
    if (ip==0x12866) {
        const unsigned short shape[]={reg_di,reg_cx,reg_ax,host_readw(s)};
        th04_event(21,shape,sizeof(shape)); // slot, left, top, pattern before near call
    } else if (ip==0xbf16) {
        th04_event(22,s,4); // near return, tiles_bb_put_raw cel
    } else {
        // Far Pascal: return offset, segment, arguments in reverse order.
        // super_put, super_put_1plane, super_zoom, super_wave_put, grcg_vline.
        const unsigned short op=ip==0x2f54?10:ip==0x2838?11:ip==0x31a2?12:ip==0x3fd0?13:14;
        th04_event(op,s,op==13?16:op==11?14:op==12?12:10);
    }
}
