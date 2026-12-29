// Exercise the same private helpers as BulletMotion.cpp.
bool fixture_interior_view_probe(){
    const auto precision=arithmetic_precision();const auto rounding=arithmetic_rounding();const bool enabled=interior_view_enabled;
    struct Restore {Precision p;Rounding r;bool enabled;~Restore(){arithmetic_mode(p,r);interior_view_enabled=enabled;}} restore{precision,rounding,enabled};
    u32 bits=0x08002026u;
    const auto random=[&](){bits=bits*1664525u+1013904223u;float f;std::memcpy(&f,&bits,4);return f;};
    for(auto p:{Precision::Single,Precision::Double,Precision::Extended})for(auto r:{Rounding::NearestEven,Rounding::TowardZero,Rounding::Down,Rounding::Up}){
        arithmetic_mode(p,r);
        for(u32 n=0;n<4096;++n){
            Vec3 position{random(),random(),0};float width=random(),height=random();
            if(n&1){position={float(n%385),float(n%449),0};width=float(n%65);height=float(n%33);}
            interior_view_enabled=false;const bool reference=bullet_in_view(position,width,height);
            interior_view_enabled=true;if(bullet_in_view(position,width,height)!=reference)return false;
        }
    }
    return true;
}
