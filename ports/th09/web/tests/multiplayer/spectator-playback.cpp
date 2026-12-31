#include "../../cpp/multiplayer/SpectatorPlayback.hpp"
#include <cassert>
#include <cstdio>
using th09::multiplayer::SpectatorPlayback;
static void live_jitter(){
    SpectatorPlayback viewer;
    unsigned played=1800, received=played+90;
    assert(!viewer.Available(played,received));
    assert(viewer.Available(played,++received));
    ++played;
    for(unsigned n=0;n<30;++n){
        if(n==12){
            assert(viewer.Control(0,0,played,received)&&!viewer.Available(played,received));
            assert(viewer.Control(3,0,played,received));
        }
        assert(!viewer.Fast(played,received)&&viewer.Available(played,received));
        ++played;
    }
    assert(received-played==60&&!viewer.Available(played,received));
    for(unsigned n=0;n<30;++n)assert(!viewer.Available(played,++received));
    assert(viewer.Available(played,++received));
    ++played;
    received+=120;
    assert(viewer.Control(2,0,played,received)&&viewer.Fast(played,received));
    played+=viewer.Available(played,received);
    assert(played==received-90&&!viewer.Fast(played,received));
    assert(viewer.Available(played,received));
    ++played;
    assert(!viewer.Control(1,played+1,played,received));
    received+=18;
    assert(!viewer.Fast(played,received)&&viewer.Available(played,received));
    viewer.ended=true;
    assert(viewer.Available(played,received)==received-played);
}
int main(){
    live_jitter();
    SpectatorPlayback p;
    assert(p.Available(0,90)==0&&p.Available(0,91)==1);
    assert(p.Fast(0,900)==false&&!p.following);
    assert(p.Control(0,0,100,900)&&p.Available(100,900)==0);
    assert(!p.Control(1,99,100,900)&&p.paused);
    assert(!p.Control(1,811,100,900)&&p.paused);
    assert(p.Control(1,400,100,900)&&p.Fast(100,900)==true);
    assert(p.Available(399,900)==1);
    assert(p.Fast(400,900)==false&&!p.seeking);
    assert(p.Control(2,0,400,900)&&p.Fast(400,900)==true);
    assert(p.target==810);
    p.Boundary(500,1);assert(p.roundStart==500&&p.target==810&&p.seeking);
    assert(p.Fast(500,1000)==true&&p.target==810);
    assert(!p.Fast(810,1000)&&!p.seeking&&p.following);
    // Stalls and burst delivery after reaching live never re-arm fast-forward.
    assert(!p.Fast(810,1000)&&p.Available(810,1000)==100);
    assert(!p.Fast(811,1400)&&p.target==810&&p.Available(811,1400)==499);
    // An explicit second click can request another bounded catch-up.
    assert(p.Control(2,0,811,1400)&&p.target==1310&&p.Fast(811,1400));
    assert(p.Control(2,2000,811,1400)&&p.target==1910);
    assert(p.Available(811,1400)==499); // never run unreceived input
    assert(p.Fast(1310,1600)&&p.target==1910);
    assert(!p.Fast(1910,2200)&&!p.Fast(1911,2500));
    assert(p.Control(2,72000,1911,2500)&&p.target==71910);
    assert(p.Available(1911,2500)==499);
    assert(p.Control(1,950,500,1100));p.Boundary(600,2);
    assert(p.round==2&&p.target==950&&p.Fast(600,1100)==true);
    assert(p.Available(949,1100)==1&&p.Fast(950,1100)==false);
    p.Boundary(960,0);assert(p.round==0&&p.target==960&&p.Fast(960,1100)==false);
    p.ended=true;assert(p.Limit(1000)==1000&&p.Control(1,1000,600,1000));
    assert(p.Available(999,1000)==1&&p.Fast(1000,1000)==false);
    assert(!p.Control(4,999,1000,1000));
    p.ended=false;
    assert(p.Control(4,1500,1000,1100)&&p.target==1500&&!p.following);
    assert(p.Available(1000,1100)==10); // Never run not-yet-fed local history.
    assert(p.Control(4,72000,1000,1100)&&p.target==72000);
    assert(p.Available(1000,1100)==10);
    assert(!p.Control(5,0,1000,1100));
    puts("Spectator playback: forward-only, bounded target, unlimited forward fast-forward, delay, pause, boundaries, exact end PASS");
}
