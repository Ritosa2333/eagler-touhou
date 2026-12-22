// Opt-in, single-stage retail MAIN.EXE run. The normal DEMO hook stays read-only.
// Only change the resident start selection, start power and polled controls.
static const bool th04_single=std::getenv("TH04_STAGE")!=nullptr;
struct TH04Plan {
    unsigned stage, rank, player, shot, lives, bombs, power, turbo, seed, count, video;
    unsigned short keys[65535];
};
static TH04Plan plan;
static unsigned th04_ds, th04_count, th04_polls, th04_quit;
static bool th04_started, th04_stopped;

// Optional route discovery. These controls are frozen to a plain keyboard
// script and replayed with the guide disabled for the independent check.
static const bool th04_guide=std::getenv("TH04_GUIDE")!=nullptr;
static unsigned short th04_controls(const unsigned char *d, unsigned seed_key) {
    const auto word=[d](unsigned off) { return int(short(host_readw(d+off))); };
    const int x=word(0x464e), y=word(0x4650);
    const bool boss=host_readd(d+0xbcd0)!=0 && host_readd(d+0xbcd0)==host_readd(d+0xbcd8);
    const bool mid=!boss && d[0x46b2];
    int goal_x=192*16,goal_y=300*16;
    if (boss || mid) {
        const unsigned actor=boss?0x53ca:0x53b4;
        goal_x=word(actor);
        goal_y=word(actor+2)+16*106;
        if (goal_y<160*16) goal_y=160*16;
        if (goal_y>315*16) goal_y=315*16;
    } else if (seed_key) {
        // Keep movement from the source replay for the opening section.
        return (seed_key&79u)|32u|((d[0x4669]||d[0x466a]>32)?16u:0u);
    }
    // Evaluate the 9 available directions over a short horizon. This
    // never touches the game's actor, collision, score, timer or RNG data.
    static const int dx[]={0,-64,64,0,0,-45,-45,45,45};
    static const int dy[]={0,0,0,-64,64,-45,45,-45,45};
    static const unsigned keys[]={0,4,8,1,2,5,6,9,10};
    int best=0x7fffffff;
    unsigned chosen=0;
    for (int j=0;j<9;j++) {
        const int tx=x+dx[j],ty=y+dy[j];
        if (tx<10*16 || tx>374*16 || ty<10*16 || ty>354*16) continue;
        const int ax=std::abs(tx-goal_x),ay=std::abs(ty-goal_y);
        int cost=ax*2+ay;
        if (d[0x4662]<12) {
            for (unsigned b=0x5a22;b<0x5a22+440*26;b+=26) {
                if (d[b]!=1) continue;
                const int bx=word(b+2)-x,by=word(b+4)-y;
                if (std::abs(bx)>1600 || std::abs(by)>1600) continue;
                const int vx=word(b+10)-dx[j],vy=word(b+12)-dy[j];
                for (int t=1;t<=8;t++) {
                    const int u=std::abs(bx+t*vx),v=std::abs(by+t*vy);
                    if (u<240 && v<240) {
                        const int dist=u*u+v*v;
                        if (dist<240*240) cost+=(240*240-dist)/(t*2);
                    }
                }
            }
        }
        if (cost<best) { best=cost; chosen=keys[j]; }
    }
    return 32u|chosen|((d[0x4669]||d[0x466a]>32)?16u:0u);
}

