#include "Disk.hpp"
#include "DiskIdentities.hpp"
#include "LaunchLayout.hpp"
#include "Challenge.hpp"
#include <eagler/io/Sha256.hpp>
#include <zlib.h>
#include <algorithm>
#include <array>
#include <cstring>
#include <fstream>
#include <set>
#include <stdexcept>
#include <vector>

namespace th04 {
namespace fs=std::filesystem;
using eagler::pc98::Utf8Path;
namespace {
using Bytes=std::vector<std::uint8_t>;
constexpr std::size_t capacity=32*1024*1024;

Bytes Read(const fs::path& path) {
    const auto size=fs::file_size(path);
    if (!size || size>capacity) throw std::runtime_error("Invalid TH04 resource length");
    Bytes bytes(size);
    std::ifstream file(path,std::ios::binary);
    file.exceptions(std::ios::failbit | std::ios::badbit);
    file.read(reinterpret_cast<char*>(bytes.data()),bytes.size());
    return bytes;
}

void Write(const fs::path& path,const Bytes& bytes) {
    std::ofstream file(path,std::ios::binary);
    file.exceptions(std::ios::failbit | std::ios::badbit);
    file.write(reinterpret_cast<const char*>(bytes.data()),bytes.size());
    file.close();
}

Bytes Inflate(const fs::path& file,const DiskIdentity& expected) {
    auto compressed=Read(file);
    Bytes result(expected.size);
    z_stream stream{};
    stream.next_in=compressed.data();
    stream.avail_in=unsigned(compressed.size());
    stream.next_out=result.data();
    stream.avail_out=unsigned(result.size());
    if (inflateInit2(&stream,16+MAX_WBITS)!=Z_OK) throw std::runtime_error("Cannot initialize TH04 disk reader");
    const int status=inflate(&stream,Z_FINISH);
    inflateEnd(&stream);
    if (status!=Z_STREAM_END || stream.avail_in || stream.avail_out)
        throw std::runtime_error("Invalid TH04 compressed disk");
    constexpr char hex[]="0123456789abcdef";
    std::string digest;
    for (const auto byte:eagler::io::sha256(result)) {
        digest.push_back(hex[byte>>4]);digest.push_back(hex[byte&15]);
    }
    if (digest!=expected.sha256)
        throw std::runtime_error("TH04 disk version mismatch: expected "+std::string(expected.sha256)+", got "+digest);
    return result;
}

// The Web adapter mounts only GENSO plus two root helpers. These are all
// the non-ASCII names in the four verified 8.3 directories.
std::string Name(const std::uint8_t* bytes,std::size_t count) {
    std::string name(reinterpret_cast<const char*>(bytes),count);
    while (!name.empty() && name.back()==' ') name.pop_back();
    if (name=="\x93\x8c\x95\xfb\x8c\xb6\x91\x7a") return "東方幻想";
    if (name=="\x8b\xbd") return "郷";
    if (name=="\x8c\xb6\x91\x7a\x8b\xbd") return "幻想郷";
    if (name=="\x8c\xb6\x91\x7a\x8b\xbd_1") return "幻想郷_1";
    if (name=="\x8c\xb6\x91\x7a\x8b\xbd""ED") return "幻想郷ED";
    if (name.find_first_not_of("ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-")!=name.npos)
        throw std::runtime_error("Unknown TH04 disk filename");
    return name;
}

// Keep the input image immutable. Only the two public save files can leave
// this launch's temporary DOS drive.
class Fat12 {
    const Bytes& image;
    std::size_t fat,root,rootSize,data,clusterSize;
    unsigned u16(std::size_t i) const { return image.at(i)|(unsigned(image.at(i+1))<<8); }
    unsigned u32(std::size_t i) const { return u16(i)|(u16(i+2)<<16); }

