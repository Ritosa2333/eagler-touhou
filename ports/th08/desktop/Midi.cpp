#include "Host.hpp"

#include <SDL3/SDL_log.h>
#include <RtMidi.h>
#include <memory>

namespace th08::desktop {
namespace {
class MidiOutput {
public:
    ~MidiOutput(){close();}

    void open(){
        close();
        try{
            auto next=std::make_unique<RtMidiOut>(RtMidi::UNSPECIFIED,"Eagler th08");
            if(!next->getPortCount()){
                SDL_LogWarn(SDL_LOG_CATEGORY_AUDIO,"MIDI output has no available destinations");
                return;
            }
            next->openPort(0);
            SDL_Log("MIDI output: %s",next->getPortName(0).c_str());
            output=std::move(next);
        }catch(const RtMidiError& error){
            SDL_LogWarn(SDL_LOG_CATEGORY_AUDIO,"Cannot open MIDI output: %s",error.getMessage().c_str());
        }
    }

    void send(const unsigned char* data,unsigned size){
        if(!output||!data||!size)return;
        if(data[0]==0xf7){++data;--size;}
        if(!size)return;
        // The game sink pads program change and channel pressure to three bytes.
        if((data[0]&0xe0)==0xc0&&size>2)size=2;
        try{output->sendMessage(data,size);}
        catch(const RtMidiError& error){
            SDL_LogWarn(SDL_LOG_CATEGORY_AUDIO,"Cannot send MIDI output: %s",error.getMessage().c_str());
            close();
        }
    }

    void close(){
        if(!output)return;
        try{
            for(unsigned channel=0;channel<16;++channel){
                unsigned char message[]{static_cast<unsigned char>(0xb0+channel),120,0};
                output->sendMessage(message,sizeof(message));
                message[1]=121;
                output->sendMessage(message,sizeof(message));
            }
        }catch(const RtMidiError& error){
            SDL_LogWarn(SDL_LOG_CATEGORY_AUDIO,"Cannot reset MIDI output: %s",error.getMessage().c_str());
        }
        output.reset();
    }

private:
    std::unique_ptr<RtMidiOut> output;
};
}

void th08_midi_event(int operation,const unsigned char* data,unsigned size,unsigned){
    static MidiOutput output;
    switch(operation){
    case 60:output.open();break;
    case 61:output.close();break;
    case 62:output.send(data,size);break;
    }
}
}
