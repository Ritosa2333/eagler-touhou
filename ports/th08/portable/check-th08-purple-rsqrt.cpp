#include "thprac_th08.cpp"
#include <cassert>
#include <cstring>
using Tables=THPrac::TH08::RsqrtssCompatiable;
unsigned lookup(unsigned bits,char cpu){
    return std::bit_cast<unsigned>(Tables::Rsqrt_CPU(nullptr,nullptr,std::bit_cast<float>(bits),cpu));
}
int main(){
    Tables::Init();
    for(char cpu:{'i','a'}){
        assert(lookup(0,cpu)==0x7f800000);
        assert(lookup(0x80000000,cpu)==0xff800000);
        assert(lookup(0x7f800000,cpu)==0);
        assert(lookup(0xff800000,cpu)==0xffc00000);
        assert(lookup(0xbf800000,cpu)==0xffc00000);
        assert(lookup(0x7fc00000,cpu)==0x7fc00000);
        for(unsigned mant=0;mant<4096;++mant){
            const unsigned input=0x3f800000+(mant<<11);
            const unsigned result=lookup(input,cpu);
            assert(result>=0x3f34f000&&result<=0x3f800000);
            assert(lookup(input+2047,cpu)==result);
            assert(lookup(input+0x1000000,cpu)==result-0x800000);
        }
    }
    Tables::buffer_custom.assign(Tables::RSQ_SIZE_BYTES,0);
    unsigned value=0x3f123456;
    std::memcpy(Tables::buffer_custom.data()+size_t(0x3f800000>>11)*4,&value,4);
    assert(lookup(0x3f800000,'c')==value);
}