    Bytes Chain(unsigned cluster) const {
        Bytes bytes;
        std::set<unsigned> visited;
        while (cluster<0xff8) {
            if (cluster<2 || cluster>=0xff0 || !visited.insert(cluster).second)
                throw std::runtime_error("Invalid TH04 FAT12 cluster");
            const auto at=data+(cluster-2)*clusterSize;
            if (at+clusterSize>image.size()) throw std::runtime_error("Truncated TH04 disk");
            bytes.insert(bytes.end(),image.begin()+at,image.begin()+at+clusterSize);
            const auto link=u16(fat+cluster*3/2);
            cluster=cluster&1 ? link>>4 : link&0xfff;
        }
        return bytes;
    }
    void Extract(const fs::path& destination,const std::uint8_t* entries,std::size_t bytes,bool nested) const {
        for (std::size_t i=0;i+32<=bytes;i+=32) {
            const auto* row=entries+i;
            if (!row[0]) return;
            if (row[0]==0xe5 || row[0]=='.' || (row[11]&8)) continue;
            if (!nested && std::memcmp(row,"GENSO      ",11) && std::memcmp(row,"COOP    COM",11)
                && std::memcmp(row,"NBHUD   BIN",11)) continue;
            const auto ext=Name(row+8,3);
            const auto name=Name(row,8)+(ext.empty()?"":"."+ext);
            const auto path=destination/Utf8Path(name);
            if (fs::exists(path)) throw std::runtime_error("Duplicate TH04 file");
            auto contents=Chain(unsigned(row[26])+(unsigned(row[27])<<8));
            if (row[11]&16) {
                if (nested || name!="GENSO") throw std::runtime_error("Unexpected TH04 directory");
                fs::create_directory(path);
                Extract(path,contents.data(),contents.size(),true);
            } else {
                const unsigned size=row[28]|(unsigned(row[29])<<8)|(unsigned(row[30])<<16)|(unsigned(row[31])<<24);
                if (size>contents.size()) throw std::runtime_error("Invalid TH04 file size");
                contents.resize(size);
                Write(path,contents);
            }
        }
    }
public:
    explicit Fat12(const Bytes& bytes):image(bytes) {
        const auto part=u32(8)+u32(16);
        const auto base=u32(8)+((u16(part+10)*u32(24)+image.at(part+9))*u32(20)+image.at(part+8))*u32(16);
        const auto sector=u16(base+11);
        clusterSize=sector*image.at(base+13);
        fat=base+u16(base+14)*sector;
        root=fat+image.at(base+16)*u16(base+22)*sector;
        rootSize=u16(base+17)*32;
        if (!sector || !clusterSize || root+rootSize>image.size()) throw std::runtime_error("Invalid TH04 FAT12 volume");
        data=root+((rootSize+sector-1)/sector)*sector;
    }
    void Mount(const fs::path& destination) const {
        fs::create_directories(destination);
        Extract(destination,image.data()+root,rootSize,false);
        if (!fs::is_regular_file(destination/"GENSO/GAME.BAT")) throw std::runtime_error("Missing TH04 game entry");
    }
};

void Configure(Bytes& bytes,const LaunchLayout& layout,const Setup& setup) {
    if ((setup.players!=2 && setup.players!=3) || setup.difficulty>4 || setup.spares>5 || setup.bombs>2 ||
        std::any_of(setup.loadouts.begin(),setup.loadouts.end(),[](unsigned shot) { return shot>3; }))
        throw std::runtime_error("Invalid TH04 room settings");
    const auto& shots=setup.loadouts;
    const unsigned lives=setup.challenge?setup.challenge->lives:setup.spares+1;
    const unsigned bombs=setup.challenge?0:setup.bombs;
    const std::array values{2u,setup.difficulty,lives,bombs,shots[0]>>1,shots[0]&1,
                            shots[1]>>1,shots[1]&1,shots[2]>>1,shots[2]&1,setup.players};
    std::set<unsigned> checked;
    for (const auto& row:layout.target) {
        for (unsigned i=0;i<values.size();++i)
            if (!checked.insert(row[i]).second || bytes.at(row[i])!=layout.defaults[i])
                throw std::runtime_error("TH04 launch configuration version mismatch");
    }
    for (const auto& row:layout.target)
        for (unsigned i=0;i<values.size();++i) bytes[row[i]]=std::uint8_t(values[i]);
}

// The immutable disk was verified before launch settings were applied.
// Install the Web adapter's relocation and HUD edits only in this room's
// private drive, preserving both launch copies and the original disk.
void InstallChallenge(const fs::path& main,const Th04Challenge& profile) {
    auto bytes=Read(main);
    if (bytes.size()!=profile.size) throw std::runtime_error("Unexpected TH04 cooperative MAIN size");
    bytes.insert(bytes.begin()+profile.at,profile.gap,0);
    for (unsigned i=0;i<profile.count;++i) {
        const auto edit=profile.edits[i];
        bytes.at(edit>>8)=std::uint8_t(edit);
    }
    Write(main,bytes);
}

constexpr std::array saves{"MIKO.CFG","GENSOU.SCR"};
}

Disk::Disk(const fs::path& archive,const fs::path& content,const fs::path& save,bool japanese,bool coop,const Setup& setup)
    : original_(fs::current_path()),working_(machine_.Workspace()),save_(fs::absolute(save)),solo_(!coop) {
    if (!archive.empty() && !fs::is_directory(archive) && !fs::is_regular_file(archive))
        throw std::runtime_error("TH04 --archive path does not exist");
    const auto source=archive.empty()?content:archive;
    const auto package=fs::is_directory(source)?source/"th04.data":source;
    const auto dir=fs::is_regular_file(package)?archive_.Open(package,"th04",""):source;
    const auto& image=disks[2*unsigned(coop)+unsigned(japanese)];
    fs::path selected;
    for (const auto& base:{dir,content}) {
        for (const auto& candidate:{base/image.name,base/"disks"/image.name})
            if (selected.empty() && fs::is_regular_file(candidate)) selected=candidate;
    }
    if (selected.empty()) throw std::runtime_error("Missing TH04 disk "+std::string(image.name)+" under --content or --content/disks");
    auto bytes=Inflate(selected,image);
    if (coop) Configure(bytes,launches[japanese],setup);
    const auto game=working_/"game",gensou=game/"GENSO";
    Fat12(bytes).Mount(game);
    if (coop && setup.challenge) InstallChallenge(gensou/"MAIN.EXE",*setup.challenge);
    if (fs::exists(dir/Utf8Path("東方幻想.郷")) || fs::exists(dir/Utf8Path("幻想郷ED.DAT"))) {
        for (const auto& name:{Utf8Path("東方幻想.郷"),Utf8Path("幻想郷ED.DAT")}) {
            if (!fs::is_regular_file(dir/name) || Read(dir/name)!=Read(gensou/name))
                throw std::runtime_error("TH04 original data and disk editions differ. Check --language and --content.");
        }
    }
    if (!coop) {
        fs::create_directories(save_);
        for (const auto* name:saves) if (fs::is_regular_file(save_/name)) {
            if (fs::file_size(save_/name)!=fs::file_size(gensou/name))
                throw std::runtime_error("Invalid TH04 save length");
            fs::copy_file(save_/name,gensou/name,fs::copy_options::overwrite_existing);
        }
    }
    fs::create_directory(working_/".jsdos");
    std::ofstream config(working_/".jsdos/dosbox.conf");
    config.exceptions(std::ios::failbit|std::ios::badbit);
    config<<"[dosbox]\nmachine=pc98\nmemsize=16\n[cpu]\ncore=simple\ncputype=386\ncycles=30000\n"
            "[voodoo]\nvoodoo_card=false\n[render]\nframeskip=0\nscaler=none\naspect=false\n[sblaster]\nsbtype=none\n"
            "[pc98]\npc-98 fm board=board86\n[mixer]\nrate=44100\nblocksize=512\nprebuffer=20\n"
            "[autoexec]\n@echo off\nmount a game\na:\npath a:\\GENSO;a:\\\ncd GENSO\nGAME.BAT\necho finished > A:\\EGLQUIT.TXT\n";
    config.close();
    fs::current_path(working_);
}
Disk::~Disk() {
    std::error_code ec;
    fs::current_path(original_,ec);
}
void Disk::Save() {
    if (!solo_) return;
    for (const auto* name:saves) {
        const auto path=working_/"game/GENSO"/name;
        if (!fs::is_regular_file(path)) continue;
        const auto temp=save_/(working_.filename().string()+"-"+name);
        try {
            fs::copy_file(path,temp);
            fs::rename(temp,save_/name);
        } catch (...) {
            std::error_code ignored;
            fs::remove(temp,ignored);
            throw;
        }
    }
}
}
