#include <eagler/wasm/Export.hpp>
#include "../game/TextFormat.hpp"
extern "C" EAGLER_WASM_EXPORT("text_format") th10::i32 text_format(char* output,th10::u32 capacity,const char* format,const th10::u32* words,th10::u32 count){return th10::format_text_words(output,capacity,format,words,count);}
