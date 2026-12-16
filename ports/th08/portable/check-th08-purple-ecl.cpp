#include "thprac_th08.cpp"
namespace practice=THPrac::TH08;
#include <cassert>
#include <vector>
using namespace th08;
int main(){
    // One retail subroutine and one timeline; pointers must survive injection.
    std::vector<u8> retail(96);EclHeader header{};header.version=0x800;
    header.sub_count=header.timeline_count=1;header.timeline_offsets[0]=88;header.timeline_offsets[1]=96;
    std::memcpy(retail.data(),&header,sizeof(header));const u32 sub=76;std::memcpy(retail.data()+72,&sub,4);
    EclInstruction stop{};stop.opcode=-1;stop.size=12;std::memcpy(retail.data()+76,&stop,12);
    EclTimelineInstruction end{};end.time=-1;std::memcpy(retail.data()+88,&end,8);
    EclProgram program;
    practice::active=practice::thPracParam.sp1_pts=true;
    practice::reserve(program,retail.size());assert(program.load(retail.data(),retail.size()));
    const auto* before=program.data();const auto* timeline=program.timeline(0);const auto* routine=program.sub(0);
    const u32 jump[]{16,0x00140004,0x0000ff00,10,0};
    practice::extension=program.size();
    program.storage.resize(retail.size()+sizeof(jump));
    assert(program.data()==before&&program.timeline(0)==timeline&&program.sub(0)==routine);
    auto* injected=reinterpret_cast<EclInstruction*>(program.storage.data()+practice::extension);
    std::memcpy(injected,jump,sizeof(jump));
    assert(!program.has_instruction(injected));
    assert(practice::patchedInstruction(program,injected));
    assert(!practice::patchedInstruction(program,reinterpret_cast<const EclInstruction*>(program.data()+97)));
    assert(!practice::patchedInstruction(program,reinterpret_cast<const EclInstruction*>(timeline)));
    injected->size=19;
    assert(!practice::patchedInstruction(program,injected));
    injected->size=24;
    assert(!practice::patchedInstruction(program,injected));
}
