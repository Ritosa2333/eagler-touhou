// TH143 patch owners from RUEEE/thprac, thprac_th143.cpp (MIT).
#pragma once
namespace thprac {
inline bool enabled=false;
inline unsigned flags=0;
inline bool active(unsigned bit){return enabled&&(flags&bit);}
inline bool muteki(){return active(1);}
inline bool infiniteItems(){return active(2);}
inline bool timeLock(){return active(4);}
}
