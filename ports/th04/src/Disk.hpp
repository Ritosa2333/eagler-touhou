#pragma once
#include "Content.hpp"

namespace th04 {
class Disk {
    eagler::pc98::Content archive_,machine_;
    std::filesystem::path original_,working_,save_;
    bool solo_;
public:
    Disk(const std::filesystem::path& archive,const std::filesystem::path& content,
         const std::filesystem::path& save,bool japanese,bool coop);
    Disk(const Disk&)=delete;
    Disk& operator=(const Disk&)=delete;
    ~Disk();
    void Save();
    const std::filesystem::path& Directory() const { return working_; }
};
}
