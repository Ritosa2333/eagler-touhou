// Original MSG interpreter0042ed10/0042f3d0, Front callback0042e4b0 (12),
// tutorial callback004686d0 (11). Uses original DAT scripts and PNG pages.
#pragma once
namespace story {
struct Instruction{int time,op,a,b,key,bytes,ruby;};
struct Sub{int first,count;};
static std::vector<Instruction> code;static std::vector<Sub> subs;
static int dataDay=-1,day=-1,skipFlag=1,pending=-1,sub=-1,ip=0,end=0,event=0;
static bool enabled=false,active=false,ended=false,skipAllowed=false,skipArmed=false,firstTutorial=false,completionPending=false;
static int player=-1,enemies[4]{-1,-1,-1,-1},text[4]{-1,-1,-1,-1},bubble=-1,bubbleVariant=0,speaker=0,line=0,group=0,style=0,holdShot=0,holdCtrl=0;
static float posX=384,posY=640,maxWidth=320;static GameClock clock,wait;
struct Tutorial{int id=-1,state=0,phase=0,page=0,root=-1;GameClock timer;};
static Tutorial tutorial;
static constexpr int starts[9]{1,4,5,9,11,12,13,14,15},counts[9]{3,1,4,2,1,1,1,1,2};
static bool valid(int n){return n>=0&&n<used&&vms[n].alive;}
static bool descendant(int n,int root){for(int guard=0;n>=0&&guard<used;guard++){if(n==root)return true;n=vms[n].parent;}return false;}
static void kill(int root){if(root<0)return;for(int k=0;k<used;k++)if(vms[k].alive&&descendant(k,root)){vms[k].alive=false;unregisterVM(k);}}
static void destroy(){for(int n:text)kill(n);kill(player);for(int n:enemies)kill(n);kill(bubble);player=bubble=-1;std::fill(std::begin(enemies),std::end(enemies),-1);std::fill(std::begin(text),std::end(text),-1);active=ended=false;sub=-1;}
static void reset(){destroy();kill(tutorial.root);tutorial=Tutorial{};pending=-1;event=0;enabled=false;completionPending=false;holdShot=holdCtrl=0;}
static bool load(const unsigned char*p,int size){
 if(!p||size==0){code.clear();subs.clear();dataDay=-1;return size==0;}if(size<20||size%4)return false;
 auto word=[&](int k){return int32_t(rd(p+k*4));};int n=word(3),count=word(4);if(word(0)!=0x524f5453||word(1)!=1||n<1||n>128||count<1||count>20000||size!=4*(5+n*2+count*7))return false;
 std::vector<Sub>s;std::vector<Instruction>c;for(int k=0;k<n;k++){int first=word(5+k*2),length=word(6+k*2);if(first<0||length<1||first>count-length)return false;s.push_back({first,length});}
 for(int k=0;k<count;k++){int b=5+n*2+k*7;Instruction i{word(b),word(b+1),word(b+2),word(b+3),word(b+4),word(b+5),word(b+6)};switch(i.op){case 0:case 1:case 2:case 4:case 5:case 6:case 7:case 8:case 10:case 11:case 13:case 14:case 17:case 28:case 29:case 33:break;default:return false;}c.push_back(i);}
 for(auto range:s)if(c[range.first+range.count-1].op!=0)return false;code.swap(c);subs.swap(s);dataDay=word(2);return true;
}
static void configure(bool on,int d,int nativeSkipFlag=0,bool tutorialEntry=false){reset();day=d;enabled=on&&dataDay==day&&!subs.empty();skipFlag=nativeSkipFlag&1;firstTutorial=tutorialEntry;}
static int variableSeen(){return skipFlag;}
static bool busy(){return active;}
static bool blocked(){return active||tutorial.id>=0;}
static int takeEvent(){int result=event;event=0;return result;}
static void request(int id){if(enabled)pending=id;}
static void requestCompletion(int id){request(id);completionPending=enabled;}
static void remap(const VMIndexMap&map){auto r=[&](int&n){if(n>=0)n=map[n];};r(player);r(bubble);for(int&n:enemies)r(n);for(int&n:text)r(n);r(tutorial.root);}
static int bubbleChild(){int target=159+bubbleVariant;for(int n=0;n<used;n++)if(valid(n)&&vms[n].bank==8&&vms[n].script==target&&descendant(n,bubble))return n;return -1;}
static void followText(int target,bool callback){int n=bubbleChild();if(!valid(n)||!valid(target))return;float x=0,y=0;for(int p=n,guard=0;p>=0&&guard<used;p=vms[p].parent,guard++){x+=vms[p].x+vms[p].offsetX+vms[p].motionX;y+=vms[p].y+vms[p].offsetY+vms[p].motionY;}
 if(!speaker)x-=36;else if(vms[n].sx>=1)x+=26;else x+=(vms[n].sx+(callback?0.f:.125f))*32-6;vms[target].offsetX=x;vms[target].offsetY=y;}
// Hook at the end of 00474710, after interpolation and before timer increment.
static void vmTick(int n){if(!active)return;for(int t:text)if(n==t){followText(n,true);break;}}
static void start(int id){destroy();if(id<0||id>=int(subs.size()))return;sub=id;ip=subs[id].first;end=ip+subs[id].count;active=true;clock.set();wait.set();speaker=line=group=style=0;posX=384;posY=640;maxWidth=320;skipAllowed=skipArmed=false;holdShot=holdCtrl=0;
 for(int k=0;k<4;k++){text[k]=spawn(5,k/2,-1,false,2);if(valid(text[k]))vms[text[k]].textKey=129999;if(k&1)signal(text[k],7);}}
static void newBubble(int variant,float width){kill(bubble);bubbleVariant=variant;bubble=spawn(8,207+variant,-1,false,2,posX,posY);for(int n=0;n<used;n++)if(valid(n)&&descendant(n,bubble)&&(vms[n].script==159+variant||vms[n].script==191+variant))vms[n].vars[0]=width+16;}
static void changeSpeaker(int value){speaker=value;signalNow(player,value?3:2);for(int n=0;n<4;n++)signalNow(enemies[n],value&&n==0?2:3);for(int n:text)if(valid(n))vms[n].motionY=0;line=group=0;}
static void textLine(const Instruction&i){
 if(!line&&!group){maxWidth=0;for(int n:text)if(valid(n)){vms[n].textKey=129999;signal(n,3);}group=1;}
 int n=text[(i.ruby?2:0)+line];if(valid(n)){vms[n].textKey=i.key;vms[n].offsetX=posX;vms[n].offsetY=posY;}
 if(i.ruby){if(line)signal(n,2);else signalNow(n,2);return;}
 maxWidth=std::max(maxWidth,float(((i.bytes*8)&~15)-28)*2.f);newBubble(speaker+style*2+(line?8:0),maxWidth);
 if(speaker)for(int t:text)if(valid(t)){vms[t].offsetX=posX;vms[t].offsetY=posY;}signalNow(n,2);if(line){line=group=0;}else line=1;
}
static void beginTutorial(int id){if(id<0||id>=9)return;tutorial=Tutorial{};tutorial.id=id;}
static void tutorialTick(unsigned pressed){if(tutorial.id<0)return;auto&t=tutorial;
 if(t.state==0)t.state=1;
 else if(t.state==2){int id=t.id;t.id=-1;if(id==2){event=firstTutorial?1:4;completionPending=false;destroy();}return;}
 else switch(t.phase){
  case 0:t.page=starts[t.id];soundRequest(7);t.phase=2;t.timer.set();if(t.id==8)event=3;break;
  // All original tutorial PNGs are awaited with scene resources. The async
  // native worker's ready flag is consumed on the next owner callback.
  case 2:t.phase=3;break;
  case 3:t.root=spawn(4,9,-1,false,2,128,0);if(valid(t.root))vms[t.root].textKey=72000+t.page;t.phase=4;t.timer.set();break;
  case 4:if(t.timer.current>19&&(pressed&4)){soundRequest(7);++t.page;signalNow(t.root,9);t.phase=5;t.timer.set();}break;
  case 5:{int delay=t.id==2&&firstTutorial?38:20;if(t.id==2&&firstTutorial&&t.page-starts[t.id]>=counts[t.id]&&t.timer.current==1)screen_transition::beginClose();
   if(t.timer.current>=delay){t.timer.set();if(t.page-starts[t.id]<counts[t.id])t.phase=2;else t.state=2;}break;}
 }t.timer.step(1.f);
}
// pressed/held use the web input mask: confirm4, Ctrl2048. ESC belongs to
// the stage pause owner, never to the original MSG wait instruction.
static void tick(unsigned pressed,unsigned held,bool playerDead=false){
 tutorialTick(pressed);
 if(pending>=0&&!playerDead){int id=pending;pending=-1;start(id);}else if(pending< -1){pending=-1;event=2;}
 if(!active)return;if(ended){if(tutorial.id<0){destroy();if(completionPending){completionPending=false;event=2;}}return;}
 holdShot=(held&4)?holdShot+1:0;holdCtrl=(held&2048)?holdCtrl+1:0;if(pressed&(4|2048))skipArmed=true;
 bool skip=skipAllowed&&skipArmed&&(holdShot>19||holdCtrl>19);if(skip&&ip<end)clock.set(float(code[ip].time));
 bool waiting=false;for(int budget=0;ip<end&&code[ip].time<=clock.current&&budget<10000;budget++){
  const Instruction&i=code[ip];bool advanceIp=true;
  switch(i.op){
   case 0:ended=true;if(tutorial.id<0){destroy();if(completionPending){completionPending=false;event=2;}}return;
   case 1:player=spawn(13,37,-1,false,2);break;
   case 2:{static constexpr int portrait[10]{8,0,13,0,12,23,0,14,0,0};if(i.a>=0&&i.a<4)enemies[i.a]=spawn(12,portrait[day],-1,false,2);break;}
   case 4:signal(player,1);player=-1;break;
   case 5:if(i.a>=0&&i.a<4){signal(enemies[i.a],1);enemies[i.a]=-1;}break;
   case 6:for(int n:text)signal(n,1);kill(bubble);bubble=-1;break;
   case 7:changeSpeaker(0);break;
   case 8:changeSpeaker(1);break;
   case 10:skipAllowed=i.a!=0;break;
   case 11:if(wait.current<1)wait.set(float(i.a));wait.step(-1.f);if((pressed&4)||wait.current<=0||skip){if((pressed&4)||wait.current<=0)soundRequest(0);wait.set();line=group=0;}else{advanceIp=false;waiting=true;}break;
   case 13:signalNow(player,i.a+17);break;
   case 14:if(i.b>=0&&i.b<4)signalNow(enemies[i.b],i.a+17);break;
   case 17:textLine(i);break;
   case 28:posX=rf(reinterpret_cast<const u8*>(&i.a))*2;posY=rf(reinterpret_cast<const u8*>(&i.b))*2;break;
   case 29:style=i.a&15;break;
   case 33:beginTutorial(i.a);break;
  }if(advanceIp)++ip;if(waiting)break;
 }
 for(int n:text)followText(n,false);if(!waiting)clock.step(1.f);
}
}
