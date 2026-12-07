#pragma once
#include "render_motion.hpp"
#include "stage_background.hpp"
#include "stage_script.hpp"
#include "player_motion.hpp"
#include "stage_progress.hpp"
#include "th03/assets/decode.hpp"
#include <filesystem>
#include <fstream>
#include <vector>
#include <map>
#include <memory>
#include <mutex>
#include <optional>
namespace soew {
inline constexpr unsigned scroll_subpixels=motion_subpixels;
// Interpolate towards the current scroll step without reading future tiles.
inline unsigned background_scroll_lag(const StageScroll &scroll,unsigned subframe){
    if(scroll.done||!scroll.display_pixels)return 0;
    const unsigned age=(unsigned(scroll.cycle)+scroll.interval-1)%scroll.interval;
    return scroll.speed*((scroll.interval-age)*scroll_subpixels-subframe)/scroll.interval;
}
inline int scroll_sample_rows(unsigned lag){return int((lag+scroll_subpixels-1)/scroll_subpixels);}
inline unsigned stage4_sun_opacity(unsigned scroll_position){
    // ReC98's intensity-plane art is unchanged. Native presentation groups
    // the old page alternation into distinct visible/hidden intervals.
    constexpr unsigned period=384*scroll_subpixels,hold=192*scroll_subpixels,ramp=24*scroll_subpixels;
    const unsigned phase=scroll_position%period;
    if(phase<=hold)return 256;
    if(phase<hold+ramp)return (hold+ramp-phase)/24;
    if(phase>period-ramp)return (phase-(period-ramp))/24;
    return 0;
}

struct Stage5RoadFade {
    using Color=StageBackground::Palette::value_type;
    static constexpr unsigned purple=10,black=11;
    unsigned begin=0,end=0;

