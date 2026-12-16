#include LAUNCHER_HEADER
#include <eagler/io/NativeRuntime.hpp>
#include <iostream>

int main(){
    eagler::io::NativeRuntime runtime;
    runtime.runtimeGeneration=std::string(64,'a');
    runtime.build={1,2,3,0xfedcba98u};
    std::string line;
    while(std::getline(std::cin,line)){
        try{
            const auto room=LAUNCHER_GAME::desktop::parse_launcher_room(line,runtime);
            std::cout<<room.serial<<' '<<room.client<<' '<<(room.spectator.empty()?"player":room.spectator);
            std::cout<<' '<<room.spectator_count;
            for(const auto value:room.setup)std::cout<<' '<<value;
            std::cout<<'\n';
        }catch(const std::runtime_error&){
            std::cout<<"rejected\n";
        }
    }
}
