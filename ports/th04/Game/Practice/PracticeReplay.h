#pragma once
#include "PracticeConfig.h"
#include <cstdio>
#include <cstring>

namespace th5w::practice {
// TPC5 is appended after the native input streams. Versions 1 and 2
// contain a prefix; the remaining fields keep the defaults of a new run.
inline bool WriteReplay(FILE* fp, const Config& setup, unsigned version) {
    // Prefix-only versions cannot represent a complete current setup.
    if (version<3 || version>Config::ReplayVersion) return false;
    // Normal practice needs the rules version, but has no custom settings.
    if (!setup.mode && version<6) return false;
    const unsigned size = setup.mode ? sizeof(setup) : 0;
    return std::fwrite("TPC5",1,4,fp)==4 &&
           std::fwrite(&version,4,1,fp)==1 &&
           std::fwrite(&size,4,1,fp)==1 &&
           (size==0 || std::fwrite(&setup,1,size,fp)==size);
}

inline bool ReadReplay(FILE* fp, Config& setup, unsigned& rules, int difficulty,
                       const unsigned char (&stages)[7]) {
    char tag[4];
    unsigned version, size;
    if (std::fread(tag,1,4,fp)!=4 || std::memcmp(tag,"TPC5",4)!=0 ||
        std::fread(&version,4,1,fp)!=1 || version<1 || version>Config::ReplayVersion ||
        std::fread(&size,4,1,fp)!=1) return false;
    if (version>=6 && size==0) {
        setup=Config();
        rules=version;
        return true;
    }
    if (size!=(version==1?14*4:version==2?18*4:sizeof(Config))) return false;
    Config value;
    if (std::fread(&value,1,size,fp)!=size || value.mode!=1 ||
        !value.ValidReplay(difficulty) || (value.stage==6)!=(difficulty==4))
        return false;
    for (int stage=0;stage<7;++stage)
        if ((stages[stage]!=0)!=(stage==value.stage)) return false;
    setup=value;
    rules=version<3 ? 3 : version;
    return true;
}
}
