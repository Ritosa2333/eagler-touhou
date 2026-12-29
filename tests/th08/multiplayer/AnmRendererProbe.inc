// Exercise the same private helpers as AnmRenderer.cpp.
bool fixture_native_clip_probe(){
    const auto precision=arithmetic_precision();const auto rounding=arithmetic_rounding();const bool enabled=diagnostic_native_clip;
    struct Restore {Precision p;Rounding r;bool enabled;~Restore(){arithmetic_mode(p,r);diagnostic_native_clip=enabled;}} restore{precision,rounding,enabled};
    u32 bits=0x10263008u;
    const auto next=[&](){bits=bits*1664525u+1013904223u;return bits;};
    const auto random=[&](){const u32 value=next();float f;std::memcpy(&f,&value,4);return f;};
    for(auto p:{Precision::Single,Precision::Double,Precision::Extended})for(auto r:{Rounding::NearestEven,Rounding::TowardZero,Rounding::Down,Rounding::Up}){
        arithmetic_mode(p,r);
        for(u32 n=0;n<4096;++n){
            Viewport viewport;viewport.x=next();viewport.y=next();viewport.width=next();viewport.height=next();
            const float min_x=random(),max_x=random(),min_y=random(),max_y=random();
            diagnostic_native_clip=false;const bool reference=outside_viewport(min_x,max_x,min_y,max_y,viewport);
            diagnostic_native_clip=true;if(outside_viewport(min_x,max_x,min_y,max_y,viewport)!=reference)return false;
        }
    }
    return true;
}
