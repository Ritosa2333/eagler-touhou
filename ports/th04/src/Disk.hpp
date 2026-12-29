#pragma once
#include "Content.hpp"
#include <array>

struct Th04Challenge;

namespace th04 {
struct Setup {
    unsigned players=2, difficulty=1, spares=2, bombs=2;
    std::array<unsigned,3> loadouts{0,2,0};
    const Th04Challenge* challenge=nullptr;
};

class Disk {
    eagler::pc98::Content archive_,machine_;
    std::filesystem::path original_,working_,save_;
    bool solo_;
public:
    Disk(const std::filesystem::path& archive,const std::filesystem::path& content,
         const std::filesystem::path& save,bool japanese,bool coop,const Setup& setup={});
    Disk(const Disk&)=delete;
    Disk& operator=(const Disk&)=delete;
    ~Disk();
    void Save();
    const std::filesystem::path& Directory() const { return working_; }
};
}