static void th04_end() {
    if (th04_guide) {
        FILE *keys=std::fopen("guided.bin","wb");
        th04_write(keys,plan.keys,plan.count*2u);
        std::fclose(keys);
    }
    if (th04_video) std::fflush(th04_video);
    if (th04_state) std::fflush(th04_state);
    FILE *out=std::fopen("complete.bin","wb");
    const unsigned status[]={th04_count,th04_quit};
    th04_write(out,status,sizeof(status));
    std::fclose(out);
    std::_Exit(0);
}
static void th04_after_scanout() {
    if (th04_stopped) th04_end();
}
static void th04_stage_hook(unsigned ip, unsigned ds) {
    if (ds<0x21340 || ds>0x90000 || (th04_ds && ds!=th04_ds) || th04_stopped) return;
    auto *d=MemBase+ds;
    if (!th04_ds) {
        if (ip!=0xab25 || std::memcmp(d-0x21340+0xab25,"\xc4\x1e\x86\xba\x66\x26\x8b\x47\x14",9) ||
            std::memcmp(d-0x21340+0xaba3,"\xff\x16\x50\x2a\xf6\x06\x75\x39",8)) return;
    }
    const unsigned res=host_readw(d+0xba86)+16u*host_readw(d+0xba88);
    if (res>0x9ff00 || std::memcmp(MemBase+res,"HUMAConfig",11)) return;
    auto *r=MemBase+res;
    if (!th04_ds) {
        auto *f=std::fopen("stage.bin","rb");
        if (!f || std::fread(&plan,44,1,f)!=1 || !plan.count || plan.count>65535 ||
            std::fread(plan.keys,2,plan.count,f)!=plan.count) std::abort();
        std::fclose(f);
        th04_ds=ds;
        // sub_AED0 enters sub_AD03 for stage 0 or Extra only.
        r[17]=(plan.stage==6 ? 6 : 0); r[19]='0'+r[17];
        r[18]='0'+plan.player; r[25]=plan.shot; r[15]=plan.rank;
        r[12]=r[58]=plan.lives; r[14]=r[59]=plan.bombs;
        r[26]=r[60]=r[62]=0; r[73]=plan.turbo;
        host_writed(r+20,plan.seed);
        return;
    }
    if (ip==0xaf4a && !th04_started) {
        // Same stage selection boundary as demo_load, with fp_23D90 left null.
        r[17]=d[0x5394]=plan.stage; r[19]='0'+plan.stage;
        d[0x4664]=plan.power;
        th04_started=true;
        return;
    }
    if (!th04_started) return;
    if (ip==0xaba7 || ip==0xac8b || ip==0xacf7)
        TH04_TramMark(ip,th04_count);
    if (ip==0xe7fd) {
        // GameExecl directly replaces MAIN for endings. This partial body
        // never flips or reaches ACF7. Record its boundary separately.
        if (th04_pending || !th04_state) std::abort();
        FILE* end=std::fopen("terminal.bin","wb");
        const unsigned header[]={plan.stage+1,th04_count,ip,th04_key,th04_shift,ds};
        th04_write(end,header,sizeof(header));
        th04_write(end,d,65536);
        th04_write(end,r,256);
        std::fclose(end);
        th04_quit=0x100u+r[48];
        th04_end();
    }
    if (ip==0x138a4) {
        // input_sense RETF. Pulse SHOT in blocking dialog/key-wait loops.
        // The two normal reset/sense polls stay neutral until the input boundary.
        // input_wait_for_change samples every second poll. A one-poll
        // impulse can miss that phase forever. Hold each state for 3 polls.
        ++th04_polls;
        host_writew(d+0x3974,((th04_polls/3)&1)?32:0);
        if (th04_polls==2048) {
            std::fprintf(stderr,"Long input wait: body=%u\n",th04_count);
            std::fflush(stderr);
        }
        d[0x3976]=0;
        return;
    }
    const unsigned frame=host_readw(d+0x538a);
    // std_update can block in input_wait_for_change and replace key_det.
    // Resume the same scripted controls on its return, before player_update.
    if (ip==0xaba7 || ip==0xabbe) {
        if (frame!=th04_count || frame>=plan.count) std::abort();
        if (th04_guide && ip==0xaba7) plan.keys[frame]=th04_controls(d,plan.keys[frame]);
        const unsigned key=plan.keys[frame];
        th04_key=key&~0xc0u;
        th04_shift=(key>>6)&1;
        host_writew(d+0x3974,th04_key);
        d[0x3976]=th04_shift;
        th04_polls=0;
        return;
    }
    if (ip==0xac8b) {
        if (plan.video) {
            if (th04_pending) std::abort();
            th04_pending=plan.stage+1;
            th04_body=frame;
        }
        return;
    }
    if (ip==0xab9e && th04_state) return;
    if (ip!=0xab9e && ip!=0xacf7) return;
    if (!th04_state) th04_state=std::fopen("oracle.bin","wb");
    if (ip==0xacf7) ++th04_count;
    if (frame!=th04_count) std::abort();
    const unsigned header[]={plan.stage+1,frame,ip,th04_key,th04_shift,ds};
    th04_write(th04_state,header,sizeof(header));
    th04_write(th04_state,d,65536);
    th04_write(th04_state,r,256);
    th04_quit=d[0x5392];
    if (th04_count==plan.count || th04_quit) {
        th04_stopped=true;
        if (!th04_pending) th04_end();
    }
}
