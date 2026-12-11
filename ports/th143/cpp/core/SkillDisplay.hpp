// 00457b10 / 0045acf0 / 0045bfc0 use ascii type 2; 0040bbb0 maps
// its digits to 196..205, decimal point 211, and the jizo symbol 261.
#pragma once
static void skillSmallText(const char*text,float x,float y,u32 color){for(const unsigned char*p=(const unsigned char*)text;*p;p++){
 int glyph=*p=='.'?211:*p=='&'?261:int(*p)+((*p>='a'&&*p<='z')?116:148);
 if(*p!=' ')for(auto&s:banks[3].sprites)if(s.id==glyph){commands.push_back({float(3000+s.entry),s.x,s.y,s.w,s.h,x,y,s.w,s.h,0,1,float((color>>16)&255)/255,float((color>>8)&255)/255,float(color&255)/255,0,25});break;}
 x+=*p=='.'?4:7;
}}
static void skillSecondaryOverlay(){if(!skillSecondaryMode)return;char text[32];float x=320+status.px,y=16+status.py-40;int timer=skillSecondaryClock.current;u32 bright=0xffffffff,dark=0xff808080;bool on=false;
 if(skillSecondaryEnabled(0)){std::snprintf(text,sizeof(text),"%.2f",float(60-skillSecondaryElapsedClock.current)/60);x-=14;on=timer%6<3;if(timer-30>=60){bright=0xffff8080;dark=0xffa00000;}}
 else if(skillSecondaryEnabled(6)&&timer<40){std::snprintf(text,sizeof(text),"&   %d",skillSecondaryUses);x-=20;on=timer%8<4;if(!skillSecondaryUses){bright=0xffff8080;dark=0xffa00000;}}
 else return;skillSmallText(text,x,y,on?bright:dark);
}
static void skillOverlay(){skillCameraOverlay();skillSecondaryOverlay();if(!skillMode)return;char text[32];int id=state.primaryId;float x=320+status.px,y=16+status.py-40;u32 bright=0xffffffff,dark=0xff808080;bool on=false;
 if(id==0){std::snprintf(text,sizeof(text),"%.2f",float(std::max(0,runPrimaryParameter-skillElapsed))/60);x-=14;on=skillTimer%6<3;}
 else if(id==3){std::snprintf(text,sizeof(text),"%.2f",float(std::max(0,runPrimaryParameter-skillTimer))/60);x-=20;on=skillTimer%8<4;if(!ui.uses){bright=0xffff8080;dark=0xffa00000;}}
 else if(id==6&&skillTimer<40){std::snprintf(text,sizeof(text),"&   %d",ui.uses);x-=20;on=skillTimer%8<4;if(!ui.uses){bright=0xffff8080;dark=0xffa00000;}}
 // 0045c980: doll-local position (-20,-40), font2, remaining seconds,
 // eight-tick pulse; lower-case letters use ascii sprite offset 0x74.
 else if(id==7){std::snprintf(text,sizeof(text),"%.2fs",float(runPrimaryParameter-skillTimer)/60.f);x=320+skillX-20;y=16+skillY-40;on=skillTimer%8<4;if(!ui.uses){bright=0xffff8080;dark=0xffa00000;}}
 else return;skillSmallText(text,x,y,on?bright:dark);
}