    static Stage5RoadFade from(std::span<const std::uint8_t> map){
        // STAGE4.DT1: 3 and 5 taper the purple road, 8 begins the black road.
        // Key the native fade to those source sections, not elapsed host time.
        constexpr std::array<std::uint8_t,3> transition{3,5,8};
        constexpr unsigned section_height=8*16;
        const auto at=std::search(map.begin(),map.end(),transition.begin(),transition.end());
        if(at==map.end())return {};
        const unsigned start=unsigned(at-map.begin())*section_height;
        return {start,start+2*section_height};
    }
    Color color(const StageBackground::Palette &palette,unsigned y)const{
        if(begin==end||y<=begin)return palette[purple];
        if(y>=end)return palette[black];
        Color out;
        for(unsigned ch=0;ch<out.size();++ch)
            out[ch]=std::uint8_t((unsigned(palette[purple][ch])*(end-y)+unsigned(palette[black][ch])*(y-begin))/(end-begin));
        return out;
    }
};

struct StageBackgroundFilter {
    unsigned lag;
    int whole;
    unsigned phase,next_near,prior_near,prior_center,next_center;
    explicit StageBackgroundFilter(unsigned offset):
        lag(offset),whole(int(lag/scroll_subpixels)),phase((lag%scroll_subpixels+2)/4),
        next_near((phase+2)/4),prior_near(16-next_near),
        prior_center(224-(13*phase+2)/4),next_center(240-prior_center){}
    int source_row(int y,int tap,int bottom)const{return std::min(y+whole-1+tap,bottom-1);}
    // Keep seven eighths of an ordinary texel at integer positions.
    // Exact one-row alternation still needs the stronger filter: otherwise
    // its contrast pulses as it passes through the half-pixel positions.
    std::uint32_t sample(std::uint32_t a,std::uint32_t b,std::uint32_t c,std::uint32_t d,std::uint32_t e)const{
        const bool strong_b=a==c&&b==d,strong_c=b==d&&c==e;
        if(strong_b&&strong_c)return (a&b)+(((a^b)&0x00fefefe)>>1);
        // Select strength per source texel to keep integer-row transitions continuous.
        const unsigned s0=strong_b?64-phase-prior_near:0,s1=strong_c?phase-next_near:0;
        const unsigned wa=prior_near+s0,wb=prior_center-2*s0+s1,wc=next_center+s0-2*s1,wd=next_near+s1;
        constexpr unsigned rb=0x00ff00ff,green=0x0000ff00;
        return ((((a&rb)*wa+(b&rb)*wb+(c&rb)*wc+(d&rb)*wd)>>8)&rb)|
               ((((a&green)*wa+(b&green)*wb+(c&green)*wc+(d&green)*wd)>>8)&green);
    }
    void apply(std::span<std::uint32_t> pixels,int bottom)const{
        const auto raw=[&](int y){return pixels.data()+y*640+32;};
        std::array<std::uint32_t,384> previous;
        if(!whole)std::copy_n(raw(15),384,previous.begin());
        for(int y=16;y<384;++y){
            auto *out=raw(y);
            const auto *a=whole?raw(source_row(y,0,bottom)):previous.data(),*b=raw(source_row(y,1,bottom)),
                       *c=raw(source_row(y,2,bottom)),*d=raw(source_row(y,3,bottom)),*e=raw(source_row(y,4,bottom));
            for(int x=0;x<384;++x){
                const auto value=sample(a[x],b[x],c[x],d[x],e[x]);
                if(!whole)previous[x]=b[x];
                out[x]=value;
            }
        }
        std::fill_n(raw(15),384,0u);
        for(int y=384;y<bottom;++y)std::fill_n(raw(y),384,0u);
    }
};
namespace asset_cache_detail {
struct Stats {std::uint64_t hits=0,decodes=0;std::size_t entries=0;};
struct Input {std::filesystem::path path;std::vector<std::byte> bytes;};
template<class T,std::size_t Capacity> class Cache {
    struct Entry {std::vector<std::uint64_t> hashes;std::shared_ptr<const T> value;};
    std::mutex mutex_;std::map<std::string,Entry> entries_;Stats stats_;
public:
    template<class Decode> std::shared_ptr<const T> get(const std::vector<Input>&inputs,Decode decode){
        std::string key;std::vector<std::uint64_t> hashes;
        for(const auto &input:inputs){const auto path=std::filesystem::canonical(input.path).generic_string();key+=std::to_string(path.size())+":"+path;
            std::uint64_t hash=14695981039346656037ull;for(auto byte:input.bytes){hash^=std::to_integer<unsigned char>(byte);hash*=1099511628211ull;}hashes.push_back(hash);hashes.push_back(input.bytes.size());}
        std::lock_guard lock(mutex_);const auto found=entries_.find(key);
        if(found!=entries_.end()&&found->second.hashes==hashes){++stats_.hits;return found->second.value;}
        // Decode under the per-payload lock so concurrent cold loads do not duplicate work.
        auto value=std::make_shared<const T>(decode());
        if(found==entries_.end()&&entries_.size()>=Capacity)entries_.erase(entries_.begin());
        entries_.insert_or_assign(std::move(key),Entry{std::move(hashes),value});++stats_.decodes;return value;
    }
    Stats stats(){std::lock_guard lock(mutex_);auto out=stats_;out.entries=entries_.size();return out;}
};
}

// P1 development scene: real terrain and original player art, NO combat yet.
class StageScene {
    struct Terrain {StageBackground background;StageScript script;};
    struct TerrainRow {
        const StageBackground *background;
        unsigned tile_start,tile_y,map_y;
        const std::uint8_t *tile(unsigned col)const{
            return background->tiles.at(background->sections.at(tile_start+col)).data()+tile_y*16;
        }
        unsigned index(int x)const{return tile(unsigned(x-32)/16)[unsigned(x-32)%16];}
    };
    TerrainRow terrain_row(int y)const{
        // Initial map row 0 is at y=368, row 22 at y=16 (tile.cpp:285..294).
        // The source map continues upward while screen terrain moves down.
        const unsigned map_y=scroll.display_pixels+383-unsigned(y),row=map_y/16;
        return {&background,(background.map.at(row/8)*8+row%8)*24,
                unsigned((y-int(scroll.display_pixels%16)+16)%16),map_y};
    }
    static std::uint32_t pack(StageBackground::Palette::value_type c){
        return (std::uint32_t(c[0])<<16)|(std::uint32_t(c[1])<<8)|c[2];
    }
    // Select the replacement palette at the output pixel, then sample the
    // same underlying terrain as the scroll pass. Do not filter the mask.
    template<class Mask> void render_terrain_palette_mask(std::span<std::uint32_t> pixels,
                    const std::array<std::uint32_t,16> &palette,SpriteClip clip,int terrain_bottom,
                    const std::optional<StageBackgroundFilter> &filter,Mask mask)const{
        for(int y=clip.top;y<clip.bottom;++y){
            if(filter){
                std::array<TerrainRow,5> rows;
                for(int i=0;i<5;++i)rows[i]=terrain_row(filter->source_row(y,i,terrain_bottom));
                for(int x=clip.left;x<clip.right;++x)if(mask(x,y)){
                    const auto tap=[&](unsigned i){return palette[rows[i].index(x)];};
                    pixels[y*640+x]=filter->sample(tap(0),tap(1),tap(2),tap(3),tap(4));
                }
            }else{
                const auto row=terrain_row(y);
                for(int x=clip.left;x<clip.right;++x)if(mask(x,y))pixels[y*640+x]=palette[row.index(x)];
            }
        }
    }
    static auto &terrain_cache(){static asset_cache_detail::Cache<Terrain,6> cache;return cache;}
    static auto &art_cache(){static asset_cache_detail::Cache<th03::assets::BfntSheet,1> cache;return cache;}
public:
    static asset_cache_detail::Stats cache_stats(){return terrain_cache().stats();}
    static asset_cache_detail::Stats player_art_cache_stats(){return art_cache().stats();}
    StageBackground background;
    StageScript script;
    th03::assets::BfntSheet player_art;
    PlayerMotion player;
    StageScroll scroll;
    FormationDispatch encounter_observer;
    std::uint64_t observed_requests=0; // No enemy pool/AI exists in this scene.
    int stage=0,rank=1,lives=2,bombs=3;
    bool paused=false;
    std::uint64_t ticks=0;
    static std::vector<std::byte> read(const std::filesystem::path&p){std::ifstream f(p,std::ios::binary|std::ios::ate);if(!f)throw std::runtime_error("Missing stage resource: "+p.filename().string());auto n=f.tellg();if(n<1||n>1000000)throw std::runtime_error("Invalid stage size");std::vector<std::byte>b(static_cast<std::size_t>(n));f.seekg(0);if(!f.read(reinterpret_cast<char*>(b.data()),n))throw std::runtime_error("Stage read failed");return b;}
    static StageScene load(const std::filesystem::path &assets,int id,int shot,int selected_rank,int spare,int stock){
        if(id<0||id>5||shot<0||shot>2||selected_rank<0||selected_rank>4)throw std::runtime_error("Invalid stage launch rules");
        StageScene scene;scene.stage=id;scene.rank=selected_rank;scene.lives=spare;scene.bombs=stock;scene.player=PlayerMotion(shot);scene.scroll=StageScroll(id);
        const auto name="STAGE"+std::to_string(id);
        const std::vector<asset_cache_detail::Input> terrain_inputs={{assets/(name+".MPN"),read(assets/(name+".MPN"))},{assets/(name+".MAP"),read(assets/(name+".MAP"))},{assets/(name+".DT1"),read(assets/(name+".DT1"))}};
        const auto terrain=terrain_cache().get(terrain_inputs,[&]{
            // Structural audit mode keeps incomplete timelines explicitly marked.
            return Terrain{StageBackground::decode(terrain_inputs[0].bytes,terrain_inputs[1].bytes,terrain_inputs[2].bytes),StageScript::decode(terrain_inputs[2].bytes,true)};
        });
        scene.background=terrain->background;scene.script=terrain->script;
        const std::vector<asset_cache_detail::Input> art_inputs={{assets/"MIKO.BFT",read(assets/"MIKO.BFT")}};
        const auto art=art_cache().get(art_inputs,[&]{
            auto decoded=th03::assets::decode_bfnt(art_inputs[0].bytes,th03::assets::BfntConsumerPolicy::superimpose);
            if(!decoded)throw std::runtime_error("Player BFT decoding failed");
            if(decoded->header.pixel_width!=32||decoded->header.pixel_height!=48||decoded->glyphs.size()<4)throw std::runtime_error("Unexpected original player art");
            return std::move(*decoded);
        });
        scene.player_art=*art;
        return scene;
    }
    void tick(std::uint16_t input){
        if(paused)return;
        if(scroll.take_progress_event())encounter_observer.dispatch(script,scroll.progress,false,[&](const auto &){++observed_requests;return false;});
        player.tick(input);scroll.finish_tick(static_cast<unsigned>(background.map.size()));++ticks;
    }
    void render_terrain(std::span<std::uint32_t> pixels,const StageBackground::Palette &colors,
                        int terrain_bottom,int terrain_top)const{
        if(pixels.size()!=640*400)throw std::runtime_error("Scene buffer must be640x400");
        std::fill(pixels.begin(),pixels.end(),0u);
        const auto road_fade=stage==4?Stage5RoadFade::from(background.map):Stage5RoadFade{};
        for(int y=terrain_top;y<terrain_bottom;++y){
            const auto row=terrain_row(y);
            const auto road_purple=road_fade.color(colors,row.map_y);
            for(unsigned col=0;col<24;++col){
                const auto *tile=row.tile(col);
                for(unsigned dx=0;dx<16;++dx){
                    const unsigned x=32+col*16+dx;
                    const auto index=tile[dx];
                    pixels[y*640+x]=pack(index==Stage5RoadFade::purple?road_purple:colors[index]);
                }
            }
        }
    }
    void render_stage4_sun(std::span<std::uint32_t> pixels,const StageBackground::Palette &colors,
                           int sun_top,int terrain_top,int terrain_bottom,
                           const std::optional<StageBackgroundFilter> &filter=std::nullopt)const{
        const auto opacity=stage4_sun_opacity(scroll.display_pixels*scroll_subpixels-(filter?filter->lag:0));
        if(!opacity)return;
        std::array<std::uint32_t,16> lit;
        for(unsigned i=0;i<lit.size();++i){
            auto c=colors[i];
            for(unsigned ch=0;ch<3;++ch)c[ch]=std::uint8_t(motion_lerp(c[ch],colors[i|8][ch],opacity));
            lit[i]=pack(c);
        }
        constexpr int left=176,size=96;
        const SpriteClip clip{left,std::max(terrain_top,sun_top),left+size,std::min(terrain_bottom,sun_top+size)};
        render_terrain_palette_mask(pixels,lit,clip,terrain_bottom,filter,[&](int x,int y){
            return background.stage4_overlay_color(0,unsigned(x-left),unsigned(y-sun_top))!=0;
        });
    }
    void render(std::span<std::uint32_t> pixels,bool draw_player=true,bool stage4_overlay=false,int terrain_bottom=384,int terrain_top=16)const{
        render_terrain(pixels,background.palette,terrain_bottom,terrain_top);
        if(stage4_overlay)render_stage4_sun(pixels,background.palette,152,terrain_top,terrain_bottom);
        if(!draw_player)return;
        const unsigned glyph_id=player.pose==PlayerMotion::LeanLeft?2:player.pose==PlayerMotion::LeanRight?3:0;
        const auto &glyph=player_art.glyphs.at(glyph_id);const auto *bitmap=std::get_if<th03::assets::PlanarBitmap4>(&glyph.pixels);if(!bitmap)throw std::runtime_error("Player glyph is not planar");
        for(int y=0;y<48;++y)for(int x=0;x<32;++x){unsigned index=0;for(unsigned p=0;p<4;++p)if(bitmap->color_planes[p].at(y*4+x/8)&(128>>(x%8)))index|=1<<p;if(index==player_art.transparent_color)continue;const int px=player.x+x,py=player.y+y;if(px<32||px>=416||py<16||py>=384)continue;const auto c=background.palette[index];pixels[py*640+px]=(std::uint32_t(c[0])<<16)|(std::uint32_t(c[1])<<8)|c[2];}
    }
};
}
