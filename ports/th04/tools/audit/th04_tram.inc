// Included from the pinned DOSBox-X vga_draw.cpp. No guest or renderer writes.
// 8 little-endian uint32 fields, then 3 x 16 uint16 characters + attributes.
static const bool th04_tram_enabled = std::getenv("TH04_TRAM") != nullptr;
static unsigned th04_scan_serial;
static FILE* th04_tram_log;

// Optional graphics probe. Sample the four planes separately at page flip
// and record what the GDC actually scans. Only the audit emulator includes this.
extern uint8_t pc98_pal_analog[256*3];
static FILE* th04_graph_log;
static bool th04_graph_frames[65536];
static unsigned th04_graph_body;
static bool th04_graph_armed;
static const char* const th04_graph_list=std::getenv("TH04_GRAPH_FRAMES");

static void th04_graph_write(const void* p, size_t length) {
    if (std::fwrite(p,1,length,th04_graph_log)!=length) std::abort();
}
static void th04_graph_event(unsigned event, unsigned frame) {
    if (!th04_graph_list) return;
    if (!th04_graph_log) {
        const char* item=th04_graph_list;
        while (*item) {
            char* end=nullptr;
            const auto value=std::strtoul(item,&end,10);
            if (end==item || value>=65536 || (*end && *end!=',')) std::abort();
            th04_graph_frames[value]=true;
            item=(*end ? end+1 : end);
        }
        th04_graph_log=std::fopen("graphics.bin","wb");
        if (!th04_graph_log) std::abort();
    }
    if (event==0xaba7) {
        th04_graph_body=frame;
        th04_graph_armed=(frame<65536 && th04_graph_frames[frame]) ||
                         (frame>0 && frame<=65536 && th04_graph_frames[frame-1]);
    }
    if (!th04_graph_armed) return;
    const auto& g=pc98_gdc[GDC_SLAVE];
    const unsigned head[]={event,frame,th04_scan_serial,unsigned(vga.draw.lines_done),
        unsigned(g.scan_address),GDC_display_plane,GDC_display_plane_pending};
    th04_graph_write(head,sizeof(head));
    th04_graph_write(g.param_ram,16);
    th04_graph_write(pc98_pal_analog,48);
    if (event==0xac8b || event==0xacf7) {
        for (unsigned plane=0;plane<4;++plane)
            th04_graph_write(pc98_pgraph_current_display_page+pc98_pgram_bitplane_offset(plane),32000);
    }
}

void TH04_TramMark(unsigned event, unsigned frame) {
    th04_graph_event(event,frame);
    if (!th04_tram_enabled) return;
    if (!th04_tram_log) {
        th04_tram_log = std::fopen("tram.bin","wb");
        if (!th04_tram_log) std::abort();
    }
    const auto& master = pc98_gdc[GDC_MASTER];
    const unsigned header[] = {
        event,frame,th04_scan_serial,unsigned(vga.draw.lines_done),
        master.cursor_blink_state,master.cursor_blink_count,master.cursor_blink_rate,
        unsigned(master.scan_address)
    };
    if (std::fwrite(header,sizeof(header),1,th04_tram_log)!=1) std::abort();
    const auto* tram = reinterpret_cast<const uint16_t*>(vga.mem.linear);
    const unsigned offsets[] = {9*80+56,19*80+56,22*80+16};
    for (const unsigned off:offsets) {
        if (std::fwrite(tram+off,32,1,th04_tram_log)!=1 ||
            std::fwrite(tram+off+0x1000,32,1,th04_tram_log)!=1) std::abort();
    }
}

static inline void th04_tram_row() {
    if (!th04_tram_enabled) return;
    const unsigned y=unsigned(vga.draw.lines_done);
    if (!y) ++th04_scan_serial;
    if (th04_graph_armed) th04_graph_event(0x10000u,th04_graph_body);
    if (th04_tram_log && (y==0 || y==148 || y==304 || y==352))
        TH04_TramMark(y,0xffffffffu);
}
