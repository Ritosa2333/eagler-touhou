#pragma once

#include "Resources.hpp"
#include <array>
#include <map>

namespace th143 {
class Save {
    using Record=std::array<int,4>;
    using Motion=std::map<int,std::array<float,2>>;
    Resources& resources;
    std::string folder;
    Record records[10][10]{};
    int day=-1,scene=-1,revision=-1,frame=-1;
    int lastSave=-1;
    std::array<std::string,75> files;
    Motion recorded,playback;
    bool dirty=false;
    uint64_t lastWrite=0;
    void publish(int slot,const std::string& path,const Bytes& bytes);
    void saveReplay();
public:
    Save(Resources& source,const std::string& path):resources(source),folder(path){}
    void open();
    bool hasCleared(int d,int s) const {
        return unsigned(d)<10&&unsigned(s)<10&&records[d][s][1]>0;
    }
    void select(int d,int s);
    void suspend();
    void restoreReplay(int slot,int& d,int& s);
    void beforeTick();
    void afterTick();
    void flush(bool force);
};
}
