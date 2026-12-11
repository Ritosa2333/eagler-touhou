// EXE 00413b30 selects the cancellation ANM; 004170a0 runs it independently
// of the projectile VM. Original sprite table entries include script ids.
#pragma once
static int bulletCancelScript(const Projectile&b){
 if(b.type<0||b.type>=43)return -1;auto&t=native_data::bulletTypes[b.type];
 switch(t.cancelKind){case 0:return b.color*2+4;case 1:{constexpr int palette[]{4,8,12,16,20,24,28,34};return b.color<8?palette[b.color]:-1;}case 2:return -1;case 3:return 16;case 4:return 6;case 6:return t.sprites[b.color*4+3];case 7:return 232;case 8:return 235;case 9:return 238;case 10:return 247;default:return -1;}
}
static void cancelBullet(Projectile&b,bool hit,int itemMode){if(!b.alive)return;b.alive=false;b.dyingMove=hit;if(!hit){b.clock.set();b.age=0;}signal(b.vm,1);
 if(!hit&&!(b.transformFlags&0x4000000)){soundRequestAt(0x47,b.x);cancellationItem(b.x,b.y,itemMode);} // 004171d4: XMM2 = pre-half-step Bullet+bc0.
 if(!(b.transformFlags&0x4000000)&&!b.suppressCancelBurst){int script=bulletCancelScript(b);if(script>=0){int n=create(9,script,320+b.x,16+b.y);if(n>=0){vms[n].layer=12;if(hit){float from[2]{0,0},to[2]{b.vx*gameTimeScale*10.f,b.vy*gameTimeScale*10.f};begin(vms[n].pos,30,6,from,to,2);}}}}
 // 004170a0 offsets the dying projectile once by velocity * DT / 2.
 // State 4 then keeps it fixed; the independent burst stays at the old point.
 if(!hit){b.x+=b.vx*gameTimeScale*.5f;b.y+=b.vy*gameTimeScale*.5f;}
 if(b.vm>=0){vms[b.vm].offsetX=320+b.x;vms[b.vm].offsetY=16+b.y;}
}

// Collision uses state3 (004131a0): half-velocity motion continues on later
// ticks, and the separate burst moves through a 30-frame mode6 interpolator.
