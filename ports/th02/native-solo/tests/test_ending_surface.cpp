#include "ending_surface.hpp"

#include <filesystem>
#include <fstream>
#include <iostream>

namespace {
using namespace soew;
using K = EndingEventKind;
using D = EndingDrawStep::Kind;
unsigned checks=0;
void check(bool value,const char *message){
    ++checks;
    if(!value)throw std::runtime_error(message);
}
std::vector<std::byte> read(const std::filesystem::path &path){
    std::ifstream stream(path,std::ios::binary|std::ios::ate);
    check(stream.good(),"Missing ending surface asset");
    std::vector<std::byte> bytes(static_cast<std::size_t>(stream.tellg()));
    stream.seekg(0);
    check(bool(stream.read(reinterpret_cast<char*>(bytes.data()),bytes.size())),"Ending surface asset read failed");
    return bytes;
}
void picture(const std::filesystem::path &path,std::span<const std::uint32_t> pixels){
    // Bottom-up 24-bit BMP, for inspecting the same software framebuffer as the host.
    std::array<unsigned char,54> header{};
    const auto word=[&](int offset,std::uint32_t value,int count){
        for(int i=0;i<count;++i)header[offset+i]=static_cast<unsigned char>(value>>(i*8));
    };
    header[0]='B';header[1]='M';word(2,54+640*400*3,4);word(10,54,4);
    word(14,40,4);word(18,640,4);word(22,400,4);word(26,1,2);word(28,24,2);
    std::ofstream stream(path,std::ios::binary);
    stream.write(reinterpret_cast<const char*>(header.data()),header.size());
    for(int y=399;y>=0;--y)for(int x=0;x<640;++x){
        const auto p=pixels[y*640+x];
        const std::array<unsigned char,3> rgb={static_cast<unsigned char>(p),
            static_cast<unsigned char>(p>>8),static_cast<unsigned char>(p>>16)};
        stream.write(reinterpret_cast<const char*>(rgb.data()),rgb.size());
    }
    check(stream.good(),"Ending screenshot write failed");
}
void playback(const std::filesystem::path &root,unsigned shot,bool fast,const std::filesystem::path &output){
    EndingSurfaceHooks hooks;
    hooks.read_asset=[&](std::string_view name){return read(root/name);};
    hooks.draw_text=[](EndingSurface &surface,EndingSurfaceText,std::string_view text,int x,int y,std::uint8_t ink){
        // A deterministic transparent text mask; narrative must not disturb the picture.
        for(unsigned i=0;i<text.size()&&i<44;++i)surface.put_pixel(x+int(i)*8,y,ink);
    };
    EndingSurface original(hooks),reduced(hooks,Language::Japanese,true);
    EndingPlayer player(make_ending_script({.continues_used=1,.shot_type=shot}));
    std::vector<std::uint32_t> normal_pixels(640*400),reduced_pixels(640*400);
    unsigned rotations=0,white_fades=0,story_frames=0;
    bool saved=false;
    for(unsigned frame=0;frame<30000&&!player.finished();++frame){
        const auto before=std::vector<std::uint8_t>(original.indices().begin(),original.indices().end());
        bool changed_picture=false,changed=false;
        player.advance_display_frame({true,frame%16>=8,{}},fast,[&](const auto &step){
            changed=true;
            changed_picture|=step.kind!=D::RevealText&&step.kind!=D::ClearLine&&step.kind!=D::Tone;
            original.apply(step,player.script().verdict);
            reduced.apply(step,player.script().verdict);
            check(reduced.tone()>=0&&reduced.tone()<=100,"Reduced ending emitted a white flash");
            if(step.kind==D::FinishStaffRotate){
                ++rotations;
                check(original.tone()==200&&reduced.tone()==100,"Staff flash option not respected");
                original.render(normal_pixels);reduced.render(reduced_pixels);
                check(std::all_of(normal_pixels.begin(),normal_pixels.end(),[](auto p){return p==0xffffff;}),
                    "Original Staff flash changed");
                check(std::count_if(reduced_pixels.begin(),reduced_pixels.end(),[](auto p){return p!=0&&p!=0xffffff;})>1000,
                    "Reduced Staff flash lost the picture");
                if(!saved&&!output.empty()){
                    const auto name="bad-"+std::to_string(shot)+(fast?"-fast":"-normal");
                    picture(output/(name+"-original.bmp"),normal_pixels);
                    picture(output/(name+"-reduced.bmp"),reduced_pixels);
                    saved=true;
                }
            }
            if(step.kind==D::Tone&&step.event.kind==K::Fade&&
                (step.event.a==int(EndingFade::WhiteOut)||step.event.a==int(EndingFade::WhiteIn))){
                ++white_fades;
                check(original.tone()+reduced.tone()==200,"Reduced white transition is not a black fade");
            }
        });
        if(changed){
            check(std::equal(original.indices().begin(),original.indices().end(),reduced.indices().begin()),
                "Effects option changed ending artwork or text");
            if(!changed_picture&&!player.staff_playing()){
                ++story_frames;
                for(int y=100;y<300;++y)
                    check(std::equal(before.begin()+y*640+160,before.begin()+y*640+480,original.indices().begin()+y*640+160),
                        "Narrative text flickered the ending picture");
            }
        }
    }
    check(player.finished()&&rotations==11&&white_fades==36&&story_frames>100,
        "Bad ending surface did not cover all transitions");
    std::cout<<"bad_ending shot="<<shot<<" fast="<<fast<<" staff_flashes="<<rotations
        <<" reduced_flashes=0 stable_story_frames="<<story_frames<<'\n';
}
}
int main(int argc,char **argv){
    try{
        check(argc==2||argc==3,"Pass the original asset directory and optional existing screenshot directory");
        const std::filesystem::path output=argc==3?argv[2]:"";
        for(unsigned shot=0;shot<3;++shot)for(bool fast:{false,true})playback(argv[1],shot,fast,output);
        std::cout<<"ending_surface_checks="<<checks<<" failures=0\n";
        return 0;
    }catch(const std::exception &error){std::cerr<<error.what()<<'\n';return 1;}
}
